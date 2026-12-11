//! Main application logic and live TUI event loop.

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tracing::info;

use crate::agents::{AgentOrchestrator, PipelineEvent};
use crate::config::Config;
use crate::events::{Event, EventHandler};
use crate::llm::{LlmClient, ModelEntry};
use crate::state::{AppState, MessageRole, TaskContext};
use crate::tui::Tui;
use crate::ui::Ui;

/// An event produced by a background command rather than by the agent pipeline.
enum AppEvent {
    ModelsListed(Result<Vec<ModelEntry>, String>),
}

/// A slash command typed into the chat input.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Command {
    Help,
    Status,
    Models,
    Use(String),
    Model(String),
    Provider(String, Option<String>),
    Save,
    Unknown(String),
}

/// Parses a slash command. The leading slash is already stripped.
fn parse_command(input: &str) -> Command {
    let input = input.trim();
    let (name, rest) = match input.split_once(char::is_whitespace) {
        Some((name, rest)) => (name, rest.trim()),
        None => (input, ""),
    };

    match name.to_ascii_lowercase().as_str() {
        "help" | "?" => Command::Help,
        "status" => Command::Status,
        "models" => Command::Models,
        "use" | "select" => Command::Use(rest.to_string()),
        "model" => Command::Model(rest.to_string()),
        "provider" => {
            let mut parts = rest.split_whitespace();
            match parts.next() {
                Some(provider) if !provider.is_empty() => {
                    Command::Provider(provider.to_string(), parts.next().map(str::to_string))
                }
                _ => Command::Provider(String::new(), None),
            }
        }
        "save" => Command::Save,
        _ => Command::Unknown(name.to_string()),
    }
}

const COMMAND_HELP: &str = "\
Commands:
  /help                 show this list
  /status               show provider, model, endpoint, and credential state
  /models               fetch the model list from the current provider
  /use <number|id>      select a model from the last /models listing
  /model <id>           switch to a model by identifier
  /provider <name> [url] switch provider (openrouter, openai, openai-compatible)
  /save                 write the current settings to your user configuration file

Anything that does not start with '/' is sent to the agent workflow.";

pub struct App {
    config: Config,
    state: AppState,
    tui: Tui,
    ui: Ui,
    event_handler: EventHandler,
    orchestrator: AgentOrchestrator,
    pipeline_tx: mpsc::UnboundedSender<PipelineEvent>,
    pipeline_rx: mpsc::UnboundedReceiver<PipelineEvent>,
    app_tx: mpsc::UnboundedSender<AppEvent>,
    app_rx: mpsc::UnboundedReceiver<AppEvent>,
    /// Models returned by the last `/models` request, used by `/use`.
    model_choices: Vec<ModelEntry>,
    task_handle: Option<JoinHandle<()>>,
    should_quit: bool,
}

impl App {
    pub async fn new(config: Config) -> Result<Self> {
        let workspace_root = config
            .workspace
            .root
            .clone()
            .unwrap_or_else(|| std::env::current_dir().expect("current directory must exist"));
        let llm_client = LlmClient::new(&config)?;
        let connection = Some(format!(
            "{} · {} · {}",
            config.api.provider,
            config.api.model,
            llm_client.endpoint_host()
        ));
        let orchestrator = AgentOrchestrator::new(llm_client, workspace_root, config.clone())?;
        let (pipeline_tx, pipeline_rx) = mpsc::unbounded_channel();
        let (app_tx, app_rx) = mpsc::unbounded_channel();

        let state = AppState {
            connection,
            ..AppState::default()
        };

        Ok(Self {
            config: config.clone(),
            state,
            tui: Tui::new()?,
            ui: Ui::new(&config)?,
            event_handler: EventHandler::new(),
            orchestrator,
            pipeline_tx,
            pipeline_rx,
            app_tx,
            app_rx,
            model_choices: Vec::new(),
            task_handle: None,
            should_quit: false,
        })
    }

    pub async fn run(&mut self) -> Result<()> {
        info!("Starting Veronica Code");
        self.tui.enter()?;

        while !self.should_quit {
            tokio::select! {
                event = self.event_handler.next() => {
                    match event {
                        Some(Event::Key(key)) => self.handle_key_event(key).await?,
                        Some(Event::Mouse(mouse)) => self.ui.handle_mouse(mouse),
                        Some(Event::Resize(width, height)) => self.tui.resize(width, height)?,
                        Some(Event::Tick) => self.ui.tick(),
                        None => self.should_quit = true,
                    }
                }
                pipeline_event = self.pipeline_rx.recv() => {
                    if let Some(event) = pipeline_event {
                        self.handle_pipeline_event(event).await?;
                    }
                }
                app_event = self.app_rx.recv() => {
                    if let Some(event) = app_event {
                        self.handle_app_event(event);
                    }
                }
            }

            self.tui
                .draw(|frame| self.ui.render(frame, &mut self.state))?;
        }

        self.tui.exit()?;
        Ok(())
    }

    async fn handle_key_event(&mut self, key: KeyEvent) -> Result<()> {
        if self.state.error.is_some()
            && !(key.modifiers.contains(KeyModifiers::CONTROL) && key.code == KeyCode::Char('c'))
        {
            self.state.error = None;
            return Ok(());
        }

        match (key.modifiers, key.code) {
            (KeyModifiers::CONTROL, KeyCode::Char('c')) => {
                self.should_quit = true;
            }
            (_, KeyCode::Enter) if !self.state.is_processing => {
                if self
                    .state
                    .current_task
                    .as_ref()
                    .is_some_and(|task| task.awaiting_approval)
                {
                    self.state.add_message(
                        MessageRole::System,
                        "A reviewed change is awaiting approval. Press A to apply it or Esc to discard it.".into(),
                        None,
                    );
                } else if let Some(request) = self.ui.take_input() {
                    let trimmed = request.trim().to_string();
                    if let Some(command) = trimmed.strip_prefix('/') {
                        self.handle_command(command)?;
                    } else if !trimmed.is_empty() {
                        self.start_preparation(request).await?;
                    }
                }
            }
            (_, KeyCode::Char('a'))
                if self
                    .state
                    .current_task
                    .as_ref()
                    .is_some_and(|task| task.awaiting_approval) =>
            {
                self.approve_and_execute().await?;
            }
            (_, KeyCode::Esc) => {
                let awaiting_approval = self
                    .state
                    .current_task
                    .as_ref()
                    .is_some_and(|task| task.awaiting_approval);

                if awaiting_approval {
                    if let Some(task) = &mut self.state.current_task {
                        task.awaiting_approval = false;
                    }
                    self.state.set_agent_status(
                        crate::state::AgentType::Executor,
                        crate::state::AgentStatus::Idle,
                    );
                    self.state.add_message(
                        MessageRole::System,
                        "Approval dismissed. No files were changed.".into(),
                        None,
                    );
                } else if let Some(handle) = self.task_handle.take() {
                    handle.abort();
                    self.state.is_processing = false;
                    self.state.add_message(
                        MessageRole::System,
                        "Task cancelled. No pending changes were applied.".into(),
                        None,
                    );
                }
                self.state.error = None;
            }
            _ => self.ui.handle_key(key),
        }
        Ok(())
    }

    /// Handles a slash command typed into the chat input.
    fn handle_command(&mut self, input: &str) -> Result<()> {
        match parse_command(input) {
            Command::Help => {
                self.state
                    .add_message(MessageRole::System, COMMAND_HELP.into(), None);
            }
            Command::Status => {
                let trusted = if self.config.api.allowed_hosts.is_empty() {
                    "none (built-in providers only)".to_string()
                } else {
                    self.config.api.allowed_hosts.join(", ")
                };
                let text = format!(
                    "Provider: {}\nModel: {}\nEndpoint host: {}\nAPI key: {}\nTrusted hosts: {}",
                    self.config.api.provider,
                    self.orchestrator.llm_client().current_model(),
                    self.orchestrator.llm_client().endpoint_host(),
                    if self.config.get_api_key().is_some() {
                        "configured"
                    } else {
                        "not configured (set VERO_API_KEY)"
                    },
                    trusted
                );
                self.state.add_message(MessageRole::System, text, None);
            }
            Command::Models => self.request_models(),
            Command::Use(argument) => {
                let argument = argument.trim();
                if argument.is_empty() {
                    self.state.add_message(
                        MessageRole::System,
                        "Usage: /use <number> or /use <model-id>".into(),
                        None,
                    );
                    return Ok(());
                }
                match self.resolve_model(argument) {
                    Some(model) => self.apply_model(&model)?,
                    None => self.state.add_message(
                        MessageRole::System,
                        format!(
                            "No model matches '{argument}'. Run /models to see what this provider offers."
                        ),
                        None,
                    ),
                }
            }
            Command::Model(model) => {
                let model = model.trim();
                if model.is_empty() {
                    self.state.add_message(
                        MessageRole::System,
                        "Usage: /model <model-id>".into(),
                        None,
                    );
                } else {
                    self.apply_model(model)?;
                }
            }
            Command::Provider(provider, base_url) => {
                if provider.trim().is_empty() {
                    self.state.add_message(
                        MessageRole::System,
                        "Usage: /provider <openrouter|openai|openai-compatible> [base-url]".into(),
                        None,
                    );
                } else {
                    self.apply_provider(&provider, base_url.as_deref())?;
                }
            }
            Command::Save => match self.config.save() {
                Ok(path) => self.state.add_message(
                    MessageRole::System,
                    format!("Settings written to {}", path.display()),
                    None,
                ),
                Err(error) => self.state.add_message(
                    MessageRole::System,
                    format!("Could not write the configuration: {error}"),
                    None,
                ),
            },
            Command::Unknown(other) => self.state.add_message(
                MessageRole::System,
                format!("Unknown command '/{other}'. Type /help for the list."),
                None,
            ),
        }
        Ok(())
    }

    /// Resolves a `/use` argument to a model identifier.
    ///
    /// The argument is either a one-based index into the last listing or the
    /// identifier itself.
    fn resolve_model(&self, argument: &str) -> Option<String> {
        if let Ok(index) = argument.parse::<usize>() {
            if index == 0 || index > self.model_choices.len() {
                return None;
            }
            return Some(self.model_choices[index - 1].id.clone());
        }
        self.model_choices
            .iter()
            .find(|model| model.id == argument)
            .map(|model| model.id.clone())
    }

    /// Asks the provider which models it offers. The request runs in the
    /// background so the interface stays responsive.
    fn request_models(&mut self) {
        let client = self.orchestrator.llm_client().clone();
        let sender = self.app_tx.clone();
        self.state.add_message(
            MessageRole::System,
            "Fetching the model list from the provider…".into(),
            None,
        );
        tokio::spawn(async move {
            let result = client
                .list_models()
                .await
                .map_err(|error| error.to_string());
            let _ = sender.send(AppEvent::ModelsListed(result));
        });
    }

    fn handle_app_event(&mut self, event: AppEvent) {
        match event {
            AppEvent::ModelsListed(Ok(models)) => {
                self.model_choices = models;
                let total = self.model_choices.len();
                let shown = total.min(60);
                let mut text = format!("{total} model(s) available:\n");
                for (index, model) in self.model_choices.iter().take(shown).enumerate() {
                    let mut line = format!("  {:>3}. {}", index + 1, model.id);
                    if let Some(context) = model.context_length {
                        line.push_str(&format!("   [{context} context]"));
                    }
                    if let Some(name) = model.name.as_ref().filter(|name| name.as_str() != model.id)
                    {
                        line.push_str(&format!("   {name}"));
                    }
                    if let Some(description) = model
                        .description
                        .as_ref()
                        .map(|text| text.split_whitespace().collect::<Vec<_>>().join(" "))
                        .filter(|text| !text.is_empty())
                    {
                        let mut summary = description.chars().take(80).collect::<String>();
                        if summary.len() < description.len() {
                            summary.push('…');
                        }
                        line.push_str(&format!("   {summary}"));
                    }
                    text.push_str(&line);
                    text.push('\n');
                }
                if shown < total {
                    text.push_str(&format!(
                        "\n… and {}. Use /use <model-id> for any of them.",
                        total - shown
                    ));
                }
                text.push_str("\n\nSelect one with /use <number> or /use <model-id>.");
                self.state.add_message(MessageRole::System, text, None);
            }
            AppEvent::ModelsListed(Err(error)) => {
                self.state.add_message(
                    MessageRole::System,
                    format!(
                        "Could not list models: {error}\n\
                         This provider may not implement the /models endpoint."
                    ),
                    None,
                );
            }
        }
    }

    /// Switches every agent to a different model.
    fn apply_model(&mut self, model: &str) -> Result<()> {
        self.config.set_model(model)?;
        self.orchestrator.set_model(model);
        self.refresh_connection();
        self.state.add_message(
            MessageRole::System,
            format!("Model set to {model}. Every agent now uses it."),
            None,
        );
        Ok(())
    }

    /// Switches the provider, and optionally the endpoint it talks to.
    fn apply_provider(&mut self, provider: &str, base_url: Option<&str>) -> Result<()> {
        self.config.set_provider(provider, base_url)?;
        self.config.validate()?;
        self.orchestrator.apply_api_config(self.config.clone())?;
        self.refresh_connection();
        let host = self.orchestrator.llm_client().endpoint_host();
        self.state.add_message(
            MessageRole::System,
            format!("Provider set to {provider} ({host})."),
            None,
        );
        Ok(())
    }

    /// Keeps the header in sync with the provider, model, and endpoint.
    fn refresh_connection(&mut self) {
        self.state.connection = Some(format!(
            "{} · {} · {}",
            self.config.api.provider,
            self.config.api.model,
            self.orchestrator.llm_client().endpoint_host()
        ));
    }

    async fn start_preparation(&mut self, request: String) -> Result<()> {
        if self.state.is_processing {
            self.state.add_message(
                MessageRole::System,
                "A task is already running. Press Esc to cancel it.".into(),
                None,
            );
            return Ok(());
        }

        if self
            .state
            .current_task
            .as_ref()
            .is_some_and(|task| task.awaiting_approval)
        {
            self.state.add_message(
                MessageRole::System,
                "A reviewed change is awaiting approval. Press A to apply it or Esc to discard it."
                    .into(),
                None,
            );
            return Ok(());
        }

        let workspace_root = self
            .config
            .workspace
            .root
            .clone()
            .unwrap_or_else(|| std::env::current_dir().expect("current directory must exist"));
        let task = TaskContext::new(
            request.clone(),
            workspace_root,
            self.config.agents.max_iterations,
        );
        self.state.start_task(task.clone());
        self.state.add_message(MessageRole::User, request, None);

        let orchestrator = self.orchestrator.clone();
        let events = self.pipeline_tx.clone();
        self.task_handle = Some(tokio::spawn(async move {
            if let Err(error) = orchestrator.prepare(task, events.clone()).await {
                let _ = events.send(PipelineEvent::Failed(error.to_string()));
            }
        }));

        Ok(())
    }

    async fn approve_and_execute(&mut self) -> Result<()> {
        let Some(task) = self.state.current_task.clone() else {
            return Ok(());
        };
        if !task.awaiting_approval || self.state.is_processing {
            return Ok(());
        }

        self.state.is_processing = true;
        self.state.error = None;
        self.state.add_message(
            MessageRole::System,
            "Approved. Applying reviewed changes and running verification commands…".into(),
            None,
        );

        let orchestrator = self.orchestrator.clone();
        let events = self.pipeline_tx.clone();
        self.task_handle = Some(tokio::spawn(async move {
            if let Err(error) = orchestrator.apply_and_execute(task, events.clone()).await {
                let _ = events.send(PipelineEvent::Failed(error.to_string()));
            }
        }));

        Ok(())
    }

    async fn handle_pipeline_event(&mut self, event: PipelineEvent) -> Result<()> {
        match event {
            PipelineEvent::Status(agent_type, status) => {
                self.state.set_agent_status(agent_type, status);
            }
            PipelineEvent::Output(agent_type, output, tokens) => {
                self.state
                    .set_agent_output(agent_type, output.clone(), tokens);
                self.state
                    .add_message(MessageRole::Assistant, output, Some(agent_type));
            }
            PipelineEvent::Notice(notice) => {
                self.state.add_message(MessageRole::System, notice, None);
            }
            PipelineEvent::Prepared(task) => {
                self.task_handle = None;
                self.state.current_task = Some(task.clone());
                self.state.is_processing = false;
                let files = task
                    .code_changes
                    .iter()
                    .map(|change| change.file_path.display().to_string())
                    .collect::<Vec<_>>()
                    .join(", ");
                let commands = task
                    .commands
                    .iter()
                    .map(|command| command.command.clone())
                    .collect::<Vec<_>>()
                    .join(", ");
                self.state.add_message(
                    MessageRole::System,
                    format!("Review approved. Press A to apply {files} and run: {commands}."),
                    None,
                );
            }
            PipelineEvent::ExecutionFinished(task) => {
                self.task_handle = None;
                self.state.current_task = Some(task.clone());
                self.state.is_processing = false;
                let succeeded = task.execution_results.iter().all(|result| result.success);
                self.state.add_message(
                    MessageRole::Assistant,
                    if succeeded {
                        "Changes applied and verification completed successfully.".into()
                    } else {
                        "Changes applied, but one or more verification commands failed. Open the Execution tab.".into()
                    },
                    None,
                );
            }
            PipelineEvent::Failed(error) => {
                self.task_handle = None;
                self.state.is_processing = false;
                self.state.error = Some(error.clone());
                self.state
                    .add_message(MessageRole::System, format!("Task failed: {error}"), None);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_documented_commands() {
        assert_eq!(parse_command("help"), Command::Help);
        assert_eq!(parse_command("?"), Command::Help);
        assert_eq!(parse_command("status"), Command::Status);
        assert_eq!(parse_command("models"), Command::Models);
        assert_eq!(parse_command("save"), Command::Save);
        assert_eq!(
            parse_command("model gpt-4o"),
            Command::Model("gpt-4o".into())
        );
        assert_eq!(parse_command("use 3"), Command::Use("3".into()));
        assert_eq!(
            parse_command("select gpt-4o"),
            Command::Use("gpt-4o".into())
        );
    }

    #[test]
    fn command_names_are_case_insensitive() {
        assert_eq!(parse_command("HELP"), Command::Help);
        assert_eq!(parse_command("Models"), Command::Models);
    }

    #[test]
    fn provider_command_captures_the_endpoint() {
        assert_eq!(
            parse_command("provider openai-compatible https://models.example.com/v1"),
            Command::Provider(
                "openai-compatible".into(),
                Some("https://models.example.com/v1".into())
            )
        );
        assert_eq!(
            parse_command("provider openrouter"),
            Command::Provider("openrouter".into(), None)
        );
    }

    #[test]
    fn provider_command_without_a_name_is_empty() {
        assert_eq!(
            parse_command("provider"),
            Command::Provider(String::new(), None)
        );
    }

    #[test]
    fn unknown_commands_are_reported() {
        assert_eq!(
            parse_command("nonsense"),
            Command::Unknown("nonsense".into())
        );
    }

    #[test]
    fn model_argument_may_contain_spaces() {
        assert_eq!(
            parse_command("model openai/gpt 4o"),
            Command::Model("openai/gpt 4o".into())
        );
    }
}
