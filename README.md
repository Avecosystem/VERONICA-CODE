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

The boundary is enforced by Rust code, not by the model. The model can only produce
proposals; every proposal is re-checked before anything touches the filesystem.

Additional protections:

- Workspace-relative paths only; parent traversal and out-of-workspace targets are rejected.
- Sensitive files such as `.env`, keys, credentials, and secrets are excluded from model context — including files the Planner explicitly asks to read.
- Symbolic links are never traversed, so a link inside the repository cannot pull in a file from outside it.
- A deny list (`.git/**`, `.github/workflows/**`, `.env*`, `*.pem`, `*.key`, and user additions) blocks protected paths before a proposal is even shown.
- Modified files must still match the content reviewed by the Reviewer.
- Writes are atomic (temporary file plus rename), and the whole change set is validated before the first write.
- Only non-destructive verification commands are allowed; shell chaining, redirection, network commands, installs, and deployments are rejected.
- Verification commands run with a scrubbed environment: the API key and every other secret are absent.
- The API credential is only sent to a host you acknowledged, over HTTPS, and redirects are refused.
- API keys are read from `VERO_API_KEY`, provider-specific environment variables, or configuration and are redacted from debug output.

There is no auto-approve mode and no configuration key that suppresses the approval prompt.

The threat model, the findings, and the known limits — including the absence of an OS
sandbox — are in [SECURITY.md](SECURITY.md).

## Documentation

| Document | Contents |
|---|---|
| [SECURITY.md](SECURITY.md) | Threat model, enforced controls, findings, hardening roadmap |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Failure modes, runbook, reliability roadmap |
| [docs/COMPETITIVE-ANALYSIS.md](docs/COMPETITIVE-ANALYSIS.md) | Competitive position, moat, gap analysis |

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
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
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
| `SHA256SUMS` | Checksums for every published asset |
| `veronica-code-<version>.tar.gz` | Source archive |

The included installer accepts the repository slug explicitly and picks the matching asset automatically:

```bash
export VERONICA_CODE_REPO="Avecosystem/VERONICA-CODE"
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

A configuration file in the current working directory is **not** loaded: a cloned
repository must not be able to ship a configuration that redirects your API credential.
Pass a project-local file explicitly with `--config ./veronica-code.toml`.

Configuration files are layered: omitted sections and fields use safe defaults.

```toml
[api]
provider = "openrouter"
model = "openai/gpt-4o-mini"
# base_url = "https://openrouter.ai/api/v1"
temperature = 0.7
max_tokens = 4096
timeout_secs = 120
# allow_insecure_endpoint = false
# allowed_hosts = []  # Hosts explicitly trusted with the API credential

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
# protected_paths = ["my-secrets"]  # Added to the built-in deny list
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
| `VERO_ALLOW_HOST` | Comma-separated hosts trusted with the credential |
| `VERO_ALLOW_INSECURE_ENDPOINT` | `1`/`true` permits plain HTTP outside loopback |

For an `openai-compatible` provider, a base URL is required:

```toml
[api]
provider = "openai-compatible"
model = "your-model-id"
base_url = "https://your-endpoint.example/v1"
allowed_hosts = ["your-endpoint.example"]
```

The host must be acknowledged before the credential is sent to it — with `allowed_hosts`,
`--allow-host`, or `VERO_ALLOW_HOST`. Plain HTTP is refused unless the host is on the
loopback interface or `--allow-insecure-endpoint` is passed.

## CLI options

```text
-c, --config <PATH>        Load a TOML configuration file
    --provider <NAME>      Override the configured provider
    --model <ID>           Override the configured model
-w, --workspace <PATH>     Override the workspace root
    --allow-host <HOST>    Trust an additional endpoint host with the credential
    --allow-insecure-endpoint  Permit plain HTTP outside loopback
    --check                Validate configuration and exit
    --debug                Write logs to veronica-code.log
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

docs/
├── OPERATIONS.md          # Failure modes, runbook, reliability roadmap
└── COMPETITIVE-ANALYSIS.md # Competitive position and gap analysis
```

## License

MIT. See [LICENSE](LICENSE).
