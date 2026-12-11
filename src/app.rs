//! Main application logic and live TUI event loop.

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tracing::info;

use crate::agents::{AgentOrchestrator, PipelineEvent};
use crate::config::Config;
use crate::events::{Event, EventHandler};
use crate::llm::LlmClient;
use crate::state::{AppState, MessageRole, TaskContext};
use crate::tui::Tui;
use crate::ui::Ui;

pub struct App {
    config: Config,
    state: AppState,
    tui: Tui,
    ui: Ui,
    event_handler: EventHandler,
    orchestrator: AgentOrchestrator,
    pipeline_tx: mpsc::UnboundedSender<PipelineEvent>,
    pipeline_rx: mpsc::UnboundedReceiver<PipelineEvent>,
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
                    if !request.trim().is_empty() {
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
