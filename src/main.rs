//! Veronica Code — AI-powered coding agent with four-agent orchestration.
//!
//! Workflow: Planner → Coder → Reviewer → Executor, with a human approval
//! gate. The Planner answers questions directly; only real work enters the
//! file-changing pipeline.

mod agents;
mod app;
mod config;
mod events;
mod llm;
mod state;
mod tui;
mod ui;
mod update;

use std::path::PathBuf;

use anyhow::Result;
use clap::{CommandFactory, FromArgMatches, Parser};
use tracing_subscriber::EnvFilter;

use app::App;
use config::{ApiStyle, AuthStyle, Config, Overrides};
use llm::LlmClient;

/// Names the tool also answers to, next to `vero`.
pub const ALIASES: [&str; 2] = ["veronica", "veronika"];

#[derive(Parser, Debug)]
#[command(name = "vero", version, about = "Veronica Code — AI Coding Agent", long_about = None)]
struct Args {
    /// Path to a configuration file (TOML legacy or JSON).
    #[arg(short, long, value_name = "PATH")]
    config: Option<PathBuf>,

    /// Provider preset id (see --list-providers) or "custom".
    #[arg(long, value_name = "ID")]
    provider: Option<String>,

    /// Provider endpoint (OpenAI-compatible APIs included).
    #[arg(long = "base-url", value_name = "URL")]
    base_url: Option<String>,

    /// Model identifier understood by the selected provider.
    #[arg(long, value_name = "ID")]
    model: Option<String>,

    /// Wire format for custom endpoints: openai | anthropic | gemini.
    #[arg(long = "api-style", value_name = "STYLE")]
    api_style: Option<String>,

    /// Credential style: bearer | x-api-key | api-key | query.
    #[arg(long = "auth-style", value_name = "STYLE")]
    auth_style: Option<String>,

    /// Workspace directory that Veronica Code may inspect.
    #[arg(short, long, value_name = "PATH")]
    workspace: Option<PathBuf>,

    /// Trust an additional API endpoint host with the API credential.
    /// Repeatable.
    #[arg(long = "allow-host", value_name = "HOST")]
    allow_host: Vec<String>,

    /// Allow a plain HTTP endpoint that is not on the loopback interface.
    #[arg(long)]
    allow_insecure_endpoint: bool,

    /// Persist the values above to the local config and exit (no UI).
    #[arg(long)]
    configure: bool,

    /// Validate configuration and exit without starting the TUI.
    #[arg(long)]
    check: bool,

    /// List the models the configured provider offers, then exit.
    #[arg(long)]
    list_models: bool,

    /// Print every supported provider preset, then exit.
    #[arg(long)]
    list_providers: bool,

    /// Check GitHub for a newer release and install it, then exit.
    #[arg(long)]
    update: bool,

    /// Write verbose logs to veronica-code.log.
    #[arg(long)]
    debug: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    let invoked = invoked_name();
    let matches = Args::command()
        .name(invoked)
        .bin_name(invoked)
        .get_matches();
    let args = Args::from_arg_matches(&matches)?;
    init_logging(args.debug)?;

    if args.update {
        match update::run_update(env!("CARGO_PKG_VERSION")).await {
            Ok(update::UpdateOutcome::Updated { version, .. }) => {
                println!("Updated to v{version}. Restart vero to use the new version.");
            }
            Ok(update::UpdateOutcome::Staged { version, path }) => {
                println!(
                    "v{version} was downloaded to {}.\nQuit vero, replace the binary, and start again.",
                    path.display()
                );
            }
            Ok(update::UpdateOutcome::UpToDate { version }) => {
                println!("Already on the latest version (v{version}).");
            }
            Err(error) => {
                eprintln!("update failed: {error}");
                std::process::exit(1);
            }
        }
        return Ok(());
    }

    if args.list_providers {
        print_providers();
        return Ok(());
    }

    let overrides = Overrides {
        provider: args.provider.clone(),
        base_url: args.base_url.clone(),
        model: args.model.clone(),
        api_style: args.api_style.as_deref().and_then(ApiStyle::parse),
        auth_style: args.auth_style.as_deref().and_then(AuthStyle::parse),
        allowed_hosts: args.allow_host.clone(),
        workspace: args.workspace.clone(),
        allow_insecure_endpoint: args.allow_insecure_endpoint,
        ..Default::default()
    };

    let config = if let Some(path) = args.config.as_deref() {
        // An explicit --config file is a deliberate choice, so it may live
        // anywhere — including inside a project.
        Config::load_file(path, &overrides)?
    } else {
        Config::load(&overrides)?
    };

    if args.configure {
        let path = config.save()?;
        println!("Configuration written to {}", path.display());
        for line in config::describe_config(&config) {
            println!("{line}");
        }
        return Ok(());
    }

    config.validate()?;

    if args.check {
        println!("Veronica Code configuration is valid.");
        for line in config::describe_config(&config) {
            println!("{line}");
        }
        println!(
            "API key: {}",
            if config.get_api_key().is_some() {
                "configured (hidden)"
            } else {
                "missing — /api inside the TUI, or VERONICA_API_KEY"
            }
        );

        // A real check pings the provider's model catalogue. A missing key or
        // endpoint is reported but does not fail the check — the TUI can still
        // start and `/api` fixes it.
        let client = LlmClient::from_config(&config)?;
        match client.list_models().await {
            Ok(models) => println!("Connection: OK — {} model(s) available", models.len()),
            Err(error) => println!("Connection: FAILED — {error}"),
        }
        return Ok(());
    }

    if args.list_models {
        let client = LlmClient::from_config(&config)?;
        match client.list_models().await {
            Ok(models) => {
                println!(
                    "{} model(s) available from {}:",
                    models.len(),
                    client.endpoint_host()
                );
                for model in models {
                    match model.context_length {
                        Some(context) => println!("  {}\t{context}", model.id),
                        None => println!("  {}", model.id),
                    }
                }
            }
            Err(error) => {
                eprintln!("could not list models: {error}");
                std::process::exit(1);
            }
        }
        return Ok(());
    }

    App::new(config).await?.run().await
}

fn print_providers() {
    use config::{ProviderGroup, PROVIDER_PRESETS};
    for group in [
        ProviderGroup::Hosted,
        ProviderGroup::Local,
        ProviderGroup::Custom,
    ] {
        println!("{}:", group.as_str());
        for preset in PROVIDER_PRESETS.iter().filter(|p| p.group == group) {
            println!("  {:<14} {:<28} {}", preset.id, preset.label, preset.hint);
        }
        println!();
    }
}

/// The name the binary was invoked under.
///
/// The tool installs as `vero` and also answers to `veronica` and `veronika`.
/// Whichever alias the user typed is what the help text and the version line
/// show, so the interface never contradicts the command that was run.
fn invoked_name() -> &'static str {
    std::env::args_os()
        .next()
        .map(PathBuf::from)
        .and_then(|path| {
            path.file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
        })
        .and_then(|name| {
            ALIASES
                .iter()
                .copied()
                .find(|alias| *alias == name.as_str())
        })
        .unwrap_or("vero")
}

fn init_logging(debug: bool) -> Result<()> {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new(if debug { "debug" } else { "info" }));

    if debug {
        let mut options = std::fs::OpenOptions::new();
        options.create(true).append(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let log_file = options.open("veronica-code.log")?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions("veronica-code.log", std::fs::Permissions::from_mode(0o600))?;
        }
        tracing_subscriber::fmt()
            .with_env_filter(filter)
            .with_ansi(false)
            .with_writer(move || log_file.try_clone().expect("log file must be cloneable"))
            .init();
    } else {
        tracing_subscriber::fmt()
            .with_env_filter(filter)
            .with_writer(std::io::sink)
            .init();
    }

    Ok(())
}
