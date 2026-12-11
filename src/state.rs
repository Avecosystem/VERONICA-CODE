//! Shared state and typed contracts for the four-agent workflow.

use std::collections::VecDeque;
use std::path::PathBuf;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentType {
    Planner,
    Coder,
    Reviewer,
    Executor,
}

impl AgentType {
    pub const ALL: [Self; 4] = [Self::Planner, Self::Coder, Self::Reviewer, Self::Executor];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Planner => "Planner",
            Self::Coder => "Coder",
            Self::Reviewer => "Reviewer",
            Self::Executor => "Executor",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentStatus {
    Idle,
    Thinking,
    Working,
    AwaitingApproval,
    Completed,
    Failed(String),
}

impl AgentStatus {
    pub fn label(&self) -> String {
        match self {
            Self::Idle => "Idle".into(),
            Self::Thinking => "Thinking".into(),
            Self::Working => "Working".into(),
            Self::AwaitingApproval => "Awaiting approval".into(),
            Self::Completed => "Completed".into(),
            Self::Failed(error) => format!("Failed: {error}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentState {
    pub id: Uuid,
    pub agent_type: AgentType,
    pub status: AgentStatus,
    pub input: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub started_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub tokens_used: u32,
}

impl AgentState {
    pub fn new(agent_type: AgentType) -> Self {
        Self {
            id: Uuid::new_v4(),
            agent_type,
            status: AgentStatus::Idle,
            input: None,
            output: None,
            error: None,
            started_at: None,
            completed_at: None,
            tokens_used: 0,
        }
    }

    pub fn start(&mut self, input: String) {
        self.status = AgentStatus::Thinking;
        self.input = Some(input);
        self.started_at = Some(Utc::now());
        self.completed_at = None;
        self.error = None;
        self.output = None;
        self.tokens_used = 0;
    }

    pub fn complete(&mut self, output: String, tokens: u32) {
        self.status = AgentStatus::Completed;
        self.output = Some(output);
        self.tokens_used = tokens;
        self.completed_at = Some(Utc::now());
    }

    pub fn fail(&mut self, error: String) {
        self.status = AgentStatus::Failed(error.clone());
        self.error = Some(error);
        self.completed_at = Some(Utc::now());
    }

    pub fn duration_ms(&self) -> Option<i64> {
        let now = Utc::now();
        self.completed_at
            .zip(self.started_at)
            .map(|(end, start)| (end - start).num_milliseconds())
            .or_else(|| {
                self.started_at
                    .map(|start| (now - start).num_milliseconds())
            })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileContext {
    pub path: PathBuf,
    pub content: String,
    pub language: Option<String>,
    pub relevance_score: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ChangeType {
    Create,
    Modify,
    Delete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProposedChange {
    pub file_path: PathBuf,
    pub original_content: Option<String>,
    pub new_content: String,
    pub change_type: ChangeType,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewIssue {
    pub severity: String,
    pub file: Option<String>,
    pub line: Option<u32>,
    pub message: String,
    pub suggestion: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewResult {
    pub approved: bool,
    pub issues: Vec<ReviewIssue>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandSpec {
    pub command: String,
    pub description: String,
    pub working_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutionResult {
    pub command: String,
    pub description: String,
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskContext {
    pub task_id: Uuid,
    pub user_request: String,
    pub workspace_root: PathBuf,
    pub relevant_files: Vec<FileContext>,
    pub plan: Option<String>,
    pub code_changes: Vec<ProposedChange>,
    pub review: Option<ReviewResult>,
    pub commands: Vec<CommandSpec>,
    pub execution_results: Vec<ExecutionResult>,
    pub current_agent: AgentType,
    pub iteration: u32,
    pub max_iterations: u32,
    pub awaiting_approval: bool,
    pub completed: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl TaskContext {
    pub fn new(user_request: String, workspace_root: PathBuf, max_iterations: u32) -> Self {
        let now = Utc::now();
        Self {
            task_id: Uuid::new_v4(),
            user_request,
            workspace_root,
            relevant_files: Vec::new(),
            plan: None,
            code_changes: Vec::new(),
            review: None,
            commands: Vec::new(),
            execution_results: Vec::new(),
            current_agent: AgentType::Planner,
            iteration: 0,
            max_iterations,
            awaiting_approval: false,
            completed: false,
            created_at: now,
            updated_at: now,
        }
    }

    pub fn begin_agent(&mut self, agent_type: AgentType) {
        self.current_agent = agent_type;
        self.updated_at = Utc::now();
    }

    pub fn complete(&mut self) {
        self.completed = true;
        self.awaiting_approval = false;
        self.updated_at = Utc::now();
    }

    pub fn can_retry(&self) -> bool {
        self.iteration < self.max_iterations
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: Uuid,
    pub role: MessageRole,
    pub content: String,
    pub agent_type: Option<AgentType>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MessageRole {
    User,
    Assistant,
    System,
    Tool,
}

#[derive(Debug, Clone)]
pub struct AppState {
    pub current_task: Option<TaskContext>,
    pub agent_states: Vec<AgentState>,
    pub message_history: VecDeque<ChatMessage>,
    pub is_processing: bool,
    pub error: Option<String>,
    /// Human-readable summary of the provider connection, shown in the header
    /// so the destination of the API credential is always visible.
    pub connection: Option<String>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            current_task: None,
            agent_states: AgentType::ALL.into_iter().map(AgentState::new).collect(),
            message_history: VecDeque::with_capacity(100),
            is_processing: false,
            error: None,
            connection: None,
        }
    }
}

impl AppState {
    pub fn set_agent_status(&mut self, agent_type: AgentType, status: AgentStatus) {
        if let Some(agent) = self
            .agent_states
            .iter_mut()
            .find(|item| item.agent_type == agent_type)
        {
            match status {
                AgentStatus::Thinking => agent.start(String::new()),
                AgentStatus::Working => {
                    if agent.started_at.is_none() {
                        agent.started_at = Some(Utc::now());
                    }
                    agent.status = AgentStatus::Working;
                }
                AgentStatus::Completed => {
                    let output = agent.output.clone().unwrap_or_default();
                    let tokens = agent.tokens_used;
                    agent.complete(output, tokens);
                }
                AgentStatus::Failed(error) => agent.fail(error),
                other => agent.status = other,
            }
        }
    }

    pub fn set_agent_output(&mut self, agent_type: AgentType, output: String, tokens: u32) {
        if let Some(agent) = self
            .agent_states
            .iter_mut()
            .find(|item| item.agent_type == agent_type)
        {
            agent.complete(output, tokens);
        }
    }

    pub fn add_message(
        &mut self,
        role: MessageRole,
        content: String,
        agent_type: Option<AgentType>,
    ) {
        self.message_history.push_back(ChatMessage {
            id: Uuid::new_v4(),
            role,
            content,
            agent_type,
            timestamp: Utc::now(),
        });
        while self.message_history.len() > 100 {
            self.message_history.pop_front();
        }
    }

    pub fn start_task(&mut self, task: TaskContext) {
        self.current_task = Some(task);
        self.is_processing = true;
        self.error = None;
        for agent in &mut self.agent_states {
            agent.status = AgentStatus::Idle;
            agent.input = None;
            agent.output = None;
            agent.error = None;
            agent.started_at = None;
            agent.completed_at = None;
            agent.tokens_used = 0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_starts_at_planner() {
        let task = TaskContext::new("fix bug".into(), PathBuf::from("."), 3);
        assert_eq!(task.current_agent, AgentType::Planner);
        assert!(!task.completed);
        assert!(task.can_retry());
    }

    #[test]
    fn agent_status_has_readable_label() {
        assert_eq!(AgentStatus::Idle.label(), "Idle");
        assert_eq!(AgentStatus::Failed("boom".into()).label(), "Failed: boom");
    }
}
