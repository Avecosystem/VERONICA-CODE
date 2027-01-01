<p align="center">
  <img src="assets/veronica-ai-logo.png" alt="Veronica Code" width="180" />
</p>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>Terminal AI coding agent — Planner → Coder → Reviewer → Executor</b>
</p>

<p align="center">
  <a href="https://github.com/Avecosystem/VERONICA-CODE/releases"><img src="https://img.shields.io/github/v/release/Avecosystem/VERONICA-CODE?label=release&color=4c8bf5" alt="Release" /></a>
  <a href="https://github.com/Avecosystem/VERONICA-CODE/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Avecosystem/VERONICA-CODE/ci.yml?label=build" alt="Build" /></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-3c873a" alt="Node 18 or newer" />
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-6e7681" alt="macOS, Linux, Windows" />
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT" />
  <a href="https://github.com/Avecosystem/VERONICA-CODE/releases/latest"><img src="https://img.shields.io/badge/download-desktop%20app-orange?logo=electron" alt="Download Desktop App" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.ja.md">日本語</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <img src="assets/veronica-demo.png" alt="The Veronica Code welcome screen: a rainbow wordmark, the SESSION, PIPELINE and COMMANDS cards, and the prompt" width="880" />
</p>

Veronica Code runs a strict four-agent pipeline in your terminal. The Planner
turns your request into a Markdown plan file (`.veronica/plans/`) inside your
project, the Coder reads that file and implements every task in it, the
Reviewer checks the result against the file, and the Executor runs the plan's
verification command and repairs failures. Every write, command and MCP call
waits for your `y`. Bring any API — OpenAI, Anthropic, Gemini or a private
endpoint — the key stays on this machine.

## Install

<!-- veronica:install -->
Requires **Node.js 18 or newer** and `git`. The npm package is **not published** yet, so install from the repository — one installer, same commands on every platform.

### macOS — Apple Silicon

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # optional: search "veronica" in Spotlight
```

### macOS — Intel

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
```

### CLI / terminal — any Unix

```bash
curl -L -o veronica-code.zip https://github.com/Avecosystem/VERONICA-CODE/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
```

### Windows

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
sh install.sh
veronica
```

In Git Bash, MSYS or WSL run `./install.sh` instead. `sh install.sh` builds the app and links the single `veronica` command onto your `PATH`.

### Linux

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
```

`./install.sh` checks the install first with `./install.sh --check`; `veronica --version` prints what was installed.
<!-- /veronica:install -->

## Desktop App (Windows / macOS / Linux)

Download the ready-to-run desktop app from the **latest release** — no build step required. The app wraps the same CLI terminal with an xterm.js frontend, native menus, window controls and secure IPC.

| Platform | Download | Notes |
| --- | --- | --- |
| **macOS (Apple Silicon)** | `Veronica Code-<version>-arm64.dmg` | Drag to Applications; auto-updates via GitHub Releases |
| **macOS (Intel)** | `Veronica Code-<version>-x64.dmg` | Drag to Applications |
| **Windows (x64)** | `Veronica Code Setup <version>.exe` (NSIS) | Creates Start Menu + Desktop shortcuts; portable `.exe` also available |
| **Windows (ARM64)** | `Veronica Code Setup <version>-arm64.exe` | Native ARM64 build |
| **Linux (x64)** | `Veronica Code-<version>.AppImage` | `chmod +x` and run; also `.deb` for apt-based distros |
| **Linux (ARM64)** | `Veronica Code-<version>-arm64.AppImage` | Raspberry Pi, ARM laptops |

**First run** (same as CLI):
1. Open the app — a terminal window appears
2. Type `/api` and paste your API key (masked input, stored locally at `0600`)
3. Pick a model with `/model`
4. Start coding — `shift+tab` cycles Build → Asking → Talking

The desktop app shares the same config folder as the CLI (`~/.config/veronica-code` / `%APPDATA%\veronica-code`), so keys and settings sync automatically.

## First run

```bash
cd your-project
veronica
```

1. Type `/api` and paste your API key — it is masked while you type, stored
   locally and never printed. Any OpenAI-, Anthropic- or Gemini-style API
   works; `/api <url>` points at a private endpoint.
2. Your models are fetched automatically from that API. Pick one with `/model`.
3. Type a task — `build a landing page for a coffee shop` — and answer the
   Planner's one question. Basic questions are answered by the Planner directly.
4. `shift+tab` switches the mode: **Build** (full pipeline) → **Asking**
   (answer only) → **Talking** (Planner chat, no writes).

The line above the prompt always shows the real mode, API, model and folder:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

## Slash commands

<!-- veronica:commands -->
| Command | What it does |
| --- | --- |
| **Session** | |
| `/help` | List every skill with a short description |
| `/docs [--check]` | Update the README from the code — install commands and slash list |
| `/skills` | Open the command palette |
| `/status` | Show provider, model, endpoint and workspace |
| `/doctor` | Diagnose the configuration and the connection |
| `/context` | Show the estimated context used by this session |
| `/history` | Show the recent prompts of this session |
| `/clear` | Clear the transcript |
| `/session [new \| next \| prev \| <n> \| rename <title> \| close [n]]` | Switch, create, rename or close session tabs — each tab keeps its own conversation |
| `/quit` | Leave Veronica Code |
| `/version` | Show the version and the runtime |
| `/update` | Check for a newer release and show how to install it |
| `/skill new <name> \| install <path\|url> \| list \| remove <name>` | Create, install or remove your own skills |
| **API and model** | |
| `/providers` | List every supported provider preset |
| `/provider <id\|url> [style] [auth]` | Switch provider, endpoint or wire format |
| `/endpoint [url]` | Show or set the API endpoint |
| `/models` | Search the model catalogue of the API and pick one |
| `/use <number\|id>` | Switch to a model from the catalogue |
| `/model [id]` | Change the model — pick one from the catalogue or type an id |
| `/key` | Set the API key (stored locally, never printed) |
| `/setup` | Open the setup wizard — provider, key, endpoint, model, test |
| `/api [provider\|url]` | Add or replace the API key — any API works, a model is picked for you |
| `/save` | Save provider, endpoint and model locally |
| `/allowhost <host>` | Acknowledge a host so the key may be sent to it |
| **Workspace and files** | |
| `/workspace [path]` | Show or switch the folder the agents work in |
| `/files [dir]` | List the files of the workspace |
| `/read <path>` | Show a file from the workspace |
| `/diff` | Show the uncommitted changes (read-only git) |
| `/git <args>` | Run a read-only git command |
| `/run [command]` | Run the project locally — a website gets a real address |
| `/stop` | Stop the local preview |
| `/test` | Run the project test command after approval |
| `/translate-readme [language]` | Translate the README of this workspace |
| **Agents** | |
| `/plan <task>` | Run the Planner agent only — no writes |
| `/ask <question>` | Ask the model a question — no tools, no changes |
| `/review [task]` | Run the Reviewer agent over the current workspace |
| `/explain <path>` | Explain a file in the workspace |
| `/languages` | List every language the agents can write |
| `/lang <id\|auto>` | Choose the language the agents use for the next tasks |
| `/mcp [list \| add <name> <command> [args…] \| remove <name> \| tools <name>]` | Manage MCP servers — the agent can use a browser this way |
| `/web <what the site is>` | Build a complete responsive website (HTML, CSS, JS) |
| `/site <what the site is>` | Alias of /web — build a complete website |
| `/app <what the app does>` | Build a complete working web application |
| `/uiux <what to improve>` | Audit and improve the UI/UX of the current project |
| `/integrate <api and what it should do>` | Connect an external API safely (key stays on the server) |
| `/fix <what is broken>` | Reproduce and fix a bug in the current project |
| `/init` | Analyse the project and create an AGENTS.md for the agents |
| `/browser-automation <what to automate>` | Automate browser tasks with browser-use (stealth, CDP, persistent REPL) |
| `/persistent-memory <what to remember or recall>` | Set up cross-session memory with AgentMemory (MCP, hooks, REST, graph index) |
| `/scientific-research <research question or task>` | Conduct research with 177 Scientific Agent Skills (bio, chem, medical, physics, ML, etc.) |
| `/diagram-design <what diagram to create>` | Create editorial diagrams (54 types, HTML+SVG, brand-matched, no Mermaid slop) |
| `/cybersecurity-analysis <security task or investigation>` | Security investigation with 818 skills (MITRE ATT&CK, NIST CSF, ATLAS, D3FEND, AI RMF, F3) |
| `/harness-engineering <what to improve or build>` | Apply harness engineering patterns (context, planning, memory, evals, observability) |
| `/context-database <what to store, search, or recall>` | Set up OpenViking context DB (viking:// filesystem, L0/L1/L2 tiers, session recall) |

Type `/` alone to see the palette inside the terminal. `shift+tab` switches the mode — Build, Asking or Talking.
<!-- /veronica:commands -->

## CLI

| Option | What it does |
| --- | --- |
| `veronica` | Start the terminal UI in the current folder |
| `--workspace <dir>` | Folder the agents may touch |
| `--provider <id>` / `--base-url <url>` / `--model <id>` | API, endpoint and model |
| `--list-providers` / `--list-models` | Print the presets / the model catalogue |
| `--check` | Validate the configuration and the connection |
| `--sync-docs` | Update this README from the code (run in the repository) |
| `--version` / `--help` | Version / full help |

Environment overrides: `VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`,
`VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`.

## Safety

- **Approval gate** — every file write, command and MCP call waits for `y`.
- **Workspace boundary** — paths stay inside the launch folder; `.env`, `*.pem`,
  `*.key` and `.ssh/` are refused.
- **Safe commands** — no shell, an allow-list only, and a filtered environment
  without your key.
- **Local key** — owner-only permissions (0600), never printed or logged.

Full model: [SECURITY.md](SECURITY.md).

## Development

```bash
npm install
npm run build          # compile CLI to dist/
npm test               # unit tests
npm run verify         # build + docs, safety and plan-file gate
npm run docs:sync      # regenerate this README from the code
npm run docs:check     # fail when this README is out of date
npm run pty:regression # terminal regression (macOS/Linux)
```

### Desktop App Development

```bash
npm run electron:dev    # dev mode with hot reload (CLI + Electron)
npm run electron:pack   # build unpacked app (dist-electron/)
npm run electron:dist   # build installers for all platforms (requires CI secrets for signing)
```

The Electron source lives in `electron/`:
- `main.ts` — main process, spawns CLI, manages windows
- `preload.ts` — secure IPC bridge (contextIsolation)
- `renderer/` — xterm.js terminal frontend

Notes: [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) ·
[docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)

## License

MIT — by Av Ecosystem · BABE AI.