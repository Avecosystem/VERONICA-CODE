# Veronica Code

> A terminal-native AI coding agent with four-agent orchestration: **Planner → Coder → Reviewer → Executor**

![Rust](https://img.shields.io/badge/rust-stable-orange.svg)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

Veronica Code is a native Rust TUI powered by Ratatui. It uses OpenRouter's OpenAI-compatible chat-completions API to plan a change, propose file contents, review the proposal, and prepare safe verification commands.

## Safety model

The workflow never writes files while planning:

1. **Planner** inspects a bounded, sanitized workspace context and creates a plan.
2. **Coder** proposes complete file contents in memory.
3. **Reviewer** approves the proposal or returns structured feedback to the Coder.
4. **Executor** proposes verification commands and waits for user approval.
5. The user presses **A** to apply the reviewed files and run the allow-listed commands, or **Esc** to discard the proposal.

Additional protections:

- Workspace-relative paths only; parent traversal and out-of-workspace targets are rejected.
- Sensitive files such as `.env`, keys, credentials, and secrets are excluded from model context.
- Modified files must still match the content reviewed by the Reviewer.
- Only non-destructive verification commands are allowed; shell chaining, redirection, network commands, installs, and deployments are rejected.
- API keys are read from `VERO_API_KEY`, provider-specific environment variables, or configuration and are redacted from debug output.

## Features

- Four-agent workflow with bounded reviewer/coder retries
- Live Ratatui TUI with Chat, Agents, Execution, and Files views
- Explicit approval before any file mutation or command execution
- OpenRouter, OpenAI, and custom OpenAI-compatible providers
- Layered TOML configuration and environment-variable overrides
- Async provider requests with timeouts and bounded exponential backoff
- Cross-platform native binary distribution through GitHub Releases

## Requirements

- Rust stable toolchain
- An OpenRouter API key, an OpenAI API key, or access to an OpenAI-compatible endpoint

## Installation

### From source

```bash
git clone https://github.com/OWNER/veronica-code.git
cd veronica-code
cargo install --path .
```

The installed command is `vero`.

### Pre-built binary

Release artifacts are produced by `.github/workflows/release.yml` when a `v*` tag is pushed. Download the asset for your platform from the repository's GitHub Releases page:

| Asset | Platform |
|---|---|
| `vero-linux-x86_64` | Linux x86_64 |
| `vero-linux-aarch64` | Linux ARM64 |
| `vero-macos-x86_64` | macOS Intel |
| `vero-macos-aarch64` | macOS Apple Silicon |
| `vero-windows-x86_64.exe` | Windows x86_64 |

The included installer accepts the repository slug explicitly and picks the matching asset automatically:

```bash
export VERONICA_CODE_REPO="OWNER/veronica-code"
curl -fsSL "https://raw.githubusercontent.com/$VERONICA_CODE_REPO/main/install.sh" | bash
```

The installer places `vero` in `$HOME/.local/bin`.

## Quick start

```bash
export VERO_API_KEY="your-openrouter-key"
cd /path/to/your/project
vero
```

Type a request in the TUI and press **Enter**. Use **Tab** to switch views. When the Reviewer approves the proposal and the Executor has prepared its commands, press **A** to apply and execute.

Validate configuration without starting the TUI:

```bash
vero --check
```

## Configuration

Veronica Code searches for the first available user configuration file:

1. `~/.config/veronica-code/config.toml`
2. `~/.veronica-code.toml`
3. `./veronica-code.toml`

Configuration files are layered: omitted sections and fields use safe defaults.

```toml
[api]
provider = "openrouter"
model = "openai/gpt-4o-mini"
# base_url = "https://openrouter.ai/api/v1"
temperature = 0.7
max_tokens = 4096
timeout_secs = 120

[ui]
theme = "tokyo-night" # dark, light, tokyo-night
show_line_numbers = true
show_agent_stream = true
animation_speed = 100

[agents]
max_iterations = 3

[agents.planner]
enabled = true
temperature = 0.3
max_tokens = 4096

[workspace]
# root = "/path/to/project"
ignore_patterns = [".git", "target", "node_modules", "dist", "build", "*.log"]
watch_files = false
```

### Environment variables

| Variable | Purpose |
|---|---|
| `VERO_API_KEY` | Primary API credential for any provider |
| `OPENROUTER_API_KEY` | OpenRouter credential fallback |
| `OPENAI_API_KEY` | OpenAI credential fallback |
| `VERO_PROVIDER` | `openrouter`, `openai`, or `openai-compatible` |
| `VERO_MODEL` | Provider model identifier |
| `VERO_BASE_URL` | Base URL for a custom OpenAI-compatible provider |
| `VERO_WORKSPACE` | Workspace root |
| `VERO_MAX_ITERATIONS` | Maximum coder/reviewer attempts, from 1 to 20 |

For an `openai-compatible` provider, a base URL is required:

```toml
[api]
provider = "openai-compatible"
model = "your-model-id"
base_url = "https://your-endpoint.example/v1"
```

## CLI options

```text
-c, --config <PATH>       Load a TOML configuration file
    --provider <NAME>     Override the configured provider
    --model <ID>          Override the configured model
-w, --workspace <PATH>    Override the workspace root
    --check               Validate configuration and exit
    --debug               Write logs to veronica-code.log
```

## TUI controls

| Key | Action |
|---|---|
| `Enter` | Submit the request |
| `A` | Apply the reviewed proposal and run verification |
| `Esc` | Cancel a running task or discard a pending proposal |
| `Tab` / `Shift+Tab` | Cycle through the four views |
| `Ctrl+C` | Quit |
| `Ctrl+A` / `Ctrl+E` | Move to the start/end of input |
| `Ctrl+K` / `Ctrl+U` | Kill forward/backward in the input |

## Workflow

```text
User request
    │
    ▼
Planner ──► plan + bounded workspace context
    │
    ▼
Coder ────► in-memory proposed file contents
    │
    ▼
Reviewer ─► approve, or send feedback back to Coder (bounded retries)
    │
    ▼
Executor ─► propose safe verification commands
    │
    ▼
Awaiting approval ──A──► apply reviewed files + run commands
             │
             └─Esc────► discard; no files changed
```

## Development

```bash
cargo fmt --all -- --check
cargo check --all-targets
cargo test --all-targets
cargo clippy --all-targets -- -D warnings
cargo run -- --debug
```

## Project structure

```text
src/
├── main.rs       # CLI entry point
├── app.rs        # Async event loop and approval handling
├── config.rs     # Layered configuration and credential lookup
├── state.rs      # Shared typed state and contracts
├── agents.rs     # Four-agent orchestration and safety boundaries
├── llm.rs        # OpenAI-compatible provider client
├── events.rs     # Crossterm event stream
├── tui.rs        # Terminal lifecycle
└── ui.rs         # Ratatui rendering and input handling
```

## License

MIT. See [LICENSE](LICENSE).
