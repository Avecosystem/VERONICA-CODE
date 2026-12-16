<p align="center">
  <img src="assets/veronica-ai-logo.png" alt="Veronica Code" width="200" />
</p>

<h1 align="center">Veronica Code</h1>

<p align="center">
  <b>Terminal AI coding agent · Planner → Coder → Reviewer → Executor</b><br />
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
</p>

<hr>

Veronica Code is a terminal coding agent with a strict linear pipeline and a
human approval gate in front of every change.

- **Planner → Coder → Reviewer → Executor.** A question is answered by the
  Planner and stops there. A build request asks one quick question, then the
  Planner writes a Markdown plan file to `.veronica/plans/`.
- **The plan file drives the work.** The Coder must read the plan file before
  its first write and executes every task in it; the Reviewer checks the result
  against the file; the Executor runs its verification command and repairs
  failures. The app updates the file's checkboxes and progress as stages finish.
- **Nothing changes without your `y`.** Every code write, command and MCP call
  opens an approval dialog first. The plan file is an app-generated artifact
  and is written without a dialog.
- **One workspace, any API.** Agents can only touch the launch folder. Any
  OpenAI-compatible, Anthropic or Gemini API works; the key stays local.

## Install

Requires **Node.js 18 or newer** (20+ recommended) and `git`. Check with
`node --version`. The npm package is not published yet, so install from source;
the commands below build the app and link the single `veronica` command onto
your `PATH`.

### macOS — Apple Silicon (arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

### macOS — Intel (x86_64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

The source install is the same on Apple Silicon and Intel — nothing prebuilt is
downloaded.

### Windows (PowerShell)

```powershell
git clone https://github.com/Avecosystem/VERONICA-CODE.git "$HOME\veronica-code"
Set-Location "$HOME\veronica-code"
npm install
npm run setup
```

In Git Bash, MSYS or WSL you can run `./install.sh` instead.

### Linux (x64 or arm64)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git ~/veronica-code
cd ~/veronica-code
./install.sh
```

`./install.sh` runs `npm install`, builds the project and runs `npm link`.
`npm run setup` does the build and link steps — run `npm install` first. Check
the install with `veronica --version` and `veronica --help`.

## First run

```bash
cd ~/my-project
veronica
```

1. Add a key with `/api` (any provider or endpoint) or run `/setup`.
2. Type a task, for example `build a landing page for a coffee shop`.
3. Answer the Planner's one question. The plan is saved to
   `.veronica/plans/`; the Coder proposes files one by one — press `y` or `n`.
4. The Reviewer checks the plan and the Executor runs the verification command.

The bottom line above the prompt always shows the real mode, API, model and
folder, for example:

```text
Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash
```

Environment overrides: `VERONICA_API_KEY`, `VERONICA_BASE_URL`,
`VERONICA_MODEL`, `VERONICA_PROVIDER`, `VERONICA_API_STYLE`,
`VERONICA_AUTH_STYLE`, `VERONICA_ALLOW_HOST`.

## Plan files

Every build request creates a plain Markdown plan inside the workspace:

```text
.veronica/plans/<UTC-timestamp>-<slug>.md
```

The file holds the goal, a task checklist (file, action, detail), the
verification command, a stage progress list and optional notes. The Coder must
`read_file` it before its first write, and the Reviewer and Executor receive its
path too. It is written for people and agents to read freely — there is no
rigid template and the app never parses it back.

## Keys and modes

| Key | Action |
| --- | --- |
| `Enter` | Send the prompt |
| `Shift+Tab` | Switch mode: **Build** (full pipeline) → **Asking** (answer only) → **Talking** (Planner chat, no writes) |
| `Ctrl+P` or `/` | Open the command palette |
| `y` / `n` | Approve or deny a pending file write, command or MCP call |
| `Esc` | Close the palette/picker or deny an approval |
| `Ctrl+G` | Focus the sidebar |
| `Ctrl+C` | Cancel the running pipeline; press again when idle to quit |
| `↑` / `↓`, mouse wheel, `PageUp` / `PageDown` | Scroll the transcript |

## Slash commands

Type `/` or press `Ctrl+P` to browse them with descriptions.

| Group | Command | What it does |
| --- | --- | --- |
| **Session** | `/help` | List every command |
| | `/skills` | Open the command palette |
| | `/status` | Show provider, model, endpoint and folder |
| | `/doctor` | Diagnose configuration and connection |
| | `/context` | Estimate session context usage |
| | `/history` | Show recent prompts |
| | `/clear` | Clear the transcript |
| | `/quit` | Leave Veronica Code |
| | `/version` | Show version and runtime |
| | `/setup` | Open the setup wizard |
| **Provider** | `/providers` | List supported provider presets |
| | `/provider <id\|url> [style] [auth]` | Switch provider, endpoint or wire format |
| | `/endpoint [url]` | Show or set the API endpoint |
| | `/models` | Search the model catalogue and pick one |
| | `/use <number\|id>` | Switch to a catalogue model |
| | `/model [id]` | Change the model |
| | `/key` | Set the API key (stored locally, never printed) |
| | `/api [provider\|url]` | Set the key; a model is picked for you |
| | `/save` | Save provider, endpoint and model locally |
| | `/allowhost <host>` | Trust a host to receive the key |
| **Workspace** | `/workspace [path]` | Show or switch the working folder |
| | `/files [dir]` | List workspace files |
| | `/read <path>` | Show a file in the workspace |
| | `/diff` | Show uncommitted changes (read-only git) |
| | `/git <args>` | Run a read-only git command |
| | `/run [command]` | Run the project locally and print its address |
| | `/stop` | Stop the local preview |
| | `/test` | Run the project test command after approval |
| **Agents** | `/plan <task>` | Run the Planner only — no code writes |
| | `/ask <question>` | Ask the model a question — no tools |
| | `/review [task]` | Run the Reviewer over the workspace |
| | `/explain <path>` | Explain a file |
| | `/languages` | List languages the agents can write |
| | `/lang <id\|auto>` | Pin the language for the next work |
| | `/translate-readme [language]` | Translate the workspace README |
| | `/skill new\|install\|list\|remove` | Manage your own skills |
| | `/mcp [list\|add\|remove\|tools]` | Manage MCP servers |
| **Build skills** | `/web <what the site is>` | Build a responsive HTML/CSS/JS website |
| | `/site <what the site is>` | Alias of `/web` |
| | `/app <what the app does>` | Build a working web application |
| | `/uiux <what to improve>` | Audit and improve UI/UX |
| | `/integrate <api and goal>` | Connect an external API safely |
| | `/fix <what is broken>` | Reproduce and fix a bug |
| | `/init` | Analyse the project and write `AGENTS.md` |

## CLI options

| Option | What it does |
| --- | --- |
| `veronica [options]` | Start the TUI in the current folder |
| `--workspace <dir>` | Folder the agents may touch (default: current folder) |
| `--provider <id>` / `--base-url <url>` / `--model <id>` | Choose provider, endpoint and model |
| `--api-style openai\|anthropic\|gemini` / `--auth-style bearer\|x-api-key\|api-key\|query` | Set the wire format and credential style |
| `--allow-host <host>` / `--save` | Trust a host / persist the options above |
| `--configure` / `--check` | Save settings without UI / validate config and connection |
| `--list-providers` / `--list-models` | Print provider presets / the model catalogue |
| `--install-launcher` / `--remove-launcher` | Add or remove the macOS Spotlight launcher |
| `--version` / `--help` | Print the version / full help |

Run `veronica --help` for the complete option list.

## Safety

- **Approval gate:** file writes, shell commands and MCP calls wait for `y`.
  Declining a file or command once means it is not asked again in that run.
- **Workspace boundary:** paths are resolved inside the launch folder; `..`,
  escaping symlinks and sensitive files (`.env`, `*.pem`, `*.key`, `.ssh/…`)
  are refused.
- **Safe commands:** commands run without a shell against an allow-list;
  child processes get a filtered environment without your API key.
- **Linear pipeline:** stages never move backwards. Only the Coder — and the
  Executor during a repair pass — may write code, always through the prompt.
- **Local key:** stored with owner-only permissions and never printed/logged.

See [SECURITY.md](SECURITY.md) for the full model.

## Development

```bash
npm install
npm run build          # compile TypeScript to dist/
npm test               # build + unit tests
npm run typecheck      # tsc --noEmit
npm run verify         # build + Python docs/safety/plan-file gate
npm run selftest       # live check against the configured provider
npm run skills:sync    # regenerate skills/ from src/ui/skillPacks.ts
npm run skills:check   # fail when skills/ is out of date
npm run pty:regression # terminal regression (macOS/Linux)
```

`scripts/verify.py` checks README command coverage, translation presence,
safety invariants and the plan-file flow against the built app. More notes live
in [docs/HYBRID-NOTES.md](docs/HYBRID-NOTES.md).

## License

MIT — by Av Ecosystem · BABE AI.
