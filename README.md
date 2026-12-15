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
  <a href="#10-development">Development</a> •
  <a href="#11-cheat-sheet">Cheat sheet</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.bn.md">বাংলা</a>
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
| **Executor** | read files, propose verification commands (each needs approval), and **write the file that fixes a failed command** | write anything else |

Inside a stage the agent may use tools for a bounded number of turns, so a
confused model cannot loop forever.

### The Planner is the gate: only real work walks the pipeline

Before anything happens, the Planner reads your message and decides what kind
of request it is. It answers in the same turn, so there is no extra call:

| Intent | What you sent | What happens |
| --- | --- | --- |
| `answer` | a question, a greeting, "explain this" | the **Planner answers** and the run ends — the Coder, Reviewer and Executor are marked *skipped* |
| `clarify` | something too vague to plan ("make something") | the Planner asks **one** short question and stops |
| `confirm` | "make me an app", "build a website" | the Planner asks **one** question — the stack, the look, the scope — and waits for your answer |
| `build` | "fix this bug", "add a test", "now with React" | the full pipeline runs: plan → code → review → verify |

So a normal message costs **one** model call instead of four, and the work you
asked for is never mixed with three agents repeating "please describe the
task" back at you.

### The agent asks before it builds

When you ask for something to be made, the Planner does **not** start writing.
It asks one question first — the one thing that really changes the result — and
the terminal shows it right where you type:

```
you        make me a website for the BMW M4
· planner started
│ planner  Which stack should the site use — plain HTML or React?
✓ planner is waiting for your answer
you        plain HTML, no framework
✓ planner finished: a one page site for the M4
· coder started
```

Your answer goes back into the Planner's own conversation, so the plan is built
around what you really wanted. The Planner asks **at most twice** and never asks
again after you have chosen a path — a gate that nags is worse than no gate.

Ordinary conversation is untouched: "hi", "what is a closure?" and "explain this
file" are answered by the Planner in one turn, with no question in between.

### The self-healing loop

A failing test is not the end of a run. When a verification command exits with
an error, the **Executor repairs it and runs it again** — up to three times:

```
· executor started
│ executor  running the tests
✗ COMMAND npm test → exit code 1 (412ms)
│           Error: Cannot find module './answer.js'
· executor repairing the failed command (1/3)
│ executor  the import was wrong — fixing it and running the tests again
✓ COMMAND npm test → exit code 0 (388ms)
✓ executor finished: the tests pass (repaired 1 time(s) after a failed command)
```

The repair pass is the only moment when the Executor may write a file, and even
then every write goes through the normal approval gate — you still press `y`.
The pipeline itself stays strictly linear: the repair happens *inside* the
Executor stage, the Reviewer is never sent backwards, and the run always ends
with a readable summary of how many repairs it took.

```
you        hi
· planner started
│ planner  This is a greeting, not a task.
│ planner  Hi! I can build a BMW website for you — tell me which model and I will plan it.
✓ planner finished: answered — no code change needed
· coder skipped — not needed for this request
· reviewer skipped — not needed for this request
· executor skipped — not needed for this request
✓ Answered by the Planner. Files changed: none. Verification commands run: 0.
```

For a build request the Planner also hands over a **structured plan** — the
goal, one numbered step per file and the command that proves it works. That
plan is what the Coder implements and what the Executor verifies, so the plan
and the code cannot drift apart.

The first Planner turn has a shorter fuse than the rest of the pipeline
(60 seconds, one retry): a provider that cannot read one message that fast is
overloaded or too slow to be useful, and you get a readable error instead of
minutes of silence. `/model` opens the catalogue if you want a faster model.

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
- **One "no" is enough.** A file or a command you declined is never proposed
  again in the same run, and an agent that asks for it a second time stops
  instead of reopening the dialog.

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

> **The npm package is not published yet.** `npm install -g veronica-code`
> does not work today — the registry has no such package. The release job
> publishes it as soon as an npm token is configured, and this section is
> updated the moment it is. Until then, use one of the two ways below; both
> install the same single command — `veronica`.

### With the installer (any platform)

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
./install.sh            # installs `veronica` globally from this checkout
./install.sh --check    # verifies the checkout without installing
```

The installer is a POSIX shell script: it works in macOS Terminal, Linux and
Windows (Git Bash, MSYS, WSL). It checks that Node.js 18 or newer is present,
builds the project, links the three commands and copies the **shell
completions** for `bash` and `fish` — but only into a folder the shell already
reads, so nothing is created behind your back.

### From source

```bash
git clone https://github.com/Avecosystem/VERONICA-CODE.git
cd VERONICA-CODE
npm install
npm run setup       # builds and links `veronica` globally
```

`npm run setup` runs `npm run build` and `npm link`. After that `veronica` works
anywhere on your `PATH`.

### Requirements

- **Node.js 18 or newer** (20+ recommended). Check with `node --version`.
- Nothing else. No Python, no Docker, no virtualenv.

### Platform notes

| Platform | Notes |
| --- | --- |
| **macOS** | `chmod +x` the launcher if you copied it manually. Unsigned downloads may need `xattr -d com.apple.quarantine /usr/local/bin/veronica`. |
| **Linux** | The launcher is a `#!/usr/bin/env node` script; keep the executable bit. |
| **Windows** | `npm install -g` works in CMD, PowerShell and Git Bash. The launcher is `veronica.cmd`. Use `npm run setup` or `npm link` while the package is not on npm. |

### The commands

| Command | What it is |
| --- | --- |
| `veronica` | the tool — the one and only name |

`veronica --version` prints the build, `veronica --help` prints every option.

### Launching it from Spotlight (macOS)

On macOS you can install a small `.app` bundle that opens the tool in Terminal:

```bash
veronica --install-launcher     # writes ~/Applications/Veronica Code.app
veronica --remove-launcher      # takes it away again
```

After that **Spotlight finds it**: press <kbd>⌘</kbd><kbd>Space</kbd>, type
`veronica`, press <kbd>Enter</kbd> — the welcome box comes up, straight in the
folder Terminal opens in. The bundle holds no key and no configuration; it only
calls the `veronica` you already installed, so removing it changes nothing
else.

The launcher is **opt-in**. Nothing is written to your machine until you run
`--install-launcher`, and the flag is macOS-only — on Linux and Windows it
prints a short message and exits without doing anything.

## 5. First run

### The folder you launch from

`veronica` opens in the folder it was **started in** — the folder Terminal (or
Spotlight) was in when the command ran. There is no question about it and no
picker in the way: the welcome box is the first thing on the screen and the
folder is simply where you are.

```
$ cd ~/project && veronica
```

The folder is shown in the **top bar**, the **footer** and the **prompt card**,
so the input box always says which folder the next task will touch. Switch it
later with `/workspace <path>` — or skip straight to a folder at launch time
with `--workspace <dir>`:

```
veronica --workspace ~/other-project
```

A folder that does not exist yet is **created after one confirmation**; the
approval dialog names it, so you see the whole change before you say yes. A
path that is a file, or that the agents may not write to, is refused with a
clear reason instead of being silently ignored.

**Nothing is created behind your back.** Veronica Code never picks a folder for
you and never writes into one on its own. Every new file waits for the approval
dialog — and so does every **new folder** that comes with it: the dialog names
**Nothing is created behind your back.** Veronica Code never picks a folder for
you and never writes into one on its own. Every new file waits for the approval
dialog — and so does every **new folder** that comes with it: the dialog names
the folder it is about to create, so you can see the whole change before you
say yes. The app has no favourite place of its own and never reaches for
`~/Desktop` behind your back; keep the work wherever you want it inside your
own device.

Start the tool and the **welcome box** comes up — a rounded frame in the style
of the other coding CLIs, with the empty space on both sides of the wordmark
turned into two boxes of their own. On the **left** sits the box of facts — the
API, the model and the mode, and below them the note about the model and the
credit, pushed to the bottom of their box. In the **middle** stands the slash
mark with the big `VERONICA CODE` wordmark below it, drawn in **full colour**
(every column of the art walks through the rainbow, from rose through orange,
amber, green, cyan and blue to violet). On the **right** stands the mascot in a
box of its own. The header stays above it and the prompt card below it, so the
screen reads as one piece:

```
╭──────────────────────────────────────────────────────────────────────────────────────────╮
│ ╭──────────────────────────╮                                               ╭──────────╮  │
│ │API NVIDIA NIM            │                                              │  ▄▀▀▀▀▄  │  │
│ │Model minimaxai/minimax-… │                                              │ ▄▀▀▀▀▀▀▄ │  │
│ │Mode Build                │                                              │ ▀▀▀▀▀▀▀▀ │  │
│ │                          │                                              │ ▀▀▀▀▀▀▀▀ │  │
│ │                          │                                              │▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │                                              │▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │                       /                      │▄▀▀▀▀▀▀▀▀▄│  │
│ │                          │ █   █ █████ ████   ███  █   █ █████  ████  ████│▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │ █   █ █     █   █ █   █ ██  █   █   █     █   │ ▀▀▀▀▀▀▀▀ │  │
│ │                          │ █   █ ████  ████  █   █ █ █ █   █   █     █   │ ▄▀▀▀▀▀▀▄ │  │
│ │                          │  █ █  █     █  █  █   █ █  ██   █   █     ████│ ▀▀▀▀▀▀▀▀ │  │
│ │                          │   █   █████ █   █  ███  █   █ █████  ████ █   │▄▀▀▀▀▀▀▀▀▄│  │
│ │                          │                                              │▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │                                              │▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │                                              │▀▀▀▀▀▀▀▀▀▀│  │
│ │                          │                                              │ ▀▀▀▀▀▀▀▀ │  │
│ │context 128k · tools yes  │                                              │ ▀▀▀▀▀▀▀▀ │  │
│ │by Av Ecosystem .. BABE … │                                              │  ▀▀▀▀▀▀  │  │
│ ╰──────────────────────────╯                                               ╰──────────╯  │
╰──────────────────────────────────────────────────────────────────────────────────────────╯
  ❯  Describe a task, or type / for the command palette
  Build · ~/project · NVIDIA NIM · minimaxai/minimax-m3.1-flash · MiniMax M3.1 (…
```

The mascot is the artwork from `assets/veronica-mascot.png`. A terminal cannot
show a PNG, so the picture is reduced to **half blocks** — one character cell
carries two pixels, the top one in the foreground colour and the bottom one in
the background colour. The conversion is done by a committed script
(`node scripts/render-mascot.mjs assets/veronica-mascot.png 10`), never at
runtime: the 2.3 MB PNG stays out of the npm package and only the small
generated grid is shipped.

The box **adapts to the terminal instead of breaking**. Everything is measured
before a single row is drawn, and the parts give themselves up in a fixed
order: the mascot box goes first (it is the tallest part), then the note about
the model, then the credit and then the box of facts; the big wordmark is the
last thing that is given up — it is wide on a wide terminal, stacked into two
words on a medium one and a plain coloured name on a narrow one. Nothing is
ever wrapped, because a wrapped line would push the prompt card off the screen.

The box is the **first screen and nothing else**: it goes away the moment the
conversation has something in it, the Planner asks a question or the app asks
for a key. From then on the screen belongs to the answer — and the sidebar,
which shares the transcript band, gives its width to the box while it is up.

The mascot is the artwork from `assets/veronica-mascot.png`. A terminal cannot
show a PNG, so the picture is reduced to **half blocks** — one character cell
carries two pixels, the top one in the foreground colour and the bottom one in
the background colour. The conversion is done by a committed script
(`node scripts/render-mascot.mjs assets/veronica-mascot.png 10`), never at
runtime: the 2.3 MB PNG stays out of the npm package and only the small
generated grid is shipped.

The box **adapts to the terminal instead of breaking**. The mascot goes first
(it is the tallest part), then the note about the model, then the credit and
then the information line; the big wordmark is the last thing that is given up
— it is wide on a wide terminal, stacked into two words on a medium one and a
plain coloured name on a narrow one. Nothing is ever wrapped, because a
wrapped line would push the prompt card off the screen.

There is **no blocking wizard**. Type `/api`, paste the key, and the tool
picks a model for you — then opens the catalogue of your API so you can pick
another one:

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
   ✓ API key stored locally (never printed).
   ✓ Model chosen for you: minimaxai/minimax-m3.1-flash
   · 33 model(s) available — search and pick one below, or press esc to keep this one.
╭────────────────────────────────────────────────────────────────────────────╮
│ models NVIDIA NIM  33 total                                                  │
│ search gpt▌                                                                  │
│ ❯ minimaxai/minimax-m3.1-flash             256k                              │
╰────────────────────────────────────────────────────────────────────────────╯
```

The key itself says which API issued it — `nvapi-…` is NVIDIA NIM,
`sk-or-v1-…` is OpenRouter, `sk-ant-…` is Anthropic, `hf_…` is Hugging Face.
Veronica Code reads that prefix **on your machine** and points itself at the
matching API, so the models you see and the name in the header belong to the
API that issued your key. A key that does not say where it is from is never
guessed; the app asks instead (see
[The API is read out of the key](#the-api-is-read-out-of-the-key)).

The header keeps the same mark as the banner: the name is written in the
**rainbow**, at the size of the header, and the row under it names the API
that is really in use.

The key is stored in the platform-native config directory with **owner-only
permissions (0600)**. It is never printed, never logged and never sent to a
host you did not acknowledge.

Want the guided version instead? `/setup` opens the full wizard — provider,
key, endpoint, model and a connection test before anything is stored.

| First run | What to type |
| --- | --- |
| The quick way (recommended) | `/api` → paste the key → the model is picked for you |
| A specific provider | `/api anthropic` → paste the key → the model is picked for you |
| The guided wizard | `/setup` → provider → key → endpoint → model → test |

Change the model whenever you like: `/models` opens the catalogue of your API
with a search field, `/use 3` picks one by number, `/model <id>` sets it
directly.

### The model picker

`/models` (and `/model` without an argument) opens the catalogue of the API
that is configured right now:

- the headline shows **the name of the API and the total number of models**;
- typing filters the list — the count of matches is shown next to the total;
- `↑` / `↓` move, `Enter` selects, `Esc` closes the picker and keeps the
  current model;
- the picked model is written to the config file, so the next session starts
  with it.

The card under the input always shows the **real API**, the **model that is
actually sent** and the **folder the task will touch** — `Build · project ·
openai/gpt-4o-mini · OpenRouter`. For an endpoint that is not a known provider,
its host is shown instead: `Build · project · my-model · api.example.com`.

## 6. Using Veronica Code

The TUI is a single screen with four bands and a floating prompt:

```
▌ VERONICA CODE │ Build                                                      ● idle
OpenRouter · openai/gpt-4o-mini                                 /private/your/project
● planner 0.0s › ● coder 1.4s › ○ reviewer › ○ executor
coder │ wrote src/index.ts — 42 lines
· ✓ planner finished: create the landing page
· ⚠ approval requested: Create index.html
╭────────────────────────────────────────────────────────────────────────────╮
│ ▲ APPROVAL REQUIRED · FILE CHANGE                                           │
│ Create index.html                                                            │
│ The Coder agent proposes this change.                                       │
│ path: index.html                                                             │
│ │ <!doctype html>                                                            │
│ [y] approve [n] deny · Esc denies                                           │
╰────────────────────────────────────────────────────────────────────────────╯
  ❯ Describe a task, or type / for the command palette
  Build · openai/gpt-4o-mini · OpenRouter
                                              enter sends · shift+tab mode · ctrl+p commands
/private/your/project                                                     veronica-code v0.1.0
```

- **Top bar** — name, mode, live status, API, model and the workspace.
- **Pipeline strip** — `Planner › Coder › Reviewer › Executor`, the active stage
  spins and the finished ones turn green. The second line shows the **live
  activity of the stage that is running**, so the work of the agents is
  visible without scrolling.
- **Transcript** — every line is tagged with its origin (`you`, `planner`,
  `tool`, `▲` for an approval, `✓` for a success). A long answer is shown
  line by line and the pane keeps its end in sight. Every file write is printed
  with its **absolute path** and the final summary repeats the list, so a
  created file can always be found. A line that is wider than the pane is
  **wrapped**, never cut: the beginning of a line carries the meaning.
- **Prompt card** — the input with its orange accent bar, plus the mode, the
  **folder**, the model and the name of the API. The folder is always on
  screen, so it is never a guess where the files will land.
- **Hints and footer** — the keys for the current state, the workspace and the
  version.
- **Sidebar** (wide terminals only) — session, pipeline, the **plan as a
  checklist**, context, the files changed by the run and the provider.
- **Welcome box** (the first screen only) — the box of facts on the left, the
  slash mark and the big wordmark in the middle, the mascot in its own box on
  the right. It goes away the moment something is typed or asked.

The layout is measured before it is drawn, so the prompt card and the approval
dialog can never be pushed off the bottom of the terminal. Every band cuts its
text to the width it has instead of wrapping it, and the splash adapts: one
big banner on a wide screen, the two words stacked in the middle, and the
plain name on a narrow one.

### When the agents find several ways to do the job

Ask for options — "create options for a website", "give me three ways to do
this" — and the Planner hands the choice to you instead of picking silently:

```
╭────────────────────────────────────────────────────────╮
│ CHOOSE ONE                                            │
│ How should the site be built?                          │
│ ▸ 1. Static HTML + CSS                                │
│     no build step, opens in any browser                │
│   2. React + Vite                                      │
│     component based, needs npm install                  │
│   3. Astro                                             │
│     ships static HTML, component islands               │
│ ↑↓ move · enter choose · 1-9 pick · esc cancel         │
╰────────────────────────────────────────────────────────╯
```

The **first option is pre-selected** — pressing `Enter` takes it. `↑` / `↓`
move the marker, `1`–`9` pick directly, `Esc` cancels the run. The answer goes
back into the Planner's conversation, so the plan is made for the path you
chose.

### Scrolling the conversation

The mouse wheel scrolls the **conversation**, not the terminal's own
scrollback: the written lines stay exactly where they are. `↑` / `↓` scroll the
same way when the prompt is empty, `PageUp` / `PageDown` move ten lines. A
one-line hint says how much is hidden and how to get back to the newest line.

Every mouse encoding is understood, because the terminal decides which one it
sends: **SGR** (`ESC [ < 64 ; … M`, the modern form), **X10** (`ESC [ M` plus
three raw bytes — the form macOS Terminal.app still uses), and **urxvt**. A
report that arrives in two pieces is put back together, and the raw bytes never
reach the prompt box — a wheel that is not understood would type garbage into
your message.

> The app asks the terminal for mouse reports, so a drag inside the TUI no
> longer selects text. Use the scrollbar or the keyboard for that.

### Modes

| Mode | What happens |
| --- | --- |
| **Build** | the full pipeline: plan → code → review → run the tests — but only for a request that really asks for work; a question is answered by the Planner |
| **Asking** | one answer, no tools, nothing written or run |
| **Talking** | the Planner only — the job is talked through, a plan, no writes and no commands |

`Shift+Tab` switches the mode; the prompt card always shows the active one.

### Keys

| Key | Action |
| --- | --- |
| `Enter` | send the prompt / confirm a field / take the pre-selected option |
| `/` or `Ctrl+P` | open the command palette |
| `Ctrl+G` | focus the **sidebar** — then `↑`/`↓` move between SERVER, PROVIDER and MODEL, `Enter` opens |
| `Tab` | complete the selected command |
| `↑` / `↓` | walk through the prompt history (and through the palette) — with an **empty prompt** they scroll the conversation |
| `←` / `→` | move the caret inside the prompt |
| `Ctrl+U` | clear the prompt |
| `Ctrl+A` / `Ctrl+E` | jump to the start / end of the prompt |
| mouse wheel | scroll the conversation, not the terminal scrollback |
| `PageUp` / `PageDown` | scroll the transcript |
| `1`–`9` | pick an option directly while the option picker is open |
| `Esc` | cancel the option picker (or deny an approval) |
| `Shift+Tab` | switch the mode (Build → Asking → Talking) |
| `Ctrl+C` | cancel the running pipeline (press again when idle to quit) |
| `y` / `n` | approve or deny a pending file write or command |

### Slash commands (skills)

Type `/` to open the palette, or `Ctrl+P`. Every command is listed with a
one-line description.

| Group | Commands |
| --- | --- |
| **Session** | `/help` `/skills` `/status` `/doctor` `/context` `/history` `/clear` `/quit` `/version` `/setup` `/skill` |
| **Provider** | `/providers` `/provider` `/endpoint` `/models` `/use` `/model` `/key` `/api` `/save` `/allowhost` |
| **Workspace** | `/workspace` `/files` `/read` `/diff` `/git` `/run` `/stop` `/test` |
| **Agents** | `/plan` `/ask` `/review` `/explain` `/mcp` |
| **Language** | `/languages` `/lang` `/translate-readme` |
| **Build skills** | `/web` `/site` `/app` `/uiux` `/integrate` `/fix` `/init` |
| **Your own** | every skill you wrote or installed, by its name |

| Command | What it does |
| --- | --- |
| `/status` | provider, model, endpoint, wire format, workspace and config path |
| `/doctor` | check the configuration, the host trust and the connection |
| `/providers` | list every built-in provider preset |
| `/provider <id\|url> [style] [auth]` | switch provider, endpoint, wire format and credential style |
| `/endpoint [url]` | show or set the API endpoint |
| `/models` | open the catalogue of the API — the total count, a search field and the list |
| `/use <n\|id>` | switch to a model by number (from `/models`) or by id |
| `/model [id]` | open the catalogue, or set the model directly when an id is given |
| `/api [provider\|url]` | **the easy way** — ask for the key, store it and pick a model |
| `/key` | set the API key (masked, stored locally, never printed) |
| `/setup` | open the full setup wizard (provider, key, endpoint, model, test) |
| `/save` | save provider, endpoint and model locally |
| `/allowhost <host>` | acknowledge a host so the key may be sent to it |
| `/workspace [path]` | show the folder the agents work in, or switch to another one |
| `/web <what>` | pre-installed brief: build a complete responsive website |
| `/site <what>` | alias of `/web` |
| `/app <what>` | build a complete working web application |
| `/uiux <what>` | audit and improve the UI/UX of the current project |
| `/integrate <api>` | connect an external API with the key kept on the server |
| `/fix <what>` | reproduce and fix a bug in the current project |
| `/init` | analyse the repository and write an `AGENTS.md` for the agents |
| `/files [dir]` | list the files of the workspace |
| `/read <path>` | show a file from the workspace |
| `/diff` | show the uncommitted changes (read-only git) |
| `/git <args>` | run a read-only git command |
| `/run` | **start the project locally** — a website gets a real address |
| `/run <command>` | run an allow-listed command **after** the approval prompt |
| `/stop` | stop the local preview |
| `/test` | run the project's test command after the approval prompt |
| `/plan <task>` | run the Planner agent only — no writes |
| `/ask <question>` | ask the model a question — no tools, no changes |
| `/review [task]` | run the Reviewer agent over the current workspace |
| `/explain <path>` | explain a file in the workspace |
| `/mcp [list\|add\|remove\|tools]` | manage the MCP servers the agent may use (see below) |
| `/languages` | list every language the agents can write, with the file extensions |
| `/lang <id\|auto>` | pin the language of the next work (for example `/lang rust`) |
| `/translate-readme [language]` | translate the README of this workspace (the code blocks stay untouched) |
| `/skill new\|install\|list\|remove` | manage your own skills (see below) |

The skills that touch the filesystem or run a command go through the same
policy and the same approval gate as the agents.

### Running the project locally

A website does not answer in a chat window — it answers on an address. `/run`
starts the project of the current workspace and prints the URL:

```
you      /run
· starting: built-in static server on port 4173
· the project is running at http://127.0.0.1:4173/
· Open it in your browser — /stop ends the server.
```

What `/run` starts is decided by the project itself:

| The workspace has | What happens |
| --- | --- |
| `package.json` with a `dev`, `start`, `serve`, `preview` or `watch` script | that script runs (`npm run dev`) and its output is streamed into the transcript |
| `Cargo.toml` / `go.mod` | `cargo run` / `go run .` |
| `manage.py` | the Django development server |
| `index.html` | the built-in static server — no install, no dependency, works everywhere Node runs |
| `index.php` | `php -S` |
| `requirements.txt` / `pyproject.toml` | `python -m http.server` |

The approval gate still stands in front of it, and the built-in server serves
the workspace only: it never leaves the folder and never hands out a
credential file. The sidebar shows the address while it runs, and `/stop`
ends it.

### The browser MCP — the agent can look at what it built

A website that was never opened is a website that was never tested. With an MCP
server connected, the agent can drive a real browser itself: open the page it
just wrote, read the console, click through a flow, take a screenshot.

**Why MCP and not a built-in browser?** Because the browser is a *tool*, and the
tool ecosystem for MCP servers is large and open — Playwright, Chrome DevTools,
Puppeteer, Lighthouse, Sentry, Figma. One small client speaks to all of them,
instead of a browser engine baked into this project.

**Why it is still safe.** The trust boundary is deliberately narrow:

| Rule | What it means |
| --- | --- |
| You choose the servers | `/mcp add browser npx -y @playwright/mcp@latest` — nothing is pre-installed, nothing runs behind your back |
| The server is a local program | it is started as a child process without a shell, with a filtered environment (no API key of this tool leaks into it) |
| **Every call is approved** | the terminal asks before each tool call and shows the server, the tool and the arguments — a browser that opens pages on its own is a browser that can reach anything |
| It is bounded | 30 s to start, 120 s per call, and the server is killed when the session ends |
| It only touches your machine | the client speaks MCP over stdio; nothing is uploaded anywhere |

```
you      /mcp add browser npx -y @playwright/mcp@latest
╭─ APPROVAL REQUIRED · FILE CHANGE ───────────────────────────────╮
│ Add the MCP server "browser"                                   │
│ The server is a program on this machine and runs with your      │
│ rights. It starts only when the agent needs it.                │
│ path: …/Application Support/veronica-code/mcp.json             │
│ [y] approve   [n] deny                                          │
╰──────────────────────────────────────────────────────────────────╯
added the MCP server "browser" — npx -y @playwright/mcp@latest
```

The list lives in `mcp.json` next to your API configuration, with owner-only
permissions:

| Command | What it does |
| --- | --- |
| `/mcp` or `/mcp list` | every configured server and whether it is running |
| `/mcp add <name> <command> [args…]` | add a server (after approval) |
| `/mcp remove <name>` | remove a server (after approval) |
| `/mcp tools <name>` | start the server and list its tools |

When the agent wants to use one, the terminal shows it first:

```
╭─ APPROVAL REQUIRED · MCP ───────────────────────────────────────╮
│ MCP browser · browser_navigate                                  │
│ The agent wants to look at the page it just built.              │
│ url: http://127.0.0.1:4173/                                    │
│ [y] approve   [n] deny                                          │
╰──────────────────────────────────────────────────────────────────╯
```

Decline it and the agent simply continues without the browser — the run never
breaks because a tool was refused.

### Your own skills

A skill is a small markdown file with a name and an instruction. You write one,
or download one, and it becomes a command you can run by its name.

```
/skill new deploy
created …/veronica-code/skills/deploy.md
Edit the file, then run it with /deploy.
```

Two formats are accepted — markdown with front matter, or plain JSON:

```markdown
---
name: deploy
description: Ship the current build
---
Run the build, then tell me what changed.
```

```json
{
  "name": "deploy",
  "description": "Ship the current build",
  "instructions": "Run the build, then tell me what changed."
}
```

| Command | What it does |
| --- | --- |
| `/skill new <name>` | create a template in your global skills folder |
| `/skill install <path\|https-url>` | copy a skill from a file or a download |
| `/skill list` | show your own skills |
| `/skill remove <name>` | delete one of them |

Where they live:

| Scope | Location |
| --- | --- |
| Global (all projects) | `<config dir>/skills/` |
| Project (this folder only) | `<workspace>/.veronica/skills/` |

A project skill wins over a global one with the same name. Downloads are
restricted to `https://`, the file may not be larger than 256 KB and the name
has to be a plain lowercase word — so a downloaded skill cannot smuggle in
something unexpected. Your skills are registered into the same registry as the
built-in ones: they show up in the palette, in `/help` and they run by name.

### Pre-installed build skills

These ship with every install, so a fresh session can build something real
without a long explanation:

| Skill | The brief it gives the pipeline |
| --- | --- |
| `/web <idea>` | one complete responsive site: semantic HTML, modern CSS, accessible JS, real content, no placeholders |
| `/app <idea>` | a complete web app: loading/empty/error states, validated forms, persistent data, server-side secrets |
| `/uiux <focus>` | read the existing UI, name the real problems, then implement the fixes |
| `/integrate <api>` | a server-side proxy for the key, validated requests, timeouts, fallback states |
| `/fix <bug>` | reproduce from the code, make the smallest correct change, verify |
| `/init` | read the repository and write an `AGENTS.md` with the real commands and conventions |

They run through the normal four-agent pipeline, so the approval gate still
applies to every write. The briefs ask for the **whole** first version in one
run; refinement comes after it works.

#### The CSS rule

Every generated interface ships **real CSS**, not bare markup with a few inline
styles. This is enforced in the Planner and Coder prompts, not left to the
model's taste:

- the styles live in their own file (`styles.css`, `app.css`) — never mixed
  into a JavaScript or TypeScript file;
- the colours, spacing, radii and the type scale are **custom properties** in
  `:root`, and every value comes from that scale;
- the layout uses **grid or flex**, the type uses **`clamp()`**, and there is
  at least one **mobile breakpoint**;
- every interactive element has `:hover`, `:focus-visible` and `:disabled`
  states;
- a dark mode is wired with `prefers-color-scheme` when the design has one, and
  animations respect `prefers-reduced-motion`.

That is the difference between a page that *works* and a page that looks
finished — the same bar the open-source agents set.

### Languages

The agents pick the stack from the project itself: before the Planner plans, it
reads a **map of the repository** (the tree, the file count and the mix of
languages) and the rules of every language the registry knows:

| Language | Used for |
| --- | --- |
| TypeScript | the CLI itself, Node services, typed application logic |
| JavaScript | browser behaviour, small scripts, prototypes that need no build step |
| Rust | native helpers, performance-critical work, CLIs with a real binary |
| HTML | the structure of a page or a component |
| CSS | layout, colour, typography, responsive behaviour |
| SCSS | design systems and component styles that need nesting or mixins |
| MDX | documentation pages that mix Markdown with React components |
| Markdown | READMEs, documentation, notes and translation files |
| Vue, Python, Go, Java, Swift, SQL, Shell, JSON, YAML, TOML | the matching projects, configs and data |

`/languages` prints the whole table, `/lang rust` pins one language for the
next work and `/lang auto` goes back to the project's own mix. The language of
every file the pipeline touches is printed in the transcript, so the choice is
visible.

### Project instructions and `@file` mentions

Before the first turn, every agent reads the project's own instruction file, in
this order:

1. `AGENTS.md`
2. `VERONICA.md`
3. `.veronica/instructions.md`

Use them for the build command, the test command and the conventions the model
should follow. `/init` writes the first one for you. The text is read through
the same workspace guard as every other file, so a symlink cannot pull in a
file from outside the folder.

Type `@src/App.tsx` anywhere in a prompt to attach that file's content to the
task. Up to five files are attached, each cut to 12,000 characters; the same
path rules apply (no secrets, no escape from the workspace).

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
| Chutes AI | `https://llm.chutes.ai/v1` | openai | bearer |
| SambaNova | `https://api.sambanova.ai/v1` | openai | bearer |
| DeepInfra | `https://api.deepinfra.com/v1/openai` | openai | bearer |
| Kimi (Moonshot) | `https://api.moonshot.ai/v1` | openai | bearer |
| Zhipu GLM | `https://open.bigmodel.cn/api/paas/v4` | openai | bearer |
| Nebius AI Studio | `https://api.studio.nebius.ai/v1` | openai | bearer |
| MiniMax | `https://api.minimax.io/v1` | openai | bearer |
| Ollama | `http://127.0.0.1:11434/v1` | openai | bearer (optional) |
| LM Studio | `http://127.0.0.1:1234/v1` | openai | bearer (optional) |
| Custom | *your endpoint* | any of the three | any of the four |

Anything that is not on the list still works — pick **Custom** and choose the
format and the credential style:

```bash
veronica --provider custom \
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

Switching provider or model is instant and does not require a restart. The
catalogue of the API is fetched from the API itself, so it always shows the
models *your* account can use:

```
/models
╭────────────────────────────────────────────────────────────────────────────╮
│ models OpenRouter  431 total                                                 │
│ search gpt▌                                                                  │
│ ❯ gpt-4o-mini                          128k                                   │
│   gpt-4.1-mini                         128k                                   │
╰────────────────────────────────────────────────────────────────────────────╯
```

Type to search, `↑` / `↓` to move, `Enter` to use the model, `Esc` to keep the
current one. The old numbered list still works: `/use 3` picks the third model
of the catalogue.

### Changing the API at any time

The API is yours to change — before the first run, in the middle of a session,
or later on. Three commands do it, and all three save the choice to the
config file right away, so the next start uses it:

```
/api https://api.groq.com/openai/v1   # any endpoint, any API
/api groq                              # or a preset by name
/provider deepseek                     # preset, endpoint and style in one go
```

`/api` asks for the key of the new API (masked, never printed), stores it,
reads the **new** catalogue and opens it, so the models you can use are the
models of the API you just chose.

The name in the header, the prompt card and the sidebar follows the
**endpoint**, not the stored provider id: a preset id that no longer matches
the endpoint cannot make the interface lie about which API is in use.

| The endpoint is | The interface shows |
| --- | --- |
| `https://api.groq.com/openai/v1` | Groq |
| `https://integrate.api.nvidia.com/v1` | NVIDIA NIM |
| `https://openrouter.ai/api/v1` | OpenRouter |
| `http://127.0.0.1:11434/v1` | Ollama (local) |
| a host nobody knows | the host itself, e.g. `my-gateway.internal` |

### The API is read out of the key

Most providers put the name of their service into the key itself:

| The key starts with | The API is |
| --- | --- |
| `nvapi-` | NVIDIA NIM |
| `sk-or-v1-` | OpenRouter |
| `sk-ant-` | Anthropic |
| `sk-proj-`, `sk-svcacct-` | OpenAI |
| `gsk_` | Groq |
| `hf_` | Hugging Face |
| `csk-` | Cerebras |
| `xai-` | xAI |
| `pplx-` | Perplexity |
| `aiza` | Google Gemini |

When you paste such a key, the app reads the prefix **locally** — no request
leaves the machine — and switches to that API: the endpoint, the model list and
the name in the header all follow the key:

```
/api
└─ Paste your API key. It is masked while you type, stored locally and never printed.
   ▌ API key for NVIDIA NIM: ••••••••••••••••••••••••••
   ✓ This key belongs to NVIDIA NIM — the app switched to it.
```

Two rules keep this safe:

- **A key that does not say is never guessed.** Many providers share the plain
  `sk-…` prefix, so the app does not pick one of them for you: it asks. Press
  `Ctrl+G` while the key prompt is open to get the provider list — the key you
  already pasted is kept.
- **A key never travels to a host you did not choose.** Detection is a prefix
  check on your machine, not a probe of a dozen providers with your credential.

If the API rejects the key, the model list of the old API is cleared at once,
the app says which API refused it and opens the provider list, so the models
of another API can never stay on the screen.

A **custom** endpoint has to be acknowledged once, because a credential should
never be sent to a host you did not choose:

```bash
veronica --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
# or inside the TUI
/allowhost my-gateway.internal
```

Loopback addresses (`127.0.0.1`, `localhost`) are trusted automatically, which
makes local models work with no extra ceremony.

### Changing the provider from the sidebar

The sidebar is not a read-out — it is a control panel. Press `Ctrl+G` and it
lights up:

```
┌─ SIDEBAR ──────────────┐
│ PIPELINE  4 agents      │
│ SERVER    running       │
│ ▸ PROVIDER  Groq        │
│ ▸ MODEL     llama-3.3…  │
└─────────────────────────┘
```

`↑` / `↓` move between **SERVER**, **PROVIDER** and **MODEL**, `Enter` opens the
one you are on and `Esc` (or `Ctrl+G` again) goes back. `PROVIDER` opens the
provider picker: every preset, the one in use marked with *current*, and a
search field. Typing a **full URL** switches to that endpoint, so every API in
the world is one keystroke away:

```
provider  choose the API              20 matches
search    https://api.groq.com/openai/v1
  ❯ Use this endpoint        api.groq.com/openai/v1
    Groq                     api.groq.com/openai/v1
    OpenRouter               openrouter.ai/api/v1
```

The choice is written to the config file **immediately**, the old model list is
dropped (a model id belongs to the API that published it) and the catalogue of
the new API is fetched right away. Nothing is half-switched.

### What the provider says about the model

The line under the model is not written by Veronica Code — it is what the
provider publishes about that model, taken from its own catalogue:

```
Build · ~/projects/veronica-demo · nvidia/nemotron-3-ultra-550b-a55b:free · NVIDIA: Nemotron 3 Ultra (free) · 977k ctx
```

The provider's own name for the model and its context window are shown when it
publishes them, and **nothing at all** is shown when it publishes nothing. A
description that Veronica Code made up itself would be a lie, so it never
invents one.

The model is **saved** the moment it is chosen: the model picker writes it to
the config file, adding an API saves the model that was picked for it, and a
restart brings it back. The catalogue is also read when the app starts, so the
line above is already there before the first task — quietly, without putting a
single line on the screen and without changing the model the user chose.

### The router: how a key becomes a request

Everything about "which API is this, and how do I talk to it" lives in one
module, `src/llm/router.ts`. It is pure and in-memory — no database, no cache
on disk, no state that outlives the process.

| Step | What happens |
| --- | --- |
| **Key inspection** | The prefix of the key is read **on this machine**: `nvapi-` → NVIDIA NIM, `sk-ant-` → Anthropic, `sk-or-v1-` → OpenRouter, `gsk_` → Groq, `hf_` → Hugging Face, `aiza` → Gemini, and more. The prefix table is joined with the provider presets, so the registry knows the **base URL**, the **wire format** and the **header** the credential goes into. |
| **Fallback** | A key that does not name its service is assumed to be **OpenAI-compatible** and is verified against the endpoint **you** chose: the router pings `/models` and `/v1/models` and takes the answer that carries models. A key is never sprayed across a list of hosts to see who answers — one endpoint, the one in use. If that endpoint refuses the key, the provider list opens. |
| **Parallel fetch** | The two catalogue shapes of an endpoint are asked for **at the same time**, so a provider that publishes `/v1/models` is not made to wait for a `/models` attempt to fail first. |
| **Normalisation** | `data`, `models`, `result`, `items`, a bare array, `models/<id>` names, context windows under five different names — every answer becomes the same list of model entries, so the picker never has to know who published it. |

The router never invents: a model id, a label or a context window that the
provider does not publish is simply not shown.

## 8. Command-line options

```
veronica [options]                 start the terminal UI
veronica --configure               save the configuration without starting the UI
veronica --list-models             list the models the provider offers
veronica --list-providers          list every built-in provider preset
veronica --check                   verify the configuration and the connection
veronica --install-launcher        install the macOS Spotlight launcher
veronica --remove-launcher         remove the macOS Spotlight launcher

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
      --install-launcher        write ~/Applications/Veronica Code.app (macOS)
      --remove-launcher         delete that bundle again (macOS)
      --verbose                 write a debug log to the local config directory
```

There is deliberately **no `--api-key` flag**: a key on the command line ends up
in the shell history and in the process list. Use the wizard, `/key`, or the
environment variable:

```bash
VERONICA_API_KEY='…' veronica --provider openrouter \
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
| `VERONICA_API_STYLE` | wire format: `openai`, `anthropic`, `gemini` |
| `VERONICA_AUTH_STYLE` | credential: `bearer`, `x-api-key`, `api-key`, `query` |
| `VERONICA_ALLOW_HOST` | comma-separated list of acknowledged hosts |
| `VERONICA_CONFIG_DIR` | where `config.json` and `mcp.json` live (default: the platform config directory) |
| `VERONICA_LOG_LEVEL` | `debug`, `info`, `warn`, `error` |

Precedence: **command line → environment → config file → provider default.**

The two MCP servers you add are stored next to the configuration, in
`mcp.json`, with the same owner-only permissions. `VERONICA_CONFIG_DIR` moves
both files at once — useful for a test run that must not touch your real
settings:

```bash
VERONICA_CONFIG_DIR=/tmp/veronica-test veronica --check
```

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
    modelPicker.ts      choosing and filtering a model from the provider's catalogue
    modelRef.ts         vendor/name model ids (adapted from opencode, MIT)
  agents/
    types.ts            agent/action types, the intent + plan protocol, tolerant JSON parser
    prompts.ts          one system prompt per stage (the CSS and MCP rules live here)
    orchestrator.ts     the linear state machine, the question gate and the repair loop
  context/
    repoMap.ts          the repository map the Planner reads before it plans
  languages/
    registry.ts         18 languages, their rules and their file extensions
  mcp/
    client.ts           the MCP client: JSON-RPC over stdio, filtered environment, timeouts
    config.ts           the server list in mcp.json, owner-only
    registry.ts         starting, listing and stopping the servers
  safety/
    paths.ts            workspace containment, sensitive-file refusal
    commands.ts         command allow-list
    endpoint.ts         endpoint trust
    env.ts              child-process environment filtering (the path variable keeps its spelling)
  tools/
    fsTools.ts          read, atomic write, preview
    exec.ts             shell-free process execution
    preview.ts          the local preview: finds what the project can start
  ui/
    App.tsx             the Ink application: transcript, palette, modes, approvals
    layout.ts           every band measured so the screen never scrolls
    useTerminalSize.ts  live rows/columns, so resize and minimise are safe
    skills.ts           the slash-command registry (palette + /help + dispatcher)
    skillPacks.ts       the pre-installed web / app / uiux / api / fix briefs
    userSkills.ts       loading, creating and installing the user's own skills
    logo.ts             the block wordmark and its colour ramps (rainbow and brand)
    mascot.ts           the generated mascot grid (half blocks) — do not edit by hand
    mouse.ts            the mouse parser: SGR, X10 and urxvt
    fit.ts              cutting text to a width so no band ever wraps
    providerName.ts     the real API name (preset label or endpoint host)
    theme.ts            colour palette and the Build / Asking / Talking modes
    types.ts            transcript entry and agent row types
    components/         top bar, pipeline strip, prompt card, palette, footer,
                        sidebar, output pane, model picker, provider picker,
                        approval dialog, workspace band, splash, boot screen,
                        setup wizard, mascot
  launcher/
    macApp.ts           the macOS .app bundle: Spotlight launcher, install and remove
  version.ts            the package version, read without importing the CLI
scripts/
  clean.mjs             removes dist/
  run-tests.mjs         runs the compiled test files
  postbuild.mjs         shebang + executable bit for the bin entry
  render-mascot.mjs     the PNG → half-block renderer (writes src/ui/mascot.ts)
  translate-readme.mjs  translates README.md into another language
  selftest.mjs          the live self-test against your own key and provider
  pty/                  the terminal regression: a real pty, a screen buffer, a fake provider
tests/                  node:test suites
```

### Testing

```bash
npm test
```

The suites cover the command policy, path containment and symlink escapes,
sensitive-file refusal, endpoint trust, environment filtering, the agent JSON
parser, the pipeline's forward-only transition, the provider adapters (all
three wire formats and all four credential styles), the skill registry, your
own skills, the pre-installed build briefs, the workspace rules, the three-column
welcome box, the wordmark, the model picker, the measured layout (every band
fits, even at 20×8 and during a resize) and the text fitting that keeps the
layout from wrapping.

The interface itself is verified against a real terminal, not a mock: a PTY
harness drives the built CLI against a local fake provider and asserts on the
raw byte stream. It covers the approval gate in both directions (approve writes
the file and runs the command, deny writes nothing), the `/api` flow with a
masked key, the searchable model picker (open, count, search, select, persist,
re-open), the splash at 130×40 and the narrow 40×24 layout. A separate
measurement types into the command palette and compares the rendered rows
before and after each keystroke, which is how the palette flicker was caught
and proved fixed.

### Translations

The English README is the source of truth. Translation files sit next to it:

| Language | File |
| --- | --- |
| English | [`README.md`](README.md) |
| Simplified Chinese | [`README.zh-CN.md`](README.zh-CN.md) |
| Brazilian Portuguese | [`README.pt-BR.md`](README.pt-BR.md) |
| Bengali | [`README.bn.md`](README.bn.md) |

> The three translations are **one round behind** the English file — they
> describe the release before the rainbow banner, the question gate, the
> provider picker, the repair loop and the browser MCP. The install section
> was corrected by hand, because a wrong install command is worth more than
> a round of translation. Everything else waits for the next translation run.

To add another language, use the configured model:

```bash
npm run translate-readme -- --lang zh-CN
npm run translate-readme -- --lang pt-BR --force
npm run translate-readme -- --all
```

The script splits the README at top-level headings (never inside a code fence),
translates each chunk, verifies that the number of code fences and headings did
not change, and writes the result atomically. It never prints the API key. The
known language codes live at the top of `scripts/translate-readme.mjs`.

### Why this shape

[`docs/HYBRID-NOTES.md`](docs/HYBRID-NOTES.md) records what was studied in
[opencode](https://github.com/anomalyco/opencode),
[Kimi Code](https://github.com/MoonshotAI/kimi-code) and
[DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder), which ideas
were adopted and which were deliberately left out. [`SECURITY.md`](SECURITY.md)
is the threat model behind the workspace choice, the approval gate and the
endpoint rules.

### Where everything is

The repository holds more than this file. Everything worth reading is listed
here, so nothing important stays hidden in a folder:

| File | What it is |
| --- | --- |
| [`SECURITY.md`](SECURITY.md) | the threat model: what the approval gate, the workspace rule and the endpoint trust protect against |
| [`AGENTS.md`](AGENTS.md) | how this repository is built — the file the agents of this project read first |
| [`docs/OPERATIONS.md`](docs/OPERATIONS.md) | the runbook: every failure you are likely to hit, its cause and its fix, plus the release checklist |
| [`docs/HYBRID-NOTES.md`](docs/HYBRID-NOTES.md) | what we took from the open-source agents, round by round, and what we left out |
| [`docs/COMPARATIVE-ANALYSIS.md`](docs/COMPARATIVE-ANALYSIS.md) | where this tool stands against the others people actually use |
| [`docs/OPENCODE-NOTES.md`](docs/OPENCODE-NOTES.md) | the first research round: opencode, Codex and Claude Code |
| [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) | the licences of everything that is not ours |
| [`install.sh`](install.sh) | the installer — `./install.sh` or `./install.sh --check` |
| [`completions/`](completions) | shell completions for `bash` and `fish` (`completions/veronica.bash`, `completions/veronica.fish`) |
| [`skills/`](skills) | the pre-installed build briefs, generated from the code — never edited by hand |
| [`assets/`](assets) | the logo |

To install the completions yourself:

```bash
# bash
cp completions/veronica.bash ~/.local/share/bash-completion/completions/veronica
# fish
cp completions/veronica.fish ~/.config/fish/completions/veronica.fish
```

### The interactive smoke test

The unit tests cannot press keys. On macOS or Linux with `expect` installed,
this drives the built UI in a real pseudo-terminal:

```bash
npm run build
work=$(mktemp -d)
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" launch
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" skip
expect scripts/smoke-tui.exp "$work" "$PWD/dist/src/index.js" typed "$work/project"
```

It proves that a launch without `--workspace` opens straight on the welcome box
— with the folder shown in the prompt card and no question asked — that
`/workspace <path>` switches the folder on the screen, that `--workspace` goes
straight to the prompt, and that `ctrl+c` exits cleanly.

### The PTY regression

The regression is the part of the test suite that needs a real terminal. It
starts the built CLI on a pseudo-terminal, reads the screen through a small
ANSI buffer and sends the keys — the mouse reports included — the way a
terminal sends them:

```bash
npm run pty:regression
```

It proves the things that could only be seen on a screen:

- the **rainbow wordmark** is drawn when the app starts;
- the **wheel scrolls the conversation** in both encodings (X10, the one macOS
  Terminal.app sends, and SGR), reaches the top of the transcript and follows
  the newest line again;
- a **bare `/` opens the palette** and never prints `unknown command`;
- **`/api <url>`** switches the API, shows the new endpoint, reads the **new**
  catalogue and saves the choice;
- **`ctrl+g` focuses the sidebar** and the **provider picker** opens from it;
- **`/mcp`** answers even when no server is configured;
- a **build request asks one question** and the answer reaches the planner;
- **`/run`** starts the project, prints the address, and **`/stop`** ends it.

The fake provider lives in `scripts/pty/` next to the harness, so the whole
suite runs without a network and without a key.

### The live self-test

Unit tests prove the logic; the self-test proves **your** setup:

```bash
npm run selftest
```

It reads the stored configuration (the key stays hidden), checks the endpoint
trust, fetches the model catalogue, asks the model one question, and then runs
the **whole four-agent pipeline** in a throwaway temporary directory — including
the approval gate and the file the Coder proposes. It prints `passed/total
checks passed` and exits non-zero if anything is broken.

### Continuous integration

Every push and every pull request runs the same three jobs, on **Node.js 20**
(the oldest version the project supports):

| Job | What it runs |
| --- | --- |
| `Test (ubuntu-latest)` | `npm ci`, `npm run typecheck`, `npm test`, then the CLI smoke test (`--version`, `--help`) |
| `Test (macos-latest)` | the same |
| `Test (windows-latest)` | the same — and this is the job that keeps the Windows paths honest |

The Windows job is not decoration: it caught the child-process environment
losing its `Path` variable, which broke every command the Executor ran on
Windows. That is why the fix is in `src/safety/env.ts` and not in a comment.

The **release** workflow is separate and manual. It tests, packages the npm
tarball, builds the platform bundles, publishes to npm **only if an npm token
is configured**, and creates the GitHub release with the checksums. Nothing
is published without a token in the repository secrets — and, as of today, the
npm package does not exist yet.

---

## 11. Cheat sheet

### 11.1 The tasks you will actually do

| I want to… | Do this |
| --- | --- |
| Install it globally | `./install.sh` — the npm package is not published yet |
| Install it from this repository | `npm install && npm run setup` |
| Start the UI | `veronica` |
| Start it from Spotlight (macOS) | `veronica --install-launcher` — then type `veronica` in Spotlight and press enter |
| Add the API key (the easy way) | `/api` inside the TUI → paste the key → the model is picked for you |
| Open the full setup wizard | `/setup` inside the TUI |
| Change the model | `/model` opens the picker (search + enter), `/model <id>` sets it directly, `/use <n>` picks the nth model |
| Ask a question without touching your files | just type it — the Planner answers and the Coder never starts |
| Ask for something to be built | "make a BMW website in this folder" — the Planner asks **one** question first, then the full pipeline runs and every write asks for approval |
| Change the provider without a command | `Ctrl+G` focuses the sidebar → `↑`/`↓` to **PROVIDER** → `Enter` opens the picker → type a URL for any endpoint |
| Let the agent look at the page it built | `/mcp add browser npx -y @playwright/mcp@latest` — every browser call still asks for approval |
| Make sure the whole thing works | `npm run selftest` |
| Check only the configuration and the connection | `veronica --check` |
| Switch to another provider | `veronica --provider anthropic --base-url https://api.anthropic.com/v1 --api-style anthropic --auth-style x-api-key --configure` |
| Switch to another API while the app is open | `/api https://api.groq.com/openai/v1` — the key is asked for, the new catalogue is read and the choice is saved |
| Store a key | `VERONICA_API_KEY='…' veronica --provider openrouter --configure`, or `/api` inside the TUI |
| See which models exist | `veronica --list-models`, or `/models` to search the catalogue in the TUI |
| See which providers exist | `veronica --list-providers`, or `/providers` |
| Write a skill of your own | `/skill new deploy` → edit the file → run `/deploy` |
| Download a skill | `/skill install https://example.com/skill.md` → run it by name |
| Plan without changing anything | `/plan add a health endpoint` (or `Shift+Tab` → **Talking**) |
| Ask a question without tools | `/ask how does the retry work?` |
| Review the workspace | `/review` |
| Run the project locally | `/run` — it prints the address, `/stop` ends it |
| Run the project's tests | `/test` — it asks for approval first |
| Inspect the workspace | `/files`, `/read src/config.ts`, `/diff`, `/git status` |
| Read a file to the model | the agents do it themselves; the Planner looks before it plans |
| Scroll back through the conversation | the mouse wheel, or `↑` / `↓` with an empty prompt |
| Cancel a running pipeline | `Ctrl+C` |
| Leave | `/quit`, or `Ctrl+C` twice |

### 11.2 The commands that matter

| Command | What it does |
| --- | --- |
| `npm run build` | clean → `tsc` → `dist/` |
| `npm test` | build + the unit suites |
| `npm run pty:regression` | build + the terminal regression (banner, wheel, palette, API switch, sidebar, `/mcp`, `/run`) |
| `npm run selftest` | build + a live test against your stored key and provider |
| `npm run typecheck` | types only, no emit |
| `npm run setup` | build + `npm link` → `veronica` on your `PATH` |
| `node dist/src/index.js --check` | configuration + endpoint trust + connection |
| `node scripts/render-mascot.mjs assets/veronica-mascot.png 10` | re-render the mascot into `src/ui/mascot.ts` |
| `veronica --install-launcher` | add "Veronica Code" to Spotlight (macOS) |

### 11.3 The code that matters

| File | Why it matters |
| --- | --- |
| `src/agents/orchestrator.ts` | The heart. `PIPELINE` is the order, `canTransitionTo` makes it forward-only, `runAgent` is the bounded tool loop, and `writeFile` / `runShellCommand` are the only places that touch the machine — both call the gate first. |
| `src/agents/types.ts` | `parseAgentTurn` — the tolerant parser that understands what a model actually replies with. |
| `src/agents/prompts.ts` | One system prompt per stage; this is where each agent's allowed tools are defined. |
| `src/safety/paths.ts` | Workspace containment and the sensitive-file refusal. Nothing outside the workspace can be read or written. |
| `src/safety/commands.ts` | The command allow-list. A command that is not on it never reaches the approval prompt. |
| `src/safety/endpoint.ts` | Endpoint trust — the key only goes to a known host, a loopback, or one you acknowledged. |
| `src/safety/env.ts` | The small environment allow-list handed to child processes, so the key is never inherited. |
| `src/llm/client.ts` | Timeout, retry with backoff, redirect refusal and the `/v1` fallback. |
| `src/llm/providers.ts` | The three wire formats × four credential styles. This is what makes "any API" work. |
| `src/config.ts` | Provider presets, the precedence rules and the `0600` config file. |
| `src/ui/App.tsx` | The single input owner of the TUI; the layout is measured before it is drawn. |
| `src/ui/skills.ts` | One registry that feeds the palette, `/help` and the dispatcher — a new command goes in one place. |
| `src/ui/userSkills.ts` | Your own skills: loading, creating, installing and removing them safely. |
| `src/ui/logo.ts` | The block wordmark and its colour ramps — the rainbow of the banner and the brand ramp. |
| `src/ui/components/BootScreen.tsx` | The startup banner: the rainbow wordmark, the tagline and the version. |
| `src/ui/components/ProviderPicker.tsx` | The provider picker — every preset plus any endpoint you type. |
| `src/mcp/client.ts` | The MCP client: JSON-RPC over stdio, a filtered environment, a timeout on every request. |
| `src/mcp/config.ts` | The MCP server list in `mcp.json`, written with owner-only permissions. |
| `src/llm/modelPicker.ts` | Choosing the model for you when the key arrives. |
| `src/ui/components/ApprovalModal.tsx` | The approval dialog; `approvalModalRows()` keeps it inside the screen. |
| `src/tools/exec.ts` | Shell-free execution: the command is spawned directly, so chaining and redirection do not exist. |
| `src/tools/preview.ts` | The local preview — it finds what the project can start and serves it on a real address. |
| `src/tools/fsTools.ts` | Atomic writes (temp file + rename). |
| `src/ui/mouse.ts` | The mouse parser — SGR, X10 and urxvt, including a report that arrives in two pieces. |
| `src/ui/providerName.ts` | The name of an API follows its endpoint, so the interface cannot show the wrong one. |
| `scripts/selftest.mjs` | The live self-test — it proves your key, your provider and the whole pipeline work. |
| `scripts/pty/regression.py` | The terminal regression — the rainbow banner, the wheel, the palette, the API switch, the sidebar, `/mcp` and `/run`, in a real pty. |

### 11.4 The rules the code never breaks

1. The pipeline is **forward-only**: Planner → Coder → Reviewer → Executor, no
   backward transition, and a failure stops the run with a reason.
2. **Only the Coder writes files. Only the Executor runs commands.** The other
   two stages are read-only — the one exception is the Executor's repair pass,
   where it may write the file that fixes a command it just broke.
3. **Nothing is written or run without an explicit `y`.** A denied proposal does
   not break the run — the agent is told it was denied and continues. An MCP
   tool call is a proposal too.
4. **Every path stays inside the workspace**, and sensitive files (`.env`,
   `*.pem`, `*.key`, `.ssh/`, `.aws/`) are never read, written or shown.
5. **The key never reaches a log, a child process or an unacknowledged host**,
   and it is never printed back to you.
6. **Only a build request runs the Coder.** The Planner decides the intent in
   its first turn; a question or a greeting is answered by the Planner and the
   remaining stages are marked *skipped* — they are never silently skipped by
   anything else.
7. **A build request is asked about first.** The Planner asks one question and
   waits for the answer, so nothing is built on a guess.

### 11.5 The loop, in code

The approval gate — the reason the tool is safe to run:

```ts
// src/agents/orchestrator.ts
this.emitEvent({type: 'approval', request});
const approved = await this.gate.request(request);   // the human says yes or no
this.emitEvent({type: 'approval-resolved', request, approved});
if (!approved) return 'DENIED: the user declined this change. Continue without it.';
```

The linear pipeline:

```ts
// src/agents/orchestrator.ts
for (const agent of PIPELINE) {
  if (!this.canTransitionTo(agent)) {
    throw new Error(`Illegal pipeline transition: ${String(this.currentAgent)} → ${agent}`);
  }
  this.emitEvent({type: 'phase', agent, status: 'started'});
  // … run the stage, then hand its result to the next one
}
```

### 11.6 When something goes wrong

| Symptom | Fix |
| --- | --- |
| "the endpoint is not trusted" | `veronica --allow-host <host>` or `/allowhost <host>` |
| "no model catalogue" | the provider has no `/models` endpoint — set the id with `/model <id>` |
| 404 on the first call | the client already retries with `/v1`; if it still fails, check the URL |
| 401 / 403 | wrong key for that endpoint — replace it with `/api` |
| the approval dialog is not visible | resize the terminal: the layout is measured, not guessed |
| the model seems to loop | every stage has a turn budget; the stage stops and reports what it found |
| a command is refused | it is not on the allow-list — run it yourself |
| a file is refused | it is outside the workspace or it is a sensitive file |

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
