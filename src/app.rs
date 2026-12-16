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
    UpdateFinished(Result<String, String>),
}

/// A slash command typed into the chat input.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Command {
    Help,
    Status,
    Providers,
    Languages,
    Lang(String),
    Provider {
        id: String,
        base_url: Option<String>,
    },
    Endpoint(String),
    Models,
    Use(String),
    Model(String),
    /// `/api` with no argument enters the masked key prompt; with an argument
    /// the key is used directly (it is never echoed back to the chat).
    Api(Option<String>),
    Save,
    AllowHost(String),
    Setup,
    Update,
    Approve,
    Discard,
    Clear,
    Quit,
    Version,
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
        "providers" | "provider-list" => Command::Providers,
        "languages" | "langs" => Command::Languages,
        "lang" | "language" => Command::Lang(rest.to_string()),
        "provider" => {
            let mut parts = rest.splitn(2, char::is_whitespace);
            match parts.next() {
                Some(id) if !id.is_empty() => Command::Provider {
                    id: id.to_string(),
                    base_url: parts
                        .next()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                },
                _ => Command::Provider {
                    id: String::new(),
                    base_url: None,
                },
            }
        }
        "endpoint" | "base-url" | "baseurl" => Command::Endpoint(rest.to_string()),
        "models" => Command::Models,
        "use" | "select" => Command::Use(rest.to_string()),
        "model" => Command::Model(rest.to_string()),
        "api" | "apikey" | "key" => {
            if rest.is_empty() {
                Command::Api(None)
            } else {
                Command::Api(Some(rest.to_string()))
            }
        }
        "save" => Command::Save,
        "allowhost" | "allow-host" | "allow" => Command::AllowHost(rest.to_string()),
        "setup" => Command::Setup,
        "update" | "upgrade" => Command::Update,
        "approve" | "apply" => Command::Approve,
        "discard" | "reject" | "cancel" => Command::Discard,
        "clear" | "cls" => Command::Clear,
        "quit" | "exit" => Command::Quit,
        "version" => Command::Version,
        _ => Command::Unknown(name.to_string()),
    }
}

const COMMAND_HELP: &str = "\
Commands:
  /help                  show this list
  /status                provider, model, endpoint, credential state
  /setup                 guided first-run setup
  /api                   paste your API key (input hidden); auto-detects the provider
  /api <key>             save a key directly (never echoed back)
  /providers             list every supported provider preset
  /languages             list the languages the agents can write
  /lang <id>             show one language's rules (e.g. /lang rust)
  /provider <id> [url]   switch provider (see /providers)
  /endpoint <url>        set a custom API endpoint
  /models                fetch the model list from the current provider
  /use <number|id>       select a model from the last /models listing
  /model <id>            switch to a model by identifier
  /allowhost <host>      trust an extra host with the API credential
  /save                  write settings to the config file
  /update                check GitHub for a newer release and install it
  /approve  /discard     answer a pending change approval
  /clear                 clear the conversation
  /version               print the version
  /quit                  exit

Anything that does not start with '/' goes to the Planner, which answers
questions directly and only starts the coding pipeline for real work.";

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
        let llm_client = LlmClient::from_config(&config)?;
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
            (_, KeyCode::Enter) => {
                let awaiting_approval = self
                    .state
                    .current_task
                    .as_ref()
                    .is_some_and(|task| task.awaiting_approval);

                if self.ui.secret_mode() {
                    // Whatever was typed is the credential: it goes straight
                    // into the config, never into the chat history.
                    self.ui.set_secret_mode(false);
                    if let Some(key) = self.ui.take_input() {
                        self.apply_api_key(&key);
                    }
                } else if let Some(input) = self.ui.take_input() {
                    let trimmed = input.trim().to_string();
                    if let Some(command) = trimmed.strip_prefix('/') {
                        // Slash commands are local operations: they work while
                        // a task runs and while approval is pending.
                        self.handle_command(command).await;
                    } else if awaiting_approval {
                        self.state.add_message(
                            MessageRole::System,
                            "A reviewed change is awaiting approval. Press A, /approve, or /discard.".into(),
                            None,
                        );
                    } else if self.state.is_processing {
                        self.state.add_message(
                            MessageRole::System,
                            "A task is already running. Press Esc to cancel it, or wait for it to finish.".into(),
                            None,
                        );
                    } else if !trimmed.is_empty() {
                        self.start_preparation(input).await?;
                    }
                } else if awaiting_approval {
                    self.state.add_message(
                        MessageRole::System,
                        "A reviewed change is awaiting approval. Press A, /approve, or /discard."
                            .into(),
                        None,
                    );
                }
            }
            // `a` approves only on an empty input line: while the user is
            // typing, every character — including 'a' — belongs to the input.
            (_, KeyCode::Char('a'))
                if self.ui.input_is_empty()
                    && self
                        .state
                        .current_task
                        .as_ref()
                        .is_some_and(|task| task.awaiting_approval) =>
            {
                self.approve_and_execute().await?;
            }
            (_, KeyCode::Esc) => {
                if self.ui.secret_mode() {
                    self.ui.set_secret_mode(false);
                    self.state.add_message(
                        MessageRole::System,
                        "Key entry cancelled.".into(),
                        None,
                    );
                } else {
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
            }
            _ => self.ui.handle_key(key),
        }
        Ok(())
    }

    /// Adds a system message; the single exit path for command errors so a
    /// bad command can never take the interface down with it.
    fn say(&mut self, text: impl Into<String>) {
        self.state
            .add_message(MessageRole::System, text.into(), None);
    }

    /// Reports a fallible command outcome as a chat message.
    fn report(&mut self, result: Result<()>) {
        if let Err(error) = result {
            self.say(format!("{error}"));
        }
    }

    /// Handles a slash command typed into the chat input.
    ///
    /// Never returns an error: every failure becomes a message, so one bad
    /// command cannot end the session.
    async fn handle_command(&mut self, input: &str) {
        match parse_command(input) {
            Command::Help => self.say(COMMAND_HELP),
            Command::Status => self.show_status(),
            Command::Providers => self.show_providers(),
            Command::Languages => self.show_languages(),
            Command::Lang(id) => {
                let id = id.trim();
                if id.is_empty() {
                    self.say("Usage: /lang <id> — see /languages for the ids.");
                } else {
                    match crate::languages::language_by_id(id) {
                        Some(spec) => self.say(format!(
                            "{} ({})\nFiles: {}\nUse for: {}\nRule: {}",
                            spec.label,
                            spec.id,
                            spec.extensions.join(" "),
                            spec.use_for,
                            spec.rule
                        )),
                        None => {
                            self.say(format!("No language '{id}'. See /languages for the list."))
                        }
                    }
                }
            }
            Command::Provider { id, base_url } => {
                if id.trim().is_empty() {
                    self.say("Usage: /provider <id> [base-url] — see /providers for the list.");
                } else {
                    self.apply_provider(&id, base_url.as_deref());
                }
            }
            Command::Endpoint(url) => {
                if url.trim().is_empty() {
                    self.say("Usage: /endpoint <url> — e.g. /endpoint https://api.example.com/v1");
                } else {
                    self.apply_endpoint(&url);
                }
            }
            Command::Models => self.request_models(),
            Command::Use(argument) => {
                let argument = argument.trim();
                if argument.is_empty() {
                    self.say("Usage: /use <number> or /use <model-id>");
                } else {
                    match self.resolve_model(argument) {
                        Some(model) => {
                            let result = self.apply_model(&model);
                            self.report(result);
                        }
                        None => self.say(format!(
                            "No model matches '{argument}'. Run /models to see what this provider offers."
                        )),
                    }
                }
            }
            Command::Model(model) => {
                let model = model.trim();
                if model.is_empty() {
                    self.say("Usage: /model <model-id>");
                } else {
                    let result = self.apply_model(model);
                    self.report(result);
                }
            }
            Command::Api(key) => match key {
                Some(key) => self.apply_api_key(&key),
                None => {
                    self.ui.set_secret_mode(true);
                    self.say("Paste your API key below — the input is hidden. The provider is detected from the key when possible. Enter to save, Esc to cancel.");
                }
            },
            Command::Save => {
                let result = self.save_config();
                self.report(result);
            }
            Command::AllowHost(host) => {
                let host = host.trim().to_ascii_lowercase();
                if host.is_empty() {
                    self.say("Usage: /allowhost <host>");
                } else if self.config.api.allowed_hosts.iter().any(|h| h == &host) {
                    self.say(format!("{host} is already trusted."));
                } else {
                    self.config.api.allowed_hosts.push(host.clone());
                    let result = self.save_config();
                    self.report(result);
                    self.say(format!("{host} is now trusted with the API credential."));
                }
            }
            Command::Setup => self.show_setup(),
            Command::Update => self.request_update(),
            Command::Approve => {
                let result = self.approve_and_execute().await;
                self.report(result);
            }
            Command::Discard => {
                if let Some(task) = &mut self.state.current_task {
                    if task.awaiting_approval {
                        task.awaiting_approval = false;
                    }
                }
                self.state.set_agent_status(
                    crate::state::AgentType::Executor,
                    crate::state::AgentStatus::Idle,
                );
                self.say("Approval discarded. No files were changed.");
            }
            Command::Clear => {
                self.state.message_history.clear();
                self.model_choices.clear();
            }
            Command::Quit => self.should_quit = true,
            Command::Version => self.say(format!("veronica-code {}", env!("CARGO_PKG_VERSION"))),
            Command::Unknown(other) => self.say(format!(
                "Unknown command '/{other}'. Type /help for the list."
            )),
        }
    }

    fn show_status(&mut self) {
        let mut lines = crate::config::describe_config(&self.config);
        lines.push(format!(
            "API key  : {}",
            if self.config.get_api_key().is_some() {
                "set (hidden)"
            } else {
                "missing — /api to add one"
            }
        ));
        lines.push(format!(
            "Trusted hosts: {}",
            if self.config.api.allowed_hosts.is_empty() {
                "built-in providers + loopback only".to_string()
            } else {
                self.config.api.allowed_hosts.join(", ")
            }
        ));
        lines.push(format!(
            "Config file: {}",
            crate::config::config_path().display()
        ));
        self.say(lines.join("\n"));
    }

    fn show_languages(&mut self) {
        let mut text = String::from("Languages the agents can write:\n");
        text.push_str(&crate::languages::language_table().join("\n"));
        self.say(text);
    }

    fn show_providers(&mut self) {
        use crate::config::{ProviderGroup, PROVIDER_PRESETS};
        let mut text = String::from("Providers:\n");
        for group in [
            ProviderGroup::Hosted,
            ProviderGroup::Local,
            ProviderGroup::Custom,
        ] {
            let presets: Vec<_> = PROVIDER_PRESETS
                .iter()
                .filter(|preset| preset.group == group)
                .collect();
            if presets.is_empty() {
                continue;
            }
            text.push_str(&format!("\n{}:\n", group.as_str()));
            for preset in presets {
                let current = if self.config.api.provider == preset.id {
                    "  ← current"
                } else {
                    ""
                };
                text.push_str(&format!(
                    "  {:<14} {:<28} {}{}\n",
                    preset.id, preset.label, preset.hint, current
                ));
            }
        }
        text.push_str("\nSwitch with /provider <id>. Custom endpoints: /provider custom <url> or /endpoint <url>.");
        self.say(text);
    }

    fn show_setup(&mut self) {
        let has_key = self.config.get_api_key().is_some();
        let has_endpoint = self
            .config
            .api
            .base_url
            .as_deref()
            .is_some_and(|url| !url.trim().is_empty());
        if has_key && has_endpoint {
            self.show_status();
            self.say("Setup looks complete. Run /models then /use <n> to pick a model.");
            return;
        }
        let mut steps: Vec<String> = Vec::new();
        if !has_key {
            steps.push(
                "1. /api — paste your API key (the provider is detected automatically)".to_string(),
            );
        }
        if !has_endpoint {
            steps.push("2. /endpoint <url> — only for custom/local servers (e.g. http://127.0.0.1:11434/v1 for Ollama, or your LM Studio URL)".to_string());
        }
        steps.push(format!(
            "{}. /models — fetch the models your provider offers",
            if has_key { 2 } else { 3 }
        ));
        steps.push("   /use <number> — pick the model every agent uses".to_string());
        self.say(format!("Setup:\n{}", steps.join("\n")));
    }

    fn request_update(&mut self) {
        let sender = self.app_tx.clone();
        self.say("Checking GitHub for the latest release…");
        tokio::spawn(async move {
            let result = crate::update::run_update(env!("CARGO_PKG_VERSION"))
                .await
                .map(|outcome| match outcome {
                    crate::update::UpdateOutcome::Updated { version, .. } => format!(
                        "Updated to v{version}. Restart veronica to use the new version."
                    ),
                    crate::update::UpdateOutcome::Staged { version, path } => format!(
                        "v{version} was downloaded to {}. Quit veronica, replace the binary, and start again.",
                        path.display()
                    ),
                    crate::update::UpdateOutcome::UpToDate { version } => {
                        format!("Already on the latest version (v{version}).")
                    }
                })
                .map_err(|error| error.to_string());
            let _ = sender.send(AppEvent::UpdateFinished(result));
        });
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
                    if let Some(label) = model
                        .label
                        .as_ref()
                        .filter(|label| label.as_str() != model.id)
                    {
                        line.push_str(&format!("   {label}"));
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
                self.say(format!(
                    "Could not list models: {error}\n\
                     This provider may not implement the /models endpoint — set the model id directly with /model <id>."
                ));
            }
            AppEvent::UpdateFinished(result) => match result {
                Ok(message) => self.say(message),
                Err(error) => self.say(format!("Update failed: {error}")),
            },
        }
    }

    /// Switches every agent to a different model.
    fn apply_model(&mut self, model: &str) -> Result<()> {
        self.config.set_model(model)?;
        self.orchestrator.set_model(model);
        self.refresh_connection();
        self.say(format!("Model set to {model}. Every agent now uses it."));
        Ok(())
    }

    /// Switches the provider preset, and optionally the endpoint it talks to.
    fn apply_provider(&mut self, provider: &str, base_url: Option<&str>) {
        match self.apply_provider_inner(provider, base_url) {
            Ok(()) => {
                let preset_label = crate::config::provider_preset(&self.config.api.provider)
                    .map(|preset| preset.label)
                    .unwrap_or(self.config.api.provider.as_str());
                let host = self.orchestrator.llm_client().endpoint_host();
                self.say(format!("Provider set to {preset_label} ({host})."));
                // A provider switch usually means "now pick a model": fetch
                // the catalogue in the background right away.
                self.request_models();
            }
            Err(error) => self.say(format!("{error}")),
        }
    }

    fn apply_provider_inner(&mut self, provider: &str, base_url: Option<&str>) -> Result<()> {
        self.config.set_provider(provider, base_url)?;
        self.config.validate_endpoint()?;
        self.orchestrator.apply_api_config(self.config.clone())?;
        self.refresh_connection();
        Ok(())
    }

    /// Points the configuration at a custom endpoint URL.
    ///
    /// Typing the URL *is* the acknowledgement that the credential may go
    /// there, so a non-built-in host is added to the trusted list — the same
    /// rule `/provider custom <url>` follows.
    fn apply_endpoint(&mut self, url: &str) {
        match self.config.set_endpoint(url) {
            Ok(()) => {
                let result = self.save_config();
                self.report(result);
                if let Err(error) = self.config.validate_endpoint() {
                    self.say(format!("Endpoint saved, but: {error}"));
                    return;
                }
                match self.orchestrator.apply_api_config(self.config.clone()) {
                    Ok(()) => {
                        self.refresh_connection();
                        self.say(format!(
                            "Endpoint set to {} ({}). Fetching models…",
                            self.config.api.base_url.as_deref().unwrap_or(""),
                            self.orchestrator.llm_client().endpoint_host()
                        ));
                        self.request_models();
                    }
                    Err(error) => self.say(format!("{error}")),
                }
            }
            Err(error) => self.say(format!("{error}")),
        }
    }

    /// Stores a pasted API key.
    ///
    /// The provider is auto-detected from the key prefix when it names one
    /// (`sk-or-v1-` → OpenRouter, `nvapi-` → NVIDIA, …). The key is written to
    /// the config file (0600) and never echoed into the chat.
    fn apply_api_key(&mut self, key: &str) {
        let key = key.trim();
        if key.is_empty() {
            self.say("The key was empty — nothing was saved.");
            return;
        }

        let previous_provider = self.config.api.provider.clone();
        let provider = self.config.set_api_key(key);
        let detected = provider != previous_provider || crate::llm::route_for_key(key).is_some();

        let result = self.save_config();
        self.report(result);
        match self.orchestrator.apply_api_config(self.config.clone()) {
            Ok(()) => {
                self.refresh_connection();
                if detected {
                    self.say(format!(
                        "API key saved — detected provider: {}. Fetching models…",
                        crate::config::provider_preset(&provider)
                            .map(|preset| preset.label)
                            .unwrap_or(provider.as_str())
                    ));
                } else {
                    self.say(
                        "API key saved. The key does not name a provider — if this is a custom or local endpoint, set it with /endpoint <url> or /provider custom <url>."
                            .to_string(),
                    );
                    if self.config.api.base_url.is_none() {
                        self.say(
                            "No endpoint configured yet. Local servers need no key: /provider ollama or /provider lmstudio, or /endpoint http://127.0.0.1:PORT/v1."
                                .to_string(),
                        );
                    }
                }
                self.request_models();
            }
            Err(error) => self.say(format!("{error}")),
        }
    }

    fn save_config(&mut self) -> Result<()> {
        let path = self.config.save()?;
        self.say(format!("Settings written to {}", path.display()));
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
                let _ = events.send(PipelineEvent::Failed(format!("{error:#}")));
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
                let _ = events.send(PipelineEvent::Failed(format!("{error:#}")));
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
            PipelineEvent::Answered(task) => {
                // The Planner answered a question directly: the Output event
                // already showed the reply; this only ends the run.
                self.task_handle = None;
                self.state.current_task = Some(task);
                self.state.is_processing = false;
            }
            PipelineEvent::Failed(error) => {
                self.task_handle = None;
                self.state.is_processing = false;
                self.state.error = Some(error.clone());
                self.state.add_message(
                    MessageRole::System,
                    format!("Task failed: {error:#}"),
                    None,
                );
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
        assert_eq!(parse_command("providers"), Command::Providers);
        assert_eq!(parse_command("languages"), Command::Languages);
        assert_eq!(parse_command("lang rust"), Command::Lang("rust".into()));
        assert_eq!(parse_command("models"), Command::Models);
        assert_eq!(parse_command("save"), Command::Save);
        assert_eq!(parse_command("setup"), Command::Setup);
        assert_eq!(parse_command("update"), Command::Update);
        assert_eq!(parse_command("approve"), Command::Approve);
        assert_eq!(parse_command("discard"), Command::Discard);
        assert_eq!(parse_command("clear"), Command::Clear);
        assert_eq!(parse_command("quit"), Command::Quit);
        assert_eq!(parse_command("version"), Command::Version);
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
        assert_eq!(parse_command("API"), Command::Api(None));
    }

    #[test]
    fn api_aliases_all_parse() {
        assert_eq!(parse_command("api"), Command::Api(None));
        assert_eq!(parse_command("apikey"), Command::Api(None));
        assert_eq!(parse_command("key"), Command::Api(None));
        assert_eq!(
            parse_command("api sk-secret"),
            Command::Api(Some("sk-secret".into()))
        );
    }

    #[test]
    fn provider_command_captures_id_and_endpoint() {
        assert_eq!(
            parse_command("provider openrouter"),
            Command::Provider {
                id: "openrouter".into(),
                base_url: None
            }
        );
        assert_eq!(
            parse_command("provider custom https://models.example.com/v1"),
            Command::Provider {
                id: "custom".into(),
                base_url: Some("https://models.example.com/v1".into())
            }
        );
        assert_eq!(
            parse_command("provider"),
            Command::Provider {
                id: String::new(),
                base_url: None
            }
        );
    }

    #[test]
    fn endpoint_and_allowhost_commands() {
        assert_eq!(
            parse_command("endpoint http://127.0.0.1:11434/v1"),
            Command::Endpoint("http://127.0.0.1:11434/v1".into())
        );
        assert_eq!(
            parse_command("allowhost models.example.com"),
            Command::AllowHost("models.example.com".into())
        );
        assert_eq!(
            parse_command("allow-host models.example.com"),
            Command::AllowHost("models.example.com".into())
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
