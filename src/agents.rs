//! Four-agent orchestration: Planner → Coder → Reviewer → Executor.
//!
//! The preparation phase is read-only. File mutations and verification commands
//! run only after an explicit user approval in the TUI.

use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::Deserialize;
use tokio::process::Command;
use tokio::sync::mpsc;
use tracing::info;

use crate::config::{AgentConfig, Config};
use crate::llm::{ChatMessage, LlmClient};
use crate::state::{
    AgentStatus, AgentType, ChangeType, CommandSpec, ExecutionResult, FileContext, ProposedChange,
    ReviewIssue, ReviewResult, TaskContext,
};

const MAX_CONTEXT_FILES: usize = 120;
const MAX_CONTEXT_FILE_BYTES: u64 = 200_000;
const MAX_CONTEXT_CHARS: usize = 250_000;

#[derive(Debug)]
pub enum PipelineEvent {
    Status(AgentType, AgentStatus),
    Output(AgentType, String, u32),
    Prepared(TaskContext),
    ExecutionFinished(TaskContext),
    Failed(String),
}

#[derive(Debug, Clone)]
pub struct AgentOrchestrator {
    llm: LlmClient,
    workspace_root: PathBuf,
    config: Config,
}

impl AgentOrchestrator {
    pub fn new(llm: LlmClient, workspace_root: PathBuf, config: Config) -> Result<Self> {
        let workspace_root = workspace_root
            .canonicalize()
            .with_context(|| format!("failed to open workspace {}", workspace_root.display()))?;
        Ok(Self {
            llm,
            workspace_root,
            config,
        })
    }

    /// Runs the read-only portion of the workflow and stops for user approval.
    pub async fn prepare(
        &self,
        mut task: TaskContext,
        events: mpsc::UnboundedSender<PipelineEvent>,
    ) -> Result<TaskContext> {
        task.begin_agent(AgentType::Planner);
        self.emit_status(&events, AgentType::Planner, AgentStatus::Thinking);
        self.emit_status(&events, AgentType::Coder, AgentStatus::Idle);
        self.emit_status(&events, AgentType::Reviewer, AgentStatus::Idle);
        self.emit_status(&events, AgentType::Executor, AgentStatus::Idle);

        task.relevant_files = self.gather_workspace_context().await?;

        let planner_response = self
            .call_agent(AgentType::Planner, self.build_planner_prompt(&task))
            .await?;
        self.emit_output(
            &events,
            AgentType::Planner,
            planner_response.0.clone(),
            planner_response.1,
        );

        let planner: PlannerOutput =
            serde_json::from_value(LlmClient::extract_json(&planner_response.0)?)
                .context("planner returned an invalid contract")?;
        task.plan = Some(format_plan(&planner));

        for path in planner.files_to_read.iter().take(40) {
            if let Ok(relative) = safe_relative_path(path) {
                if let Some(file) = self.read_context_file(&relative).await? {
                    if !task
                        .relevant_files
                        .iter()
                        .any(|existing| existing.path == relative)
                    {
                        task.relevant_files.push(file);
                    }
                }
            }
        }

        let mut feedback = String::new();
        let mut approved = false;

        for _ in 0..task.max_iterations {
            if !task.can_retry() {
                break;
            }
            task.iteration += 1;
            let iteration = task.iteration;

            task.begin_agent(AgentType::Coder);
            self.emit_status(&events, AgentType::Coder, AgentStatus::Thinking);
            let coder_response = self
                .call_agent(AgentType::Coder, self.build_coder_prompt(&task, &feedback))
                .await?;
            self.emit_output(
                &events,
                AgentType::Coder,
                coder_response.0.clone(),
                coder_response.1,
            );

            let coder: CoderOutput =
                serde_json::from_value(LlmClient::extract_json(&coder_response.0)?)
                    .context("coder returned an invalid contract")?;
            task.code_changes = self.validate_changes(coder.changes).await?;

            task.begin_agent(AgentType::Reviewer);
            self.emit_status(&events, AgentType::Reviewer, AgentStatus::Thinking);
            let reviewer_response = self
                .call_agent(AgentType::Reviewer, self.build_reviewer_prompt(&task))
                .await?;
            self.emit_output(
                &events,
                AgentType::Reviewer,
                reviewer_response.0.clone(),
                reviewer_response.1,
            );

            let reviewer: ReviewerOutput =
                serde_json::from_value(LlmClient::extract_json(&reviewer_response.0)?)
                    .context("reviewer returned an invalid contract")?;
            let review = reviewer.into_review();
            task.review = Some(review.clone());

            if review.approved {
                approved = true;
                break;
            }

            feedback = review
                .issues
                .iter()
                .map(|issue| {
                    let location = issue
                        .file
                        .as_ref()
                        .map(|path| format!(" ({path})"))
                        .unwrap_or_default();
                    format!(
                        "- {severity}{location}: {message}",
                        severity = issue.severity,
                        message = issue.message
                    )
                })
                .collect::<Vec<_>>()
                .join("\n");

            if feedback.is_empty() {
                feedback = review.summary.clone();
            }

            if iteration == task.max_iterations {
                bail!("reviewer rejected the changes: {}", review.summary);
            }
        }

        if !approved {
            bail!("the workflow ended without an approved review");
        }

        task.begin_agent(AgentType::Executor);
        self.emit_status(&events, AgentType::Executor, AgentStatus::Thinking);
        let executor_response = self
            .call_agent(AgentType::Executor, self.build_executor_prompt(&task))
            .await?;
        self.emit_output(
            &events,
            AgentType::Executor,
            executor_response.0.clone(),
            executor_response.1,
        );

        let executor: ExecutorOutput =
            serde_json::from_value(LlmClient::extract_json(&executor_response.0)?)
                .context("executor returned an invalid contract")?;
        task.commands = executor
            .commands
            .into_iter()
            .filter(|command| is_allowed_command(&command.command))
            .collect();

        task.awaiting_approval = true;
        self.emit_status(&events, AgentType::Executor, AgentStatus::AwaitingApproval);
        let _ = events.send(PipelineEvent::Prepared(task.clone()));
        Ok(task)
    }

    /// Applies reviewed changes and runs allow-listed verification commands.
    pub async fn apply_and_execute(
        &self,
        mut task: TaskContext,
        events: mpsc::UnboundedSender<PipelineEvent>,
    ) -> Result<TaskContext> {
        task.begin_agent(AgentType::Executor);
        task.awaiting_approval = false;
        self.emit_status(&events, AgentType::Executor, AgentStatus::Working);

        self.apply_changes(&task.code_changes).await?;
        for command in &task.commands {
            let result = self.execute_command(command).await?;
            task.execution_results.push(result);
        }

        task.complete();
        self.emit_status(&events, AgentType::Executor, AgentStatus::Completed);
        let _ = events.send(PipelineEvent::ExecutionFinished(task.clone()));
        Ok(task)
    }

    async fn call_agent(&self, agent_type: AgentType, prompt: String) -> Result<(String, u32)> {
        let messages = vec![
            ChatMessage::system(self.system_prompt(agent_type)),
            ChatMessage::user(prompt),
        ];
        self.llm
            .chat_with_retry(messages, agent_type, 3)
            .await
            .with_context(|| format!("{} agent request failed", agent_type.as_str()))
    }

    fn system_prompt(&self, agent_type: AgentType) -> String {
        self.agent_config(agent_type)
            .system_prompt
            .clone()
            .unwrap_or_else(|| default_system_prompt(agent_type).to_string())
    }

    fn agent_config(&self, agent_type: AgentType) -> &AgentConfig {
        match agent_type {
            AgentType::Planner => &self.config.agents.planner,
            AgentType::Coder => &self.config.agents.coder,
            AgentType::Reviewer => &self.config.agents.reviewer,
            AgentType::Executor => &self.config.agents.executor,
        }
    }

    fn emit_status(
        &self,
        events: &mpsc::UnboundedSender<PipelineEvent>,
        agent_type: AgentType,
        status: AgentStatus,
    ) {
        let _ = events.send(PipelineEvent::Status(agent_type, status));
    }

    fn emit_output(
        &self,
        events: &mpsc::UnboundedSender<PipelineEvent>,
        agent_type: AgentType,
        output: String,
        tokens: u32,
    ) {
        let _ = events.send(PipelineEvent::Output(agent_type, output, tokens));
    }

    fn build_planner_prompt(&self, task: &TaskContext) -> String {
        let inventory = task
            .relevant_files
            .iter()
            .map(|file| format!("- {}", file.path.display()))
            .collect::<Vec<_>>()
            .join("\n");

        format!(
            "User request:\n{task}\n\nWorkspace: {root}\n\nKnown files:\n{inventory}\n\nCreate a focused implementation plan. Do not modify files.",
            task = task.user_request,
            root = self.workspace_root.display(),
        )
    }

    fn build_coder_prompt(&self, task: &TaskContext, feedback: &str) -> String {
        let plan = task.plan.as_deref().unwrap_or("No plan available");
        let files = task
            .relevant_files
            .iter()
            .map(|file| format!("=== {} ===\n{}", file.path.display(), file.content))
            .collect::<Vec<_>>()
            .join("\n\n");
        let feedback = if feedback.is_empty() {
            String::new()
        } else {
            format!("\n\nReviewer feedback that must be fixed:\n{feedback}")
        };

        format!(
            "Plan:\n{plan}\n\nCurrent file contents:\n{files}{feedback}\n\nProduce the complete replacement content for every created or modified file."
        )
    }

    fn build_reviewer_prompt(&self, task: &TaskContext) -> String {
        let changes = task
            .code_changes
            .iter()
            .map(|change| {
                format!(
                    "File: {}\nType: {:?}\nPurpose: {}\nContent:\n{}",
                    change.file_path.display(),
                    change.change_type,
                    change.description,
                    change.new_content
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n---\n\n");

        format!(
            "Review the proposed changes for correctness, security, and maintainability. Approve only if they are ready to apply.\n\n{changes}"
        )
    }

    fn build_executor_prompt(&self, task: &TaskContext) -> String {
        format!(
            "The changes have been approved. Propose only safe verification commands for the project at {root}. Prefer cargo check, cargo test, cargo clippy, npm test, npm run build, pytest, or go test. Do not propose destructive, network, package-install, or deployment commands.\n\nPlan:\n{plan}",
            root = self.workspace_root.display(),
            plan = task.plan.as_deref().unwrap_or("No plan available"),
        )
    }

    async fn gather_workspace_context(&self) -> Result<Vec<FileContext>> {
        let mut files = Vec::new();
        let mut stack = vec![self.workspace_root.clone()];
        let mut total_chars = 0;

        while let Some(directory) = stack.pop() {
            let mut entries = tokio::fs::read_dir(&directory)
                .await
                .with_context(|| format!("failed to read {}", directory.display()))?;
            let mut children = Vec::new();

            while let Some(entry) = entries.next_entry().await? {
                children.push(entry.path());
            }
            children.sort();

            for path in children {
                let name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or_default();
                if self.is_ignored(name) || is_sensitive_file(name) {
                    continue;
                }

                let metadata = match tokio::fs::metadata(&path).await {
                    Ok(metadata) => metadata,
                    Err(_) => continue,
                };
                if metadata.is_dir() {
                    stack.push(path);
                    continue;
                }
                if !metadata.is_file() || metadata.len() > MAX_CONTEXT_FILE_BYTES {
                    continue;
                }
                if files.len() >= MAX_CONTEXT_FILES || total_chars >= MAX_CONTEXT_CHARS {
                    break;
                }

                let content = match tokio::fs::read_to_string(&path).await {
                    Ok(content) => content,
                    Err(_) => continue,
                };
                let relative = path
                    .strip_prefix(&self.workspace_root)
                    .unwrap_or(&path)
                    .to_path_buf();
                total_chars += content.len();
                files.push(FileContext {
                    language: detect_language(&relative),
                    path: relative,
                    content,
                    relevance_score: 1.0,
                });
            }
        }

        Ok(files)
    }

    async fn read_context_file(&self, relative: &Path) -> Result<Option<FileContext>> {
        let path = self.workspace_root.join(relative);
        let metadata = match tokio::fs::metadata(&path).await {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        if !metadata.is_file() || metadata.len() > MAX_CONTEXT_FILE_BYTES {
            return Ok(None);
        }
        let content = tokio::fs::read_to_string(&path).await?;
        Ok(Some(FileContext {
            path: relative.to_path_buf(),
            language: detect_language(relative),
            content,
            relevance_score: 1.0,
        }))
    }

    async fn validate_changes(&self, changes: Vec<CoderChange>) -> Result<Vec<ProposedChange>> {
        let mut validated = Vec::new();
        for change in changes {
            let relative = safe_relative_path(&change.file_path)?;
            let change_type = match change.change_type.to_ascii_lowercase().as_str() {
                "create" => ChangeType::Create,
                "modify" => ChangeType::Modify,
                "delete" => ChangeType::Delete,
                other => bail!("unsupported change type '{other}'"),
            };
            let original = match change_type {
                ChangeType::Create => None,
                ChangeType::Modify | ChangeType::Delete => {
                    Some(tokio::fs::read_to_string(self.workspace_root.join(&relative)).await?)
                }
            };
            validated.push(ProposedChange {
                file_path: relative,
                original_content: original,
                new_content: change.content,
                change_type,
                description: change.description,
            });
        }
        Ok(validated)
    }

    async fn apply_changes(&self, changes: &[ProposedChange]) -> Result<()> {
        for change in changes {
            let target = self.workspace_root.join(&change.file_path);
            self.ensure_safe_target(&target).await?;

            match change.change_type {
                ChangeType::Create => {
                    if tokio::fs::try_exists(&target).await? {
                        bail!(
                            "refusing to create existing file {}",
                            change.file_path.display()
                        );
                    }
                    if let Some(parent) = target.parent() {
                        tokio::fs::create_dir_all(parent).await?;
                    }
                    tokio::fs::write(&target, &change.new_content).await?;
                }
                ChangeType::Modify => {
                    let current = tokio::fs::read_to_string(&target).await?;
                    if change.original_content.as_deref() != Some(current.as_str()) {
                        bail!("file changed since review: {}", change.file_path.display());
                    }
                    tokio::fs::write(&target, &change.new_content).await?;
                }
                ChangeType::Delete => {
                    let current = tokio::fs::read_to_string(&target).await?;
                    if change.original_content.as_deref() != Some(current.as_str()) {
                        bail!("file changed since review: {}", change.file_path.display());
                    }
                    tokio::fs::remove_file(&target).await?;
                }
            }
            info!("applied reviewed change {}", change.file_path.display());
        }
        Ok(())
    }

    async fn ensure_safe_target(&self, target: &Path) -> Result<()> {
        if let Ok(canonical) = target.canonicalize() {
            if !canonical.starts_with(&self.workspace_root) {
                bail!("target escapes the workspace: {}", target.display());
            }
            return Ok(());
        }

        let parent = target
            .parent()
            .ok_or_else(|| anyhow::anyhow!("target has no parent directory"))?;
        tokio::fs::create_dir_all(parent).await?;
        let canonical_parent = parent.canonicalize()?;
        if !canonical_parent.starts_with(&self.workspace_root) {
            bail!("target escapes the workspace: {}", target.display());
        }
        Ok(())
    }

    async fn execute_command(&self, command: &CommandSpec) -> Result<ExecutionResult> {
        if !is_allowed_command(&command.command) {
            bail!("command is not allowed: {}", command.command);
        }

        let working_dir = if command.working_dir.trim().is_empty() || command.working_dir == "." {
            self.workspace_root.clone()
        } else {
            let relative = safe_relative_path(&command.working_dir)?;
            let path = self.workspace_root.join(relative);
            let canonical = path.canonicalize()?;
            if !canonical.starts_with(&self.workspace_root) {
                bail!("working directory escapes the workspace");
            }
            canonical
        };

        let started = std::time::Instant::now();
        let mut process = if cfg!(target_os = "windows") {
            let mut process = Command::new("cmd");
            process.args(["/C", &command.command]);
            process
        } else {
            let mut process = Command::new("sh");
            process.args(["-c", &command.command]);
            process
        };
        process.current_dir(working_dir).kill_on_drop(true);

        let output = tokio::time::timeout(Duration::from_secs(300), process.output())
            .await
            .context("verification command timed out after 300 seconds")??;

        Ok(ExecutionResult {
            command: command.command.clone(),
            description: command.description.clone(),
            success: output.status.success(),
            stdout: truncate_output(&String::from_utf8_lossy(&output.stdout)),
            stderr: truncate_output(&String::from_utf8_lossy(&output.stderr)),
            exit_code: output.status.code().unwrap_or(-1),
            duration_ms: started.elapsed().as_millis() as u64,
        })
    }

    fn is_ignored(&self, name: &str) -> bool {
        self.config.workspace.ignore_patterns.iter().any(|pattern| {
            pattern == name
                || (pattern.starts_with('*') && name.ends_with(pattern.trim_start_matches('*')))
        })
    }
}

#[derive(Debug, Deserialize)]
struct PlannerOutput {
    #[serde(default)]
    analysis: String,
    #[serde(default)]
    files_to_read: Vec<String>,
    #[serde(default)]
    files_to_create: Vec<String>,
    #[serde(default)]
    files_to_modify: Vec<String>,
    #[serde(default)]
    steps: Vec<String>,
    #[serde(default)]
    estimated_complexity: String,
    #[serde(default)]
    risks: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct CoderOutput {
    #[serde(default)]
    changes: Vec<CoderChange>,
    #[serde(default, rename = "summary")]
    _summary: String,
}

#[derive(Debug, Deserialize)]
struct CoderChange {
    file_path: String,
    change_type: String,
    #[serde(default)]
    content: String,
    #[serde(default)]
    description: String,
}

#[derive(Debug, Deserialize)]
struct ReviewerOutput {
    #[serde(default)]
    approved: bool,
    #[serde(default)]
    issues: Vec<ReviewerIssue>,
    #[serde(default)]
    summary: String,
}

#[derive(Debug, Deserialize)]
struct ReviewerIssue {
    #[serde(default = "default_severity")]
    severity: String,
    #[serde(default)]
    file: Option<String>,
    #[serde(default)]
    line: Option<u32>,
    #[serde(default)]
    message: String,
    #[serde(default)]
    suggestion: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ExecutorOutput {
    #[serde(default)]
    commands: Vec<CommandSpec>,
    #[serde(default, rename = "summary")]
    _summary: String,
}

impl ReviewerOutput {
    fn into_review(self) -> ReviewResult {
        ReviewResult {
            approved: self.approved,
            issues: self
                .issues
                .into_iter()
                .map(|issue| ReviewIssue {
                    severity: issue.severity,
                    file: issue.file,
                    line: issue.line,
                    message: issue.message,
                    suggestion: issue.suggestion,
                })
                .collect(),
            summary: self.summary,
        }
    }
}

fn default_severity() -> String {
    "error".into()
}

fn format_plan(plan: &PlannerOutput) -> String {
    let mut lines = vec![plan.analysis.clone()];
    if !plan.steps.is_empty() {
        lines.push("Steps:".into());
        for (index, step) in plan.steps.iter().enumerate() {
            lines.push(format!("{}. {step}", index + 1));
        }
    }
    if !plan.files_to_create.is_empty() {
        lines.push(format!("Create: {}", plan.files_to_create.join(", ")));
    }
    if !plan.files_to_modify.is_empty() {
        lines.push(format!("Modify: {}", plan.files_to_modify.join(", ")));
    }
    if !plan.risks.is_empty() {
        lines.push(format!("Risks: {}", plan.risks.join("; ")));
    }
    if !plan.estimated_complexity.is_empty() {
        lines.push(format!("Complexity: {}", plan.estimated_complexity));
    }
    lines.join("\n")
}

fn safe_relative_path(value: &str) -> Result<PathBuf> {
    let path = Path::new(value.trim());
    if path.as_os_str().is_empty() || path.is_absolute() {
        bail!("path must be relative: {value}");
    }

    let mut safe = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => safe.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                bail!("path escapes the workspace: {value}")
            }
        }
    }
    if safe.as_os_str().is_empty() {
        bail!("path must not be empty");
    }
    Ok(safe)
}

fn is_sensitive_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower == ".env"
        || lower.starts_with(".env.")
        || lower.ends_with(".pem")
        || lower.ends_with(".key")
        || lower.starts_with("id_rsa")
        || lower.contains("credential")
        || lower.contains("secret")
}

fn detect_language(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            match extension {
                "rs" => "rust",
                "py" => "python",
                "js" | "jsx" => "javascript",
                "ts" | "tsx" => "typescript",
                "go" => "go",
                "java" => "java",
                "cpp" | "cc" | "cxx" => "cpp",
                "c" | "h" => "c",
                "json" => "json",
                "toml" => "toml",
                "yaml" | "yml" => "yaml",
                "md" => "markdown",
                "sh" => "shell",
                _ => "text",
            }
            .into()
        })
}

fn is_allowed_command(command: &str) -> bool {
    let command = command.trim();
    if command.is_empty()
        || command
            .chars()
            .any(|character| ";&|><`$(){}\n\r\\*?[]!'\"".contains(character))
    {
        return false;
    }

    let tokens: Vec<&str> = command.split_whitespace().collect();
    let allowed = match tokens.as_slice() {
        ["cargo", subcommand, ..] if matches!(*subcommand, "check" | "test" | "clippy") => true,
        ["cargo", "fmt", ..] => {
            tokens.contains(&"--") && tokens.last().is_some_and(|token| *token == "--check")
        }
        ["npm", "test"] => true,
        ["npm", "run", "build"] => true,
        ["npm", "run", "lint"] => true,
        ["pytest", ..] => true,
        ["python", "-m", "pytest", ..] => true,
        ["go", "test", ..] => true,
        _ => false,
    };

    allowed
        && tokens.iter().all(|token| {
            !matches!(
                *token,
                "--manifest-path" | "--target-dir" | "--config" | "-C"
            ) && !references_outside_workspace(token)
        })
}

fn references_outside_workspace(token: &str) -> bool {
    let value = token.split_once('=').map_or(token, |(_, value)| value);
    if value.starts_with('/') {
        return true;
    }

    Path::new(value).components().any(|component| {
        matches!(
            component,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    })
}

fn truncate_output(output: &str) -> String {
    const LIMIT: usize = 64_000;
    if output.len() <= LIMIT {
        output.to_string()
    } else {
        let mut end = LIMIT;
        while end > 0 && !output.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}\n… output truncated …", &output[..end])
    }
}

fn default_system_prompt(agent_type: AgentType) -> &'static str {
    crate::llm::prompts::get_system_prompt(agent_type)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_parent_traversal() {
        assert!(safe_relative_path("../outside.rs").is_err());
        assert!(safe_relative_path("/tmp/outside.rs").is_err());
    }

    #[test]
    fn normalizes_relative_paths() {
        assert_eq!(
            safe_relative_path("./src/main.rs").unwrap(),
            PathBuf::from("src/main.rs")
        );
    }

    #[test]
    fn only_allows_verification_commands() {
        assert!(is_allowed_command("cargo test --all"));
        assert!(is_allowed_command("npm run build"));
        assert!(!is_allowed_command("rm -rf /"));
        assert!(!is_allowed_command("curl https://example.com"));
    }

    #[test]
    fn rejects_shell_injection_in_allowed_prefix() {
        assert!(!is_allowed_command("cargo test && rm -rf /"));
        assert!(!is_allowed_command("npm run build; curl example.com"));
        assert!(!is_allowed_command("pytest $(whoami)"));
    }

    #[test]
    fn rejects_commands_that_escape_the_workspace() {
        assert!(!is_allowed_command(
            "cargo test --manifest-path ../other/Cargo.toml"
        ));
        assert!(!is_allowed_command("pytest --rootdir=/tmp"));
        assert!(!is_allowed_command("go test ../outside"));
        assert!(is_allowed_command("go test ./..."));
    }
}
