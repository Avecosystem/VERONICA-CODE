//! Veronica Code — AI-powered coding agent with four-agent orchestration.
//!
//! Workflow: Planner → Coder → Reviewer → Executor.

mod agents;
mod app;
mod config;
mod events;
mod llm;
mod state;
mod tui;
mod ui;

use std::path::PathBuf;

use anyhow::Result;
use clap::{CommandFactory, FromArgMatches, Parser};
use tracing_subscriber::EnvFilter;

use app::App;
use config::Config;
use llm::LlmClient;

/// Names the tool also answers to, next to `vero`.
pub const ALIASES: [&str; 2] = ["veronica", "veronika"];

#[derive(Parser, Debug)]
#[command(name = "vero", version, about = "Veronica Code — AI Coding Agent")]
struct Args {
    /// Path to a TOML configuration file.
    #[arg(short, long, value_name = "PATH")]
    config: Option<PathBuf>,

    /// AI provider: openrouter, openai, or openai-compatible.
    #[arg(long, value_name = "NAME")]
    provider: Option<String>,

    /// Model identifier understood by the selected provider.
    #[arg(long, value_name = "ID")]
    model: Option<String>,

    /// Workspace directory that Veronica Code may inspect.
    #[arg(short, long, value_name = "PATH")]
    workspace: Option<PathBuf>,

    /// Trust an additional API endpoint host with the API credential.
    #[arg(long = "allow-host", value_name = "HOST")]
    allow_host: Vec<String>,

    /// Allow a plain HTTP endpoint that is not on the loopback interface.
    #[arg(long)]
    allow_insecure_endpoint: bool,

    /// Validate configuration and exit without starting the TUI.
    #[arg(long)]
    check: bool,

    /// List the models the configured provider offers, then exit.
    #[arg(long)]
    list_models: bool,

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

    let mut config = Config::load(args.config.as_deref())?;

    if let Some(provider) = args.provider {
        config.api.provider = provider;
    }
    if let Some(model) = args.model {
        config.api.model = model;
    }
    if let Some(workspace) = args.workspace {
        config.workspace.root = Some(workspace);
    }
    for host in args.allow_host {
        let host = host.trim().to_string();
        if !host.is_empty() && !config.api.allowed_hosts.iter().any(|h| h == &host) {
            config.api.allowed_hosts.push(host);
        }
    }
    if args.allow_insecure_endpoint {
        config.api.allow_insecure_endpoint = true;
    }

    config.validate()?;

    if args.check {
        println!("Veronica Code configuration is valid.");
        println!("Provider: {}", config.api.provider);
        println!("Model: {}", config.api.model);
        println!("Endpoint host: {}", config.get_base_host()?);
        println!(
            "API key: {}",
            if config.get_api_key().is_some() {
                "configured"
            } else {
                "not configured (set VERO_API_KEY)"
            }
        );
        println!(
            "Workspace: {}",
            config
                .workspace
                .root
                .as_deref()
                .unwrap_or_else(|| std::path::Path::new("."))
                .display()
        );
        println!(
            "Protected paths: {}",
            config
                .workspace
                .protected_paths
                .iter()
                .map(|path| path.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        );
        return Ok(());
    }

    if args.list_models {
        let client = LlmClient::new(&config)?;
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
