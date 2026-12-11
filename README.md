<p align="center">
  <img src="assets/veronica-ai-logo.png" alt="Veronica Code" width="220" />
</p>

<p align="center">
  <h1>Veronica Code</h1>
  <b>Terminal AI coding agent · Planner → Coder → Reviewer → Executor</b>
</p>

<p align="center">
  <a href="#1-what-is-veronica-code">Overview</a> •
  <a href="#2-the-four-agent-pipeline">Pipeline</a> •
  <a href="#3-the-human-approval-gate">Safety</a> •
  <a href="#4-installation">Install</a> •
  <a href="#5-first-run">Setup</a> •
  <a href="#6-using-veronica-code">Usage</a> •
  <a href="#7-providers-and-models">Providers</a> •
  <a href="#8-command-line-options">Options</a> •
  <a href="#9-configuration">Configuration</a> •
  <a href="#10-development">Development</a>
</p>

<hr>

## 1. What is Veronica Code?

Veronica Code is a **terminal-only** AI coding assistant. It runs in your shell, on
macOS, Linux and Windows, and it does exactly one thing: take a coding task and
move it through a fixed four-agent pipeline with a human approval gate in front
of every change.

- **No website. No web app. No desktop app. No extra runtime.** One Node.js
  process, one binary-like entry point, one terminal.
- **Any API.** OpenRouter, OpenAI, Anthropic, Google Gemini — or any endpoint
  that speaks the OpenAI chat-completions format (Ollama, LM Studio, vLLM,
  Together, Groq, your own gateway).
- **Any model.** The provider's own model catalogue is fetched at runtime, so
  you are never locked into one model.
- **Nothing happens without you.** The agents may read, plan and review freely.
  Writing a file or running a command requires an explicit `y` in the terminal.

> **The previous release.** `v0.1.0` was a Rust implementation of the same idea.
> It stays available on the [`rust-v0.1.0`](https://github.com/Avecosystem/VERONICA-CODE/tree/rust-v0.1.0)
> branch and on the [v0.1.0 release page](https://github.com/Avecosystem/VERONICA-CODE/releases/tag/v0.1.0).
> The current `main` branch is the Node.js + TypeScript rewrite.

## 2. The four-agent pipeline

```
        ┌──────────┐   ┌─────────┐   ┌──────────┐   ┌──────────┐
task →  │ Planner  │ → │  Coder  │ → │ Reviewer │ → │ Executor │
        └──────────┘   └─────────┘   └──────────┘   └──────────┘
            plan       file edits      critique     safe commands
```

The pipeline is a **strict linear state machine**. There is no backward
transition: the Reviewer cannot send work back to the Coder, and the Executor
cannot re-plan. If a stage fails, the run stops and says why.

| Agent | May do | May **not** do |
| --- | --- | --- |
| **Planner** | list directories, read files, produce an ordered plan | write files, run commands |
| **Coder** | read files, propose file writes (each needs approval) | run commands |
| **Reviewer** | read files, report bugs and edge cases | write files, run commands |
| **Executor** | read files, propose verification commands (each needs approval) | write files |

Inside a stage the agent may use tools for a bounded number of turns, so a
confused model cannot loop forever.

## 3. The human approval gate

The approval gate is the product. Everything else is convenience.

```
╭─ APPROVAL REQUIRED · FILE CHANGE ───────────────────────────────╮
│ Create src/example.ts                                          │
│ The Coder agent proposes this change.                           │
│ path: src/example.ts                                            │
│ │ export function example() {                                   │
│ │   return 42;                                                  │
│ [y] approve   [n] deny                                          │
╰──────────────────────────────────────────────────────────────────╯
```

- **File writes** are proposed, previewed and only then written — atomically
  (temp file + rename), so an interrupted run cannot leave half a file.
- **Commands** are checked against an allow-list *before* you are asked, and
  are executed **without a shell**.
- Denying a proposal does not break the pipeline: the agent is told it was
  denied and continues.

### Defence in depth

| Layer | What it stops |
| --- | --- |
| Workspace containment | `../` traversal, absolute paths outside the root, symlinks that escape |
| Sensitive-file refusal | `.env`, `*.pem`, `*.key`, `.ssh/`, `.aws/`, service-account files — never read, written or shown to the model |
| Command allow-list | `rm`, `curl`, `sudo`, `npm install`, `git push`, shell metacharacters, `..` in arguments |
| Shell-free execution | commands are spawned directly, so chaining and redirection do not exist |
| Environment filtering | child processes receive a small allow-list; API keys are never inherited |
| Endpoint trust | the credential only goes to a built-in provider, a loopback address, or a host you acknowledged |
| Redirect refusal | the HTTP client never follows a redirect, so a trusted host cannot bounce the key elsewhere |
| Retry with backoff | rate limits and transient network errors do not crash the CLI |

See [SECURITY.md](SECURITY.md) for the full model.

## 4. Installation

### From npm (any platform)

```bash
npm install -g veronica-code
```

This installs three commands — `vero`, `veronica` and `veronika` — they are the
same program.

### From source

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
npm install
npm run setup       # builds and links `vero` globally
```

`npm run setup` runs `npm run build` and `npm link`. After that `vero` works
anywhere on your `PATH`.

### Requirements

- **Node.js 18 or newer** (20+ recommended). Check with `node --version`.
- Nothing else. No Python, no Docker, no virtualenv.

### Platform notes

| Platform | Notes |
| --- | --- |
| **macOS** | `chmod +x` the launcher if you copied it manually. Unsigned downloads may need `xattr -d com.apple.quarantine /usr/local/bin/vero`. |
| **Linux** | The launcher is a `#!/usr/bin/env node` script; keep the executable bit. |
| **Windows** | `npm install -g` works in CMD, PowerShell and Git Bash. The launcher is `vero.cmd`; `veronica` and `veronika` are created as shims. |

## 5. First run

Start the tool and the setup wizard appears:

```
╭─ Veronica Code · first-run setup ────────────────────────────────╮
│ Step 1 of 4                                                    │
│ ❯ OpenRouter                 One key, hundreds of models. …      │
│   OpenAI                     Direct OpenAI Chat Completions API.  │
│   Anthropic                  Claude models through the Messages… │
│   Google Gemini              Google Gemini through the Generat…  │
│   Custom / OpenAI-compatible Any endpoint that speaks the Open…  │
│ Use ↑/↓ and Enter.                                              │
╰──────────────────────────────────────────────────────────────────╯
```

You pick the provider, paste the key, confirm the endpoint and the model. The
answer is stored in the platform-native config directory with **owner-only
permissions (0600)**. The key is never printed, never logged and never sent to
a host you did not acknowledge.

## 6. Using Veronica Code

The TUI is a single screen with four bands and a floating prompt:

```
Veronica Code v0.1.0 │ Build                                    ● idle
/private/your/project                                            darwin
○ planner › ○ coder › ○ reviewer › ○ executor
Veronica Code is ready.                          ╭──────────────────────────╮
Planner → Coder → Reviewer → Executor. Every …   │ SESSION                  │
Build  full pipeline — plan, code, review, …     │ Build                    │
Ask    answer only — nothing is written or run    │ PIPELINE … CONTEXT … PROVIDER │
Plan   a plan only — nothing is written or run    ╰──────────────────────────╯
╭────────────────────────────────────────────────────────────╮
│ ▌ Describe a task, or type / for the command palette        │
│ Build · openrouter · openai/gpt-4o-mini · openai            │
╰────────────────────────────────────────────────────────────╯
Enter sends · ↑↓ history · shift+tab mode · ctrl+p commands   veronica-code v0.1.0
```

- **Top bar** — name, version, mode, live status and the workspace.
- **Pipeline strip** — `Planner › Coder › Reviewer › Executor`, the active stage
  spins and the finished ones turn green.
- **Transcript** — every line is tagged with its origin (`you`, `planner`,
  `tool`, `▲` for an approval, `✓` for a success).
- **Prompt card** — the input plus the mode, provider, model and wire format.
- **Footer** — the key hints for the current state.
- **Sidebar** (wide terminals only) — session, pipeline, context and provider.

The layout is measured before it is drawn, so the prompt card and the approval
dialog can never be pushed off the bottom of the terminal.

### Modes

| Mode | What happens |
| --- | --- |
| **Build** | the full pipeline: plan → code → review → run the tests |
| **Ask** | one answer, no tools, nothing written or run |
| **Plan** | the Planner only — a plan, no writes and no commands |

`Shift+Tab` switches the mode; the prompt card always shows the active one.

### Keys

| Key | Action |
| --- | --- |
| `Enter` | send the prompt / confirm a field |
| `/` or `Ctrl+P` | open the command palette |
| `Tab` | complete the selected command |
| `↑` / `↓` | walk through the prompt history (and through the palette) |
| `←` / `→` | move the caret inside the prompt |
| `Ctrl+U` | clear the prompt |
| `Ctrl+A` / `Ctrl+E` | jump to the start / end of the prompt |
| `PageUp` / `PageDown` | scroll the transcript |
| `Shift+Tab` | switch the mode (Build → Ask → Plan) |
| `Ctrl+C` | cancel the running pipeline (press again when idle to quit) |
| `y` / `n` | approve or deny a pending file write or command |

### Slash commands (skills)

Type `/` to open the palette, or `Ctrl+P`. Every command is listed with a
one-line description.

| Group | Commands |
| --- | --- |
| **Session** | `/help` `/skills` `/status` `/doctor` `/context` `/history` `/clear` `/quit` `/version` |
| **Provider** | `/providers` `/provider` `/endpoint` `/models` `/use` `/model` `/key` `/save` `/allowhost` |
| **Workspace** | `/files` `/read` `/diff` `/git` `/run` `/test` |
| **Agents** | `/plan` `/ask` `/review` `/explain` |

| Command | What it does |
| --- | --- |
| `/status` | provider, model, endpoint, wire format, workspace and config path |
| `/doctor` | check the configuration, the host trust and the connection |
| `/providers` | list every built-in provider preset |
| `/provider <id\|url> [style] [auth]` | switch provider, endpoint, wire format and credential style |
| `/endpoint [url]` | show or set the API endpoint |
| `/models` | fetch the model catalogue from the provider |
| `/use <n\|id>` | switch to a model by number (from `/models`) or by id |
| `/model <id>` | set the model directly |
| `/key` | set the API key (masked, stored locally, never printed) |
| `/save` | save provider, endpoint and model locally |
| `/allowhost <host>` | acknowledge a host so the key may be sent to it |
| `/files [dir]` | list the files of the workspace |
| `/read <path>` | show a file from the workspace |
| `/diff` | show the uncommitted changes (read-only git) |
| `/git <args>` | run a read-only git command |
| `/run <command>` | run an allow-listed command **after** the approval prompt |
| `/test` | run the project's test command after the approval prompt |
| `/plan <task>` | run the Planner agent only — no writes |
| `/ask <question>` | ask the model a question — no tools, no changes |
| `/review [task]` | run the Reviewer agent over the current workspace |
| `/explain <path>` | explain a file in the workspace |

The skills that touch the filesystem or run a command go through the same
policy and the same approval gate as the agents.

## 7. Providers and models

Veronica Code does not care who you talk to. It knows **three wire formats** and
**four ways to attach a credential**, and it ships with presets for the
providers people actually use.

| Wire format | Request | Response |
| --- | --- | --- |
| `openai` | `POST /chat/completions` | `choices[0].message.content` |
| `anthropic` | `POST /messages` | `content[].text` |
| `gemini` | `POST /models/{model}:generateContent` | `candidates[0].content.parts[].text` |

| Credential style | How the key is sent |
| --- | --- |
| `bearer` | `Authorization: Bearer …` |
| `x-api-key` | `x-api-key: …` (or `x-goog-api-key` for Gemini) |
| `api-key` | `api-key: …` |
| `query` | `?key=…` |

| Preset | Endpoint | Format | Credential |
| --- | --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | openai | bearer |
| OpenAI | `https://api.openai.com/v1` | openai | bearer |
| Anthropic | `https://api.anthropic.com/v1` | anthropic | x-api-key |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | gemini | x-goog-api-key |
| DeepSeek | `https://api.deepseek.com/v1` | openai | bearer |
| Groq | `https://api.groq.com/openai/v1` | openai | bearer |
| Together | `https://api.together.xyz/v1` | openai | bearer |
| Mistral | `https://api.mistral.ai/v1` | openai | bearer |
| Fireworks | `https://api.fireworks.ai/inference/v1` | openai | bearer |
| Cerebras | `https://api.cerebras.ai/v1` | openai | bearer |
| xAI | `https://api.x.ai/v1` | openai | bearer |
| Cohere | `https://api.cohere.ai/compatibility/v1` | openai | bearer |
| NVIDIA | `https://integrate.api.nvidia.com/v1` | openai | bearer |
| SiliconFlow | `https://api.siliconflow.cn/v1` | openai | bearer |
| Hugging Face | `https://router.huggingface.co/v1` | openai | bearer |
| GitHub Models | `https://models.github.ai/inference` | openai | bearer |
| Perplexity | `https://api.perplexity.ai` | openai | bearer |
| Ollama | `http://127.0.0.1:11434/v1` | openai | bearer (optional) |
| LM Studio | `http://127.0.0.1:1234/v1` | openai | bearer (optional) |
| Custom | *your endpoint* | any of the three | any of the four |

Anything that is not on the list still works — pick **Custom** and choose the
format and the credential style:

```bash
vero --provider custom \
     --base-url https://my-gateway.internal/v1 \
     --api-style anthropic --auth-style bearer \
     --model my-model --configure
```

or inside the TUI:

```
/provider https://my-gateway.internal/v1 anthropic bearer
```

The format and the credential style are detected from the URL when they are not
given, and a pasted URL that still contains the operation path
(`…/v1/chat/completions`) is normalised. If the first endpoint shape answers
with a 404, the client retries with `/v1` appended, so both `https://host` and
`https://host/v1` work. A provider without a model catalogue is a warning, not
an error — set the model id with `/model <id>`.

Gemini's key is sent as a header, never as a query parameter, so it does not
leak into access logs or `Referer` headers.

Switching provider or model is instant and does not require a restart:

```
/models
  1. anthropic/claude-sonnet-4.5  (200000 ctx)
  2. openai/gpt-4o-mini           (128000 ctx)
  3. qwen/qwen-2.5-coder-32b
/use 3
```

A **custom** endpoint has to be acknowledged once, because a credential should
never be sent to a host you did not choose:

```bash
vero --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
# or inside the TUI
/allowhost my-gateway.internal
```

Loopback addresses (`127.0.0.1`, `localhost`) are trusted automatically, which
makes local models work with no extra ceremony.

## 8. Command-line options

```
vero [options]                 start the terminal UI
vero --configure               save the configuration without starting the UI
vero --list-models             list the models the provider offers
vero --list-providers          list every built-in provider preset
vero --check                   verify the configuration and the connection

  -v, --version                 print the version
  -h, --help                    print the help
      --provider <id>            provider preset or "custom"
      --base-url <url>           provider endpoint
      --model <id>              model to use
      --api-style <style>        wire format: openai | anthropic | gemini
      --auth-style <style>       credential: bearer | x-api-key | api-key | query
      --workspace <dir>          directory the agents may touch (default: current)
      --allow-host <host>       acknowledge a host for credential delivery (repeatable)
      --configure               persist provider, endpoint, model and key
      --save                    persist the values above to the local config
      --list-models             fetch and print the model catalogue
      --list-providers          print the provider presets
      --check                   validate configuration and connectivity
      --verbose                 write a debug log to the local config directory
```

There is deliberately **no `--api-key` flag**: a key on the command line ends up
in the shell history and in the process list. Use the wizard, `/key`, or the
environment variable:

```bash
VERONICA_API_KEY='…' vero --provider openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --model openai/gpt-4o-mini --configure
```

`--configure` writes the key to the platform config file with mode `0600` and
never prints it.

## 9. Configuration

| Platform | Location |
| --- | --- |
| macOS | `~/Library/Application Support/veronica-code/config.json` |
| Linux | `$XDG_CONFIG_HOME/veronica-code/config.json` (or `~/.config/…`) |
| Windows | `%APPDATA%\veronica-code\config.json` |

The file holds the provider, the endpoint, the model, the acknowledged hosts
and the API key. It is created with mode `0600`.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `VERONICA_API_KEY` | the API key (wins over the stored value) |
| `VERONICA_PROVIDER` | `openrouter`, `openai`, `anthropic`, `gemini`, `custom` |
| `VERONICA_BASE_URL` | the endpoint |
| `VERONICA_MODEL` | the model id |
| `VERONICA_ALLOW_HOST` | comma-separated list of acknowledged hosts |
| `VERONICA_LOG_LEVEL` | `debug`, `info`, `warn`, `error` |

Precedence: **command line → environment → config file → provider default.**

## 10. Development

```bash
npm install
npm run build       # tsc → dist/
npm test            # build + unit tests
npm run typecheck   # tsc --noEmit
```

### Project structure

```
src/
  index.ts              executable entry point (shebang)
  cli.ts                argument parsing, --check, --list-models, help
  config.ts             platform config paths, 0600 storage, precedence rules
  llm/
    types.ts            chat + error types
    providers.ts        OpenAI-compatible, Anthropic and Gemini adapters
    client.ts           timeout, retry with backoff, redirect refusal
  agents/
    types.ts            agent/action types, tolerant JSON parser
    prompts.ts          one system prompt per stage
    orchestrator.ts     the linear state machine and the tool loop
  safety/
    paths.ts            workspace containment, sensitive-file refusal
    commands.ts         command allow-list
    endpoint.ts         endpoint trust
    env.ts              child-process environment filtering
  tools/
    fsTools.ts          read, atomic write, preview
    exec.ts             shell-free process execution
  ui/
    App.tsx             the Ink application: transcript, palette, modes, approvals
    skills.ts           the slash-command registry (palette + /help + dispatcher)
    theme.ts            colour palette and the Build / Ask / Plan modes
    types.ts            transcript entry and agent row types
    components/         top bar, pipeline strip, prompt card, palette, footer,
                        sidebar, output pane, approval dialog, setup wizard
  version.ts            the package version, read without importing the CLI
scripts/
  clean.mjs             removes dist/
  run-tests.mjs         runs the compiled test files
  postbuild.mjs         shebang + executable bit for the bin entry
tests/                  node:test suites
```

### Testing

```bash
npm test
```

The suites cover the command policy, path containment and symlink escapes,
sensitive-file refusal, endpoint trust, environment filtering, the agent JSON
parser, the pipeline's forward-only transition, the provider adapters (all
three wire formats and all four credential styles) and the skill registry.

---

<p align="center">
  <b>By AV Ecosystem</b>
</p>

<hr>

## License

MIT — see [LICENSE](LICENSE).

## Citation

```bibtex
@software{veronica_code,
  title  = {Veronica Code: a terminal AI coding agent with a linear four-agent pipeline},
  author = {{AV Ecosystem}},
  year   = {2026},
  url    = {https://github.com/Avecosystem/VERONICA-CODE}
}
```

## Contact

- Repository: <https://github.com/Avecosystem/VERONICA-CODE>
- Issues: <https://github.com/Avecosystem/VERONICA-CODE/issues>
