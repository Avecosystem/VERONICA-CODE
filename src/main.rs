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
use clap::Parser;
use tracing_subscriber::EnvFilter;

use app::App;
use config::Config;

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

    /// Validate configuration and exit without starting the TUI.
    #[arg(long)]
    check: bool,

    /// Write verbose logs to veronica-code.log.
    #[arg(long)]
    debug: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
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

    config.validate()?;

    if args.check {
        println!("Veronica Code configuration is valid.");
        println!("Provider: {}", config.api.provider);
        println!("Model: {}", config.api.model);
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
        return Ok(());
    }

    App::new(config).await?.run().await
}

fn init_logging(debug: bool) -> Result<()> {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new(if debug { "debug" } else { "info" }));

    if debug {
        let log_file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open("veronica-code.log")?;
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
