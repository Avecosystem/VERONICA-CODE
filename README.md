<p align="center">
  <img width="320px" alt="Veronica AI" src="assets/veronica-ai-logo.png">
</p>
<p align="center">
  <a href="https://github.com/Avecosystem/VERONICA-CODE/releases/latest"><b>⬇️ Latest Release</b></a> |
  <a href="#1-introduction-of-veronica-code"><b>Introduction</b></a> |
  <a href="#3-architecture-the-four-agent-workflow"><b>Workflow</b></a> |
  <a href="#4-the-safety-boundary"><b>🔐 Safety</b></a> |
  <a href="#5-installation"><b>Installation</b></a> |
  <a href="#6-how-to-use"><b>How to Use</b></a> |
  <a href="docs/OPERATIONS.md"><b>🛠 Operations</b></a> |
  <a href="docs/COMPETITIVE-ANALYSIS.md"><b>⚔️ Competitive Analysis</b></a>
</p>
<p align="center">
  <b>Built by AV Ecosystem · Avecosystem</b><br>
  <sub>A terminal-native AI coding agent with a deterministic, model-independent safety boundary</sub>
</p>

<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/rust-stable-orange.svg">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue.svg">
  <img alt="Platforms" src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey.svg">
  <img alt="Tests" src="https://img.shields.io/badge/tests-54%20passed-brightgreen.svg">
  <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-rustls%20only-blue.svg">
</p>

<hr>

### 1. Introduction of Veronica Code

**Veronica Code** is a terminal-native AI coding agent written in Rust. It plans a change,
proposes file contents, reviews its own proposal, prepares safe verification commands, and
then stops and waits for a human before anything touches your filesystem.

Unlike most coding agents, where the model is trusted to behave and the tool only relays its
requests, Veronica Code treats the model as an **untrusted proposal generator**. Every
proposal is re-parsed, re-validated, and re-checked by Rust code before it is allowed to act.

The result is a tool whose safety properties do not depend on which model you point it at:
the same path rules, command rules, environment scrubbing, and approval gate apply whether
you run a frontier model or a local 7B model on your own laptop.

There is no website, no web app, and no companion software to install. You download one
binary, put it on your `PATH`, and run `veronica` (or ``, or `veronica`) in a terminal.

<p align="center">
  <b>Planner → Coder → Reviewer → Executor</b><br>
  <sub>Read-only preparation · Mandatory human gate · Deterministic enforcement</sub>
</p>

- **Four-agent orchestration**: A Planner reads a bounded, sanitized workspace; a Coder drafts complete file contents in memory; a Reviewer approves or sends structured feedback back; an Executor proposes allow-listed verification commands.

- **Read-only until approval**: The first three agents never write a file and never spawn a process. The filesystem is touched only after the user presses `A`.

- **Model-independent safety**: Path containment, symlink refusal, sensitive-file exclusion, protected-path denial, shell-metacharacter rejection, environment scrubbing, and endpoint trust are all enforced in Rust — not in the prompt.

- **Provider-neutral**: Works with OpenRouter, OpenAI, and any OpenAI-compatible endpoint, including local servers such as Ollama, vLLM, and LM Studio.

- **Any API, any model, chosen at runtime**: `/models` asks the provider for its catalogue, `/use <number>` switches every agent to the model you pick, and `/provider` points the tool at another endpoint. The model list is fetched from the provider itself, so nothing is hard-coded.

- **Native terminal UI**: Ratatui + Crossterm, four views (Chat, Agents, Execution, Files), no web server, no browser, no daemon.

- **One binary, three names**: `veronica`, `veronica`, and `` are the same program. No runtime, no virtualenv, no companion service — download one file and it runs.

- **Auditable by design**: 54 automated tests, zero clippy warnings under `-D warnings`, and a published threat model that states what the tool does *not* protect against.

#### Repository layout at a glance

```text
Veronica Code
├── Planner    reads a sanitized, bounded workspace context
├── Coder      drafts proposed file contents in memory
├── Reviewer   approves, or returns structured feedback to the Coder
└── Executor   proposes safe verification commands
                     │
                     ▼
             ┌───────────────────┐
             │  Awaiting approval │  ← you press A
             └───────────────────┘
                │                │
             A (apply)      Esc (discard)
                │                │
                ▼                ▼
      atomic writes +       nothing changed
      scrubbed commands
```

<hr>

### 2. Highlights

- **Zero ambient authority**: Verification commands run with `env_clear()` plus an explicit allow-list (`PATH`, `HOME`, `LANG`, `CARGO_HOME`, `RUSTUP_HOME`, …). Your API key is not in the child process's environment.

- **No configuration in the working directory is auto-loaded**: A cloned repository cannot ship a `veronica-code.toml` that redirects your credential to an attacker's host. Project-local config must be passed explicitly with `--config`.

- **Credential destination is an explicit decision**: The API key is only sent over HTTPS to a host you acknowledged (`--allow-host`, `VERONICA_ALLOW_HOST`, or `api.allowed_hosts`). Plain HTTP is refused outside loopback, and HTTP redirects are refused outright.

- **Secrets never enter the model's context**: `.env`, `*.pem`, `*.key`, `credentials.json`, `.netrc`, `secrets.yaml` and friends are excluded from the workspace snapshot — including when the Planner explicitly asks to read one.

- **Symlinks are never traversed**: A link inside the repository cannot pull a file in from outside it. Every context entry is canonicalized and re-checked for workspace containment.

- **Protected paths are denied before review**: `.git/**` and `.github/workflows/**` are blocked by default, and your own `workspace.protected_paths` are merged *additively* so a config file can never weaken the built-in list.

- **Atomic, whole-set writes**: The entire change set is validated before the first byte is written, and each file lands via temporary file plus rename, so an interrupted write cannot leave a truncated file.

- **Stale-review detection**: If a file changes on disk after the Reviewer approved it, the approval is discarded rather than applied blindly.

- **Refusals are loud**: Blocked reads, rejected commands, and refused proposals are surfaced as explicit notices in the TUI instead of being silently dropped.

<hr>

### 3. Architecture: The Four-Agent Workflow

```text
User request
    │
    ▼
Planner ──► plan + bounded, sanitized workspace context
    │
    ▼
Coder ────► in-memory proposed file contents (nothing written)
    │
    ▼
Reviewer ─► approve, or send feedback back to the Coder (bounded retries)
    │
    ▼
Executor ─► propose safe verification commands
    │
    ▼
Awaiting approval ──A──► apply reviewed files + run commands
             │
             └─Esc────► discard; no files changed
```

| Agent | May read | May write | May execute | Notes |
|---|---|---|---|---|
| **Planner** | ✅ sanitized workspace | ❌ | ❌ | Builds the task plan and the bounded context |
| **Coder** | ✅ via context | ❌ | ❌ | Produces complete file contents in memory |
| **Reviewer** | ✅ proposal | ❌ | ❌ | Approves or returns structured feedback |
| **Executor** | ✅ | ❌ | ❌ | Prepares allow-listed commands only |
| **User (`A`)** | — | ✅ approved set | ✅ approved set | The only actor with write authority |

Retries between the Coder and the Reviewer are bounded (`agents.max_iterations`, default 3).
The workflow fails closed: if the Reviewer does not approve, nothing is proposed for execution.

#### TUI views

| View | What it shows |
|---|---|
| **Chat** | The conversation, agent output, and system notices |
| **Agents** | Per-agent status and streaming output |
| **Execution** | The commands awaiting approval and their results |
| **Files** | The reviewed change set, file by file |

<hr>

### 4. The Safety Boundary

The boundary is enforced by Rust code, not by the model. The model can only produce
proposals; every proposal is re-checked before anything touches the filesystem.

| Control | What it blocks | Where |
|---|---|---|
| Workspace containment | `../` traversal, absolute paths, out-of-workspace targets | `src/agents.rs` |
| Symlink refusal | Links that resolve outside the workspace | `src/agents.rs` |
| Sensitive-file exclusion | `.env`, keys, credentials, secrets — in context *and* on explicit read | `src/agents.rs`, `src/config.rs` |
| Protected-path denial | `.git/**`, `.github/workflows/**`, user additions | `src/config.rs`, `src/agents.rs` |
| Command allow-list | `curl`, `wget`, `rm`, `chmod`, `sudo`, package managers, deploys | `src/agents.rs` |
| Shell metacharacters | `;`, `&`, `|`, `` ` ``, `$(`, `>`, `<`, `%`, `^`, newlines | `src/agents.rs` |
| Environment scrubbing | The API key and every other ambient secret | `src/agents.rs` |
| Atomic writes | Partial or truncated files after an interrupted write | `src/agents.rs` |
| Stale-review detection | Applying a proposal whose file changed after review | `src/agents.rs` |
| Endpoint trust | Credentials sent to an unacknowledged host, plain HTTP, redirects | `src/config.rs`, `src/llm.rs` |
| Approval gate | Any mutation or execution without a human `A` | `src/app.rs` |

There is **no auto-approve mode**, and no configuration key that suppresses the approval prompt.

The threat model, the complete findings list (F1–F13), the enforced-controls table, and the
known limits — including the absence of an OS-level sandbox — are in
[SECURITY.md](SECURITY.md).

<hr>

### 5. Installation

### From source

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
cargo install --path .
```

The installed command is `veronica`. Requires a stable Rust toolchain.

### One command, three names

The same binary answers to `veronica`, `veronica`, and ``. Type any of them in the
terminal and the tool starts:

```bash
veronica      # or: , or: veronica
```

Whichever name you type is the name shown in the help text and the version line, so
`veronica --version` prints `veronica 0.1.0`. The installer creates the aliases for you:
symbolic links next to the binary on macOS and Linux, small `.cmd` shims on Windows.

### Pre-built binary (recommended on macOS)

Release artifacts are produced by `.github/workflows/release.yml` whenever a `v*` tag is pushed.

| Asset | Platform |
|---|---|
| `veronica-macos-aarch64` | macOS Apple Silicon (M1/M2/M3/M4) |
| `veronica-macos-x86_64` | macOS Intel |
| `veronica-linux-x86_64` | Linux x86_64 |
| `veronica-linux-aarch64` | Linux ARM64 |
| `veronica-windows-x86_64.exe` | Windows x86_64 |
| `veronica-<platform>.tar.gz` | Bundle: the binary plus the `veronica` and `` aliases |
| `veronica-code-veronica-windows-x86_64.zip` | Windows bundle: `veronica.exe` plus the alias shims |
| `SHA256SUMS` | Checksums for every published asset |
| `veronica-code-<version>.tar.gz` | Source archive |

**macOS, one line:**

```bash
export VERONICA_CODE_REPO="Avecosystem/VERONICA-CODE"
curl -fsSL "https://raw.githubusercontent.com/$VERONICA_CODE_REPO/main/install.sh" | bash
export PATH="$HOME/.local/bin:$PATH"
```

The installer detects `uname -s` / `uname -m`, resolves the latest release tag, downloads the
matching asset, installs `veronica` into `$HOME/.local/bin`, creates the `veronica` and ``
aliases beside it, and verifies the binary by running `veronica --version`.

**macOS, manual install:**

```bash
# Apple Silicon
curl -fsSL -o veronica https://github.com/Avecosystem/VERONICA-CODE/releases/latest/download/veronica-macos-aarch64
# Intel
curl -fsSL -o veronica https://github.com/Avecosystem/VERONICA-CODE/releases/latest/download/veronica-macos-x86_64

chmod +x veronica
sudo mv veronica /usr/local/bin/    # or: mkdir -p ~/.local/bin && mv veronica ~/.local/bin/

# The aliases, if you installed the binary by hand
sudo ln -sf /usr/local/bin/veronica /usr/local/bin/veronica
sudo ln -sf /usr/local/bin/veronica /usr/local/bin/
```

Alternatively, download the platform bundle, which already contains the aliases:

```bash
curl -fsSL -O https://github.com/Avecosystem/VERONICA-CODE/releases/latest/download/veronica-macos-aarch64.tar.gz
tar -xzf veronica-macos-aarch64.tar.gz
sudo mv veronica veronica  /usr/local/bin/
```

Verify the download against the published checksums:

```bash
curl -fsSL https://github.com/Avecosystem/VERONICA-CODE/releases/latest/download/SHA256SUMS -o SHA256SUMS
shasum -a 256 -c SHA256SUMS --ignore-missing
```

<details>
<summary><b>macOS: "cannot be opened because the developer cannot be verified"</b></summary>

The release binaries are not code-signed and notarized. If you downloaded the file with a
browser (Safari, Chrome) instead of `curl`, macOS attaches a quarantine attribute and
Gatekeeper blocks the first launch. Clear it once:

```bash
xattr -d com.apple.quarantine /usr/local/bin/veronica
```

Downloading with `curl` never sets the quarantine attribute, so this step is usually
unnecessary.
</details>

<details>
<summary><b>Linux and Windows</b></summary>

```bash
# Linux
export VERONICA_CODE_REPO="Avecosystem/VERONICA-CODE"
curl -fsSL "https://raw.githubusercontent.com/$VERONICA_CODE_REPO/main/install.sh" | bash

# Windows (PowerShell)
$env:VERONICA_CODE_REPO = "Avecosystem/VERONICA-CODE"
irm "https://raw.githubusercontent.com/$VERONICA_CODE_REPO/main/install.sh" | iex
```
</details>

<hr>

### 6. How to Use

#### Quick start

```bash
export VERONICA_API_KEY="your-openrouter-key"
cd /path/to/your/project
veronica
```

Type a request in the TUI and press **Enter**. Use **Tab** to switch views. When the
Reviewer approves the proposal and the Executor has prepared its commands, press **A** to
apply and execute, or **Esc** to discard the proposal — in which case nothing is changed.

Validate configuration without starting the TUI:

```bash
veronica --check
```

```text
Veronica Code configuration is valid.
Provider: openrouter
Model: openai/gpt-4o-mini
Endpoint host: openrouter.ai
API key: configured
Workspace: /path/to/your/project
Protected paths: .git, .github/workflows, .env, .env.*, *.pem, *.key, ...
```

#### Slash commands

Anything that starts with `/` is a command instead of a request to the agents.

| Command | What it does |
|---|---|
| `/help` | Show the command list |
| `/status` | Show provider, model, endpoint, credential state, and trusted hosts |
| `/models` | Ask the current provider which models it offers |
| `/use <number\|id>` | Switch every agent to a model from the last listing |
| `/model <id>` | Switch every agent to a model by identifier |
| `/provider <name> [url]` | Switch provider, optionally with a new endpoint |
| `/save` | Write the current settings to your user configuration file |

```text
/models
  1. anthropic/claude-sonnet-4              [200000 context]
  2. openai/gpt-4o                          [128000 context]
  3. openai/gpt-4o-mini                     [128000 context]

/use 2
Model set to openai/gpt-4o. Every agent now uses it.
```

`/models` runs in the background, so a slow provider never freezes the interface. Switching
the model keeps the endpoint, the credential, and the redirect policy exactly as they were —
only the identifier the agents send changes. Switching the *provider* rebuilds the client, so
the new endpoint passes the same trust checks as the original one.

#### TUI controls

| Key | Action |
|---|---|
| `Enter` | Submit the request or run the slash command |
| `A` | Apply the reviewed proposal and run verification |
| `Esc` | Cancel a running task or discard a pending proposal |
| `Tab` / `Shift+Tab` | Cycle through the four views |
| `PageUp` / `PageDown` | Scroll the conversation; the newest message stays in view otherwise |
| `Ctrl+C` | Quit |
| `Ctrl+A` / `Ctrl+E` | Move to the start/end of input |
| `Ctrl+K` / `Ctrl+U` | Kill forward/backward in the input |

#### CLI options

```text
-c, --config <PATH>        Load a TOML configuration file
    --provider <NAME>      Override the configured provider
    --model <ID>           Override the configured model
-w, --workspace <PATH>     Override the workspace root
    --allow-host <HOST>    Trust an additional endpoint host with the credential
    --allow-insecure-endpoint  Permit plain HTTP outside loopback
    --check                Validate configuration and exit
    --list-models          List the provider's models and exit
    --debug                Write logs to veronica-code.log
```

List the available models without starting the TUI:

```bash
veronica --list-models
```

<hr>

### 7. Configuration

Veronica Code searches for the first available **user-scoped** configuration file:

1. `~/.config/veronica-code/config.toml`
2. `~/.veronica-code.toml`

A configuration file in the current working directory is **not** loaded: a cloned repository
must not be able to ship a configuration that redirects your API credential. Pass a
project-local file explicitly with `--config ./veronica-code.toml`.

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

#### Environment variables

| Variable | Purpose |
|---|---|
| `VERONICA_API_KEY` | Primary API credential for any provider |
| `OPENROUTER_API_KEY` | OpenRouter credential fallback |
| `OPENAI_API_KEY` | OpenAI credential fallback |
| `VERONICA_PROVIDER` | `openrouter`, `openai`, or `openai-compatible` |
| `VERONICA_MODEL` | Provider model identifier |
| `VERONICA_BASE_URL` | Base URL for a custom OpenAI-compatible provider |
| `VERONICA_WORKSPACE` | Workspace root |
| `VERONICA_MAX_ITERATIONS` | Maximum coder/reviewer attempts, from 1 to 20 |
| `VERONICA_ALLOW_HOST` | Comma-separated hosts trusted with the credential |
| `VERONICA_ALLOW_INSECURE_ENDPOINT` | `1`/`true` permits plain HTTP outside loopback |

Credentials are never written to disk by Veronica Code, never included in a command's
environment, and are redacted from `--debug` output. The debug log itself is created with
mode `0600` on Unix-like systems.

#### Saving settings from inside the tool

`/save` writes the current provider, model, endpoint, and trusted-host list to your
user-scoped configuration file (`~/.config/veronica-code/config.toml`, or the file you
already use). Two rules apply to that file:

- it is created with mode `0600` on Unix-like systems, because it records where your
  credential is allowed to go;
- the credential itself is **never** written — `api_key` is skipped during serialization,
  and the key still comes from `VERONICA_API_KEY` or a secret manager.

The workspace root is deliberately not written either: it belongs to one run, and
persisting it would pin every later run to the folder that happened to be open when the
settings were saved.

<hr>

### 8. Supported Providers and Models

| Provider | Endpoint | Notes |
|---|---|---|
| `openrouter` | `https://openrouter.ai/api/v1` | Default. Uses OpenRouter's OpenAI-compatible chat-completions API |
| `openai` | `https://api.openai.com/v1` | Any OpenAI chat-completions model |
| `openai-compatible` | your `base_url` | Ollama, vLLM, LM Studio, llama.cpp server, or any other OpenAI-compatible server |

Any endpoint that speaks the OpenAI chat-completions protocol works. The tool asks the
provider for its catalogue with `GET <base_url>/models`, accepts both the wrapped `{"data":
[…]}` shape and a bare array, and sorts the result by identifier. Run `/models` in the TUI
or `veronica --list-models` in the shell to see what the current provider offers, then
`/use <number>` to switch.

For a custom endpoint:

```toml
[api]
provider = "openai-compatible"
model = "your-model-id"
base_url = "https://your-endpoint.example/v1"
allowed_hosts = ["your-endpoint.example"]
```

The host must be acknowledged before the credential is sent to it — with `allowed_hosts`,
`--allow-host`, or `VERONICA_ALLOW_HOST`. Plain HTTP is refused unless the host is on the
loopback interface or `--allow-insecure-endpoint` is passed.

```bash
# Loopback (local model server) — works with no extra flags
VERONICA_BASE_URL="http://127.0.0.1:11434/v1" VERONICA_PROVIDER=openai-compatible veronica --check

# Remote host — must be acknowledged explicitly
VERONICA_BASE_URL="https://models.example.com/v1" VERONICA_PROVIDER=openai-compatible \
  VERONICA_ALLOW_HOST=models.example.com veronica --check
```

Switching at runtime, from inside the TUI:

```text
/provider openai-compatible https://models.example.com/v1
Provider set to openai-compatible (models.example.com).

/model your-model-id
Model set to your-model-id. Every agent now uses it.
```

Naming a host in `/provider` is an explicit acknowledgement of that destination, so it is
added to the trusted-host list. The endpoint still has to satisfy the HTTPS and
redirect rules before a single byte of the credential leaves the machine.

<hr>

### 9. Evaluation and Verification

Veronica Code is a tool, so its "benchmarks" are executable guarantees rather than model
scores. Every control in the table above is backed by a test.

| Check | Command | Result |
|---|---|---|
| Formatting | `cargo fmt --all -- --check` | clean |
| Compilation | `cargo check --all-targets` | clean |
| Test suite | `cargo test --all-targets` | **54 passed, 0 failed** |
| Lints | `cargo clippy --all-targets -- -D warnings` | clean |
| Release build | `cargo build --release --bin veronica` | `veronica 0.1.0` |
| TUI smoke test | PTY harness, 34×120, tab switching | alt screen entered and left, exit 0, no key leakage |
| Cross-compile | `cargo build --release --target x86_64-apple-darwin` | Mach-O 64-bit executable x86_64 |
| CI matrix | Linux x86_64/ARM64, macOS ARM64/Intel, Windows x86_64 | all published with `SHA256SUMS` |

The test suite grew from 17 to 54 tests during the P0 hardening pass and the provider work;
each new test covers a specific control, including:

- sensitive paths refused even on an explicit read request
- symlinks that escape the workspace never entering the model context
- shell metacharacter and command allow-list rejection
- protected paths denied before a proposal is shown
- endpoint trust refusing an unacknowledged host and refusing plain HTTP
- credential redaction in debug output
- the tab bar rendering every view
- the model catalogue parsed from both provider response shapes
- the saved configuration round-tripping, holding no credential, and staying owner-only
- every slash command parsing to the intended action
- the newest message staying visible after the history outgrows the panel

<hr>

### 10. Project Structure

```text
src/
├── main.rs       # CLI entry point, logging, --check, --list-models, alias names
├── app.rs        # Async event loop, approval handling, slash commands
├── config.rs     # Layered configuration, credential lookup, endpoint trust, saving
├── state.rs      # Shared typed state and contracts
├── agents.rs     # Four-agent orchestration and the safety boundary
├── llm.rs        # OpenAI-compatible provider client and model catalogue
├── events.rs     # Crossterm event stream
├── tui.rs        # Terminal lifecycle
└── ui.rs         # Ratatui rendering and input handling

completions/
├── veronica.bash     # Bash completion for veronica, veronica, 
├── veronica.fish     # Fish completion for veronica, veronica, 
└── _veronica         # Zsh completion for veronica, veronica, 

assets/
└── veronica-ai-logo.png

docs/
├── OPERATIONS.md          # Failure modes, runbook, reliability roadmap
└── COMPETITIVE-ANALYSIS.md # Competitive position and gap analysis
```

<hr>

### 11. Resources

- [SECURITY.md](SECURITY.md) — threat model, enforced controls, findings F1–F13, hardening roadmap
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — 26 failure modes with detection and built-in response, operational runbook
- [docs/COMPETITIVE-ANALYSIS.md](docs/COMPETITIVE-ANALYSIS.md) — competitor matrix, the moat, and an honest gap analysis
- [Releases](https://github.com/Avecosystem/VERONICA-CODE/releases) — pre-built binaries and checksums
- [Issues](https://github.com/Avecosystem/VERONICA-CODE/issues) — bug reports and feature requests
- [OpenRouter](https://openrouter.ai) — default model provider

<hr>

### 12. License

This code repository is licensed under the MIT License. See [LICENSE](LICENSE) for details.

Veronica Code talks to third-party model providers; their own terms apply to the models and
to the data you send them.

<hr>

### 13. Citation

```bibtex
@misc{veronica-code,
  author = {AV Ecosystem},
  title = {Veronica Code: A Terminal-Native AI Coding Agent with a Deterministic Safety Boundary},
  year = {2026},
  publisher = {GitHub},
  howpublished = {\url{https://github.com/Avecosystem/VERONICA-CODE}}
}
```

<hr>

### 14. Contact

Veronica Code is built and maintained by **AV Ecosystem** (`Avecosystem`).

- Repository: [Avecosystem/VERONICA-CODE](https://github.com/Avecosystem/VERONICA-CODE)
- Issues and discussions: [github.com/Avecosystem/VERONICA-CODE/issues](https://github.com/Avecosystem/VERONICA-CODE/issues)

If you find a way to make the safety boundary bypassable, that is not a bug report — it is
the most valuable contribution you can make. Please open an issue with a reproduction.

<p align="center">
  <sub>Built by AV Ecosystem · Veronica Code · MIT License</sub>
</p>
