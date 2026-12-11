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

The TUI has four sections:

```
╭─ Veronica Code · AI coding agent · Planner → Coder → Reviewer → Executor ─╮
│ provider custom · model qwen/qwen-2.5-coder-32b · endpoint http://…/v1    │
│ status idle — describe a task below                                      │
╰───────────────────────────────────────────────────────────────────────────╯
╭───────────────────────────────────────────────────────────────────────────╮
│ › create a notes file                                                    │
│ Enter sends · /help lists commands · ↑/↓ recalls history                 │
╰───────────────────────────────────────────────────────────────────────────╯
╭─ LIVE AGENT ACTIVITY ────────────────────────────────────────────────────╮
│ ◐ planner   active        ▏The task needs a single new text file.         │
│ ○ coder     waiting                                                         │
│ ○ reviewer  waiting                                                         │
│ ○ executor  waiting                                                         │
╰───────────────────────────────────────────────────────────────────────────╯
╭─ CODE / LOG OUTPUT ──────────────────────────────────────────────────────╮
│ ── PLANNER ───────────────────────────────────────────────                │
│ 1) Create notes.txt with the requested text. 2) Verify with npm test.      │
╰───────────────────────────────────────────────────────────────────────────╯
```

### Keys

| Key | Action |
| --- | --- |
| `Enter` | send the prompt / confirm a field |
| `↑` / `↓` | walk through the prompt history (and through the setup list) |
| `←` / `→` | move the caret inside the prompt |
| `Ctrl+U` | clear the prompt |
| `Ctrl+A` / `Ctrl+E` | jump to the start / end of the prompt |
| `PageUp` / `PageDown` | scroll the output window |
| `Ctrl+C` | cancel the running pipeline (press again when idle to quit) |
| `y` / `n` | approve or deny a pending file write or command |

### Slash commands

| Command | What it does |
| --- | --- |
| `/help` | list every command |
| `/status` | provider, model, endpoint, workspace and config path |
| `/models` | fetch the model catalogue from the provider |
| `/use <n\|id>` | switch to a model by number (from `/models`) or by id |
| `/model <id>` | set the model directly |
| `/provider <id> [url]` | switch provider — `openrouter`, `openai`, `anthropic`, `gemini`, `custom` |
| `/save` | save provider, endpoint and model locally |
| `/clear` | clear the output window |
| `/quit` | leave Veronica Code |

## 7. Providers and models

| Provider | Endpoint | Authentication |
| --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | `Authorization: Bearer …` |
| OpenAI | `https://api.openai.com/v1` | `Authorization: Bearer …` |
| Anthropic | `https://api.anthropic.com/v1` | `x-api-key` + `anthropic-version` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `x-goog-api-key` header |
| Custom | *your endpoint* | `Authorization: Bearer …` |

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
```

Loopback addresses (`127.0.0.1`, `localhost`) are trusted automatically, which
makes local models work with no extra ceremony.

## 8. Command-line options

```
vero [options]                 start the terminal UI
vero --list-models             list the models the provider offers
vero --check                   verify the configuration and the connection

  -v, --version                 print the version
  -h, --help                    print the help
      --provider <id>            openrouter | openai | anthropic | gemini | custom
      --base-url <url>           provider endpoint
      --model <id>              model to use
      --workspace <dir>          directory the agents may touch (default: current)
      --allow-host <host>       acknowledge a host for credential delivery (repeatable)
      --save                    persist the values above to the local config
      --list-models             fetch and print the model catalogue
      --check                   validate configuration and connectivity
      --verbose                 write a debug log to the local config directory
```

There is deliberately **no `--api-key` flag**: a key on the command line ends up
in the shell history and in the process list. Use the wizard or the environment
variable.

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
    App.tsx             the Ink application
    components/         header, prompt, agent stream, output pane, modals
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
parser, the pipeline's forward-only transition, and every provider adapter.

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
