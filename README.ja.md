<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <b>日本語</b> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

> This is the English README. It is the source of truth.
>
> Also available in: <a href="README.en.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>Terminal AI coding agent — Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.en.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.da.md">Dansk</a> · <a href="README.pl.md">Polski</a> · <a href="README.ru.md">Русский</a> · <a href="README.bs.md">Bosanski</a> · <a href="README.ar.md">العربية</a> · <a href="README.no.md">Norsk</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.uk.md">Українська</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

Requires **Node.js 18 or newer** and `git`. The npm package is **not published** yet, so install from the repository — one installer, same commands on every platform.

### macOS — Apple Silicon

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # optional: search "veronica" in Spotlight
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

## First run

```bash
cd your-project
veronica
```

1. Type `/api` and paste your API key — it is masked while you type, stored locally and never printed. Any OpenAI-, Anthropic- or Gemini-style API works; `/api <url>` points at a private endpoint.

2. Your models are fetched automatically from that API. Pick one with `/model`.

3. Type a task — `build a landing page for a coffee shop` — and answer the Planner's one question. Basic questions are answered by the Planner directly.

4. `shift+tab` switches the mode: **Build** (full pipeline) → **Asking** (answer only) → **Talking** (Planner chat, no writes).

The line above the prompt always shows the real mode, API, model and folder:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

## Slash commands

| Command | What it does |
| --- | --- |
| **Session** | |
| `/help` | Command description |
| `/docs` | Command description |
| `/skills` | Command description |
| `/status` | Command description |
| `/workspace` | Command description |
| `/doctor` | Command description |
| `/context` | Command description |
| `/history` | Command description |
| `/session` | Session tabs — each tab keeps its own conversation |
| `/clear` | Command description |
| `/quit` | Command description |
| `/version` | Command description |
| `/update` | Command description |
| `/skill` | Command description |
| `/save` | Command description |
| **API and model** | |
| `/providers` | Command description |
| `/provider` | Command description |
| `/endpoint` | Command description |
| `/models` | Command description |
| `/use` | Command description |
| `/model` | Command description |
| `/key` | Command description |
| `/setup` | Command description |
| `/api` | Command description |
| `/allowhost` | Command description |
| **Workspace and files** | |
| `/files` | Command description |
| `/read` | Command description |
| `/diff` | Command description |
| `/git` | Command description |
| `/run` | Command description |
| `/stop` | Command description |
| `/test` | Command description |
| `/translate-readme` | Command description |
| **Agents** | |
| `/plan` | Command description |
| `/ask` | Command description |
| `/review` | Command description |
| `/explain` | Command description |
| `/languages` | Command description |
| `/lang` | Command description |
| `/mcp` | Command description |
| `/web` | Command description |
| `/site` | Command description |
| `/app` | Command description |
| `/uiux` | Command description |
| `/integrate` | Command description |
| `/fix` | Command description |
| `/init` | Command description |
| `/browser-automation <task>` | Command description |
| `/persistent-memory <task>` | Command description |
| `/scientific-research <task>` | Command description |
| `/diagram-design <task>` | Command description |
| `/cybersecurity-analysis <task>` | Command description |
| `/harness-engineering <task>` | Command description |
| `/context-database <task>` | Command description |

Type `/` alone to see the palette inside the terminal. `shift+tab` switches the mode — Build, Asking or Talking.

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


Environment overrides: `VERONICA_API_KEY`, `VERONICA_BASE_URL`, `VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`, `VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`

## Safety

- **Approval gate** — every file write, command and MCP call waits for `y`.
- **Workspace boundary** — paths stay inside the launch folder; `.env`, `*.pem`, `*.key` and `.ssh/` are refused.
- **Safe commands** — no shell, an allow-list only, and a filtered environment without your key.
- **Local key** — owner-only permissions (0600), never printed or logged.

Full model: [SECURITY.md](SECURITY.md).

## Development

```bash
npm install
npm run build          # compile to dist/
npm test               # unit tests
npm run verify         # build + docs, safety and plan-file gate
npm run docs:sync      # regenerate this README from the code
npm run docs:check     # fail when this README is out of date
npm run pty:regression # terminal regression (macOS/Linux)
```

Notes: [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md) · [docs/OPERATIONS.md](docs/OPERATIONS.md) · [AGENTS.md](AGENTS.md)

## License

MIT — by Av Ecosystem · BABE AI.