# Hybrid notes — what we learned from opencode, Kimi Code and DeepSeek Coder

This round asked for one thing: study the open-source terminal agents, keep the
ideas that make them good, and leave out the parts that would make Veronica
Code slower, less safe or harder to maintain.

The three references:

| Project | What it really is | License |
| --- | --- | --- |
| [opencode](https://github.com/anomalyco/opencode) | client/server coding agent; TypeScript core, SolidJS TUI, optional Rust CLI | MIT |
| [Kimi Code](https://github.com/MoonshotAI/kimi-code) | single-binary TypeScript TUI with sessions, subagents, plugins, MCP and ACP | MIT |
| [DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder) | code models (1B–33B) trained on repo-level context and fill-in-the-middle | MIT (code) |

## What each one is good at

### opencode

- **The TUI is a first-class client, not a log printer.** The layout is measured,
  the palette is fast, and every key has one owner.
- **Provider-neutral.** One adapter layer, any OpenAI-compatible endpoint, local
  models included.
- **Sessions and sharing.** Work survives a restart and can be handed to another
  person.
- **Reference for model ids.** Vendor/name parsing, catalogue filtering and
  default-model selection (already adapted in `src/llm/modelRef.ts`).

### Kimi Code

- **Startup speed.** A single binary and a TUI that is ready immediately.
- **Sessions as a first-class object.** `/sessions`, resume, fork.
- **Subagents in isolated context.** The main conversation stays clean while a
  focused worker reads a large subtree.
- **Skills and MCP with a visible trust level.** Installing a plugin is a
  security decision, so the UI says what it is about to trust.
- **Hooks.** Local commands at lifecycle points for audit, notifications and
  guardrails.

### DeepSeek Coder

- **Repository-level context beats file-level context.** The model was trained
  on dependent files concatenated in dependency order.
- **Fill-in-the-middle** for completion inside an existing file.
- **A wide language list** — HTML, CSS, JavaScript, TypeScript, Rust, Markdown,
  SQL and dozens more.

## What this round adopted

| Idea | Where it lives now | Why |
| --- | --- | --- |
| Measured screen layout | `src/ui/layout.ts` | A terminal cannot scroll a floating prompt back into view. Every band is counted before it is drawn. |
| Live terminal size | `src/ui/useTerminalSize.ts` | Minimising or resizing used to keep the old row count, which pushed the prompt off-screen. |
| Workspace as a first-class choice | `/workspace`, `--workspace` | The agent must know which folder it may touch, and the user must see it in the prompt card. (Round fourteen removed the picker: the launch folder is the choice.) |
| Explicit file visibility | absolute write paths, sidebar FILES list, final change list | "It says it wrote a file" is not proof. The path and the byte count are printed. |
| Project instruction file | `AGENTS.md`, `VERONICA.md`, `.veronica/instructions.md` | The opencode/Claude Code convention: the repository teaches the agent how it is built. |
| `@file` mentions | `Orchestrator.expandMentions` | Repo-level context without making the user paste a file. Bounded to five files. |
| Pre-installed build skills | `src/ui/skillPacks.ts` | `/web`, `/app`, `/uiux`, `/integrate`, `/fix`, `/init` ship with the tool. |
| Local, verified skills | `src/ui/userSkills.ts` | Markdown/JSON, TLS-only downloads, size limit, name sanitising — Kimi's trust idea, kept small. |
| Budgeted planner turn | `Orchestrator` | The intent gate has a shorter timeout and one retry, so a dead provider fails fast. |
| Repository map | `src/context/repoMap.ts` | DeepSeek Coder's repo-level context: the Planner sees the tree, the file count and the mix of languages before it plans. |
| Language registry | `src/languages/registry.ts` | 18 languages with their rules and file extensions; the prompt carries the rules, the repo map carries the project. |
| Plan as a checklist | `src/ui/components/Sidebar.tsx` | The plan is a document, not a string: the sidebar shows every step and marks the ones whose file exists. |
| Options instead of guesses | `Orchestrator` choice gate | When several paths are sensible, the Planner asks. The first option is pre-selected, the answer goes back into the conversation. |
| One "no" is enough | `Orchestrator.deniedPaths` | A declined file or command is never proposed again; a model that insists stops the stage instead of reopening the dialog. |
| Wrapped, never cut | `src/ui/transcript.ts` | A wide line used to lose its beginning — the part that carries the meaning. Long lines wrap now. |

## Round five — what the screen showed

The fifth round started with three screenshots of the real application instead
of a description of it. What the screen showed was worth more than a page of
notes, so the changes below came from watching the interface, not from reading
a repository.

| What the screen showed | The fix | Where it lives now |
| --- | --- | --- |
| The wheel did nothing in macOS Terminal.app | The terminal sends the old **X10** encoding there, not SGR. All three encodings are parsed now, a report that arrives in two pieces is put back together, and the raw bytes never reach the prompt. | `src/ui/mouse.ts` |
| The interface kept saying **OpenRouter** after another API was chosen | The **endpoint** decides the name now, not the stored provider id, and the old catalogue is dropped and refetched when the endpoint changes. | `src/ui/providerName.ts`, `src/ui/App.tsx` |
| The new API was not remembered after a restart | The settings were written before the change was applied, so the *old* values ended up on disk. The write is synchronous now. | `src/ui/App.tsx` (`settingsRef`) |
| `/` alone printed `unknown command` four times | A bare slash is the way the palette is opened — it is not a mistake and never was. | `src/ui/skills.ts`, `src/ui/App.tsx` |
| The agents could not start the site | "Run the project" is a first-class command now: the project is detected, the approval gate still stands in front of it, and the address is printed. | `src/tools/preview.ts`, `/run`, `/stop` |
| The command list could not be trusted | Every registered skill is executed by a test — all of them, with a real argument — and a skill that says nothing is a failure. | `tests/allSkills.test.ts` |
| The terminal could not be checked | The regression now drives the built app on a pseudo-terminal and reads the screen through an ANSI buffer. | `scripts/pty/` |

### The idea behind the local preview

opencode and Kimi Code both treat "run the app" as a normal part of the loop.
We took the idea, not the machinery: the command comes from the **project
itself** (`package.json`, `Cargo.toml`, `go.mod`, `manage.py`, `index.html`),
never from a model, and it only runs after the user approved it in the same
dialog every other command uses. A plain website is served by a small built-in
server, so no dependency and no install is needed — and the server never
leaves the workspace and never hands out a credential file.

### The idea behind the endpoint-decides-the-name rule

Provider-neutral only means something if the interface tells the truth about
which API is in use. The stored provider id is an implementation detail; the
endpoint is the fact. So the name is derived from the endpoint, the catalogue
is refetched from it, and a switch is written to disk before it is announced.

## Round six — the rainbow, the question, the repair and the browser

The sixth round came as a list of complaints about the real application. Each
one turned into a rule that the code now keeps.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| The big **VERONICA CODE** wordmark was gone, and it has to be **rainbow** | The startup banner draws the block wordmark in the full spectrum — one hue per column of the art — and adapts to the terminal width. | `src/ui/logo.ts`, `src/ui/components/BootScreen.tsx` |
| "Make an app" must **ask first** | A new `confirm` intent: the Planner asks one question, the answer goes back into its own conversation, and only then is the plan made. A question costs one model call; a build costs a question first. | `src/agents/types.ts`, `src/agents/orchestrator.ts`, `src/agents/prompts.ts` |
| The generated site must carry **real CSS** | A shared `STYLE_RULES` block for the Planner and the Coder: a stylesheet of its own, `:root` custom properties, grid/flex, `clamp()`, a mobile breakpoint, `:hover` / `:focus-visible` / `:disabled`, `prefers-color-scheme` and `prefers-reduced-motion`. | `src/agents/prompts.ts`, `src/ui/skillPacks.ts` |
| The **provider** in the sidebar was a fixed label | The sidebar became a control panel: `Ctrl+G` focuses it, `↑`/`↓` move between SERVER, PROVIDER and MODEL, `Enter` opens. The provider picker lists every preset and turns a typed URL into an endpoint. | `src/ui/components/Sidebar.tsx`, `src/ui/components/ProviderPicker.tsx` |
| "Wherever there is an error, **fix it and run it again**" | The self-healing loop lives inside the Executor: a failed command becomes a repair pass, the Executor may write the file that fixes the cause (still behind the gate) and runs the command again — up to three times. The pipeline stays linear. | `src/agents/orchestrator.ts` |
| "Add a **browser MCP** so the agent can use a browser" | A small MCP client (JSON-RPC over stdio, filtered environment, timeouts), a `mcp.json` with owner-only permissions, an `mcp_call` action and a `/mcp` skill. **Every** tool call is approved by the user. | `src/mcp/`, `src/agents/orchestrator.ts`, `/mcp` |

### The idea behind the self-healing loop

opencode and Kimi Code both let the agent keep working until the task is done.
The temptation is to make the pipeline cyclic — send the failure back to the
Coder. We did not: the pipeline is still strictly forward-only, and the repair
happens **inside** the Executor stage. The difference matters, because a
backward transition would give the Reviewer and the Planner new powers they do
not have today. The repair pass has exactly one extra power — it may write the
file that fixes the command it just ran — and that power is gone as soon as the
command passes.

### The idea behind the MCP client

Kimi Code's MCP integration was the reference, but its permission model is the
part worth copying: a server is something the **user** chose, and every call is
shown before it happens. So the browser is not a built-in feature — it is one
more server in `mcp.json`, and the terminal asks before the agent drives it.
The client is deliberately small: stdio, newline-delimited JSON, a filtered
environment, a timeout on every request and a kill when the session ends.

## Round seven — the prompt bar, the modes, the model note and the frozen wordmark

The seventh round was a screen-by-screen list of what was wrong with the
interface. Every line of it became a rule the code now keeps.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| The white blinking block must be there **from the very start**, and the prompt bar must be optimised | The caret is drawn in front of the placeholder from the first frame and blinks every 530 ms. It never disappears — when it is "off" it is a dim block, so the user always sees where the typing goes. | `src/ui/components/PromptCard.tsx`, `src/ui/App.tsx` |
| The modes should read **Build / Asking / Talking** | The names changed; the behaviour behind them did not. The ids (`build`, `ask`, `plan`) are still the same. | `src/ui/theme.ts` |
| "Why is a file being created on my laptop?" | Nothing is created: the tool is installed with `npm link` and answers to exactly one name — `veronica` — so there is never a second command to remember; the old desktop launcher is gone. | `package.json`, `install.sh` |
| The **model must be saved** when an API is added | The model picker writes the model to the config file, adding an API saves the model picked for it, and a restart brings it back. Re-adding the same endpoint no longer replaces the model the user chose. | `src/ui/App.tsx`, `src/ui/providerSwitch.ts` |
| The provider name was written where it should not be, and the line above the model should say what the **provider publishes** about it | The splash shows the model and the provider's own description of it — its name and its context window — and **nothing** when the provider publishes nothing. The catalogue is read at startup, so the line is there before the first task. | `src/ui/modelDetail.ts`, `src/ui/components/Splash.tsx` |
| The big **VERONICA CODE** must never change again | The block art is frozen: a test compares it row by row, so a change to one block of the art fails the build. | `tests/round7.test.ts` |
| The credit under the wordmark | `by Av Ecosystem .. BABE AI`, written exactly as it was given, under the wordmark on the splash and on the startup banner. | `src/ui/theme.ts` |

### The idea behind the model note

A model catalogue carries more than an id. OpenRouter publishes a name and a
context window for every model, and other providers publish their own kind of
description. Showing that description is honest: it is the provider's own
sentence about its own model. Writing one ourselves would be a guess wearing
the clothes of a fact — so the interface shows what the provider published and
**nothing at all** when it published nothing. The label is skipped when it
only repeats the id, because "the model is the model" is not information.

## Round nine — the key knows its API, and the header says its name

The ninth round came from a screenshot: the user had added an API from another
provider, and the app still showed another API's models, another API's name in
the header and another API's name under the prompt. The catalogue was never
wrong — the app simply had no idea **which** API the key belonged to, so it
kept talking to the one that was configured before.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "The models of the API I added must show up" | The catalogue is always read from the API that is configured **right now**, and the list of the old API is dropped the moment the endpoint changes — so another API's models can never stay on the screen. | `src/ui/App.tsx` |
| "The app should detect which API the key belongs to" | The prefix of a key is read **on this machine**: `nvapi-` is NVIDIA NIM, `sk-or-v1-` is OpenRouter, `sk-ant-` is Anthropic, `hf_` is Hugging Face. The app switches to that API and says so. | `src/llm/keyVendor.ts` |
| "I want to choose the API myself" | `Ctrl+G` opens the provider list while the key is being typed — the key that was already pasted is kept. A key the API refuses leads straight back to that list. | `src/ui/App.tsx`, `src/ui/skills.ts` |
| "The header says OpenRouter although I never applied OpenRouter" | The name of the API is decided by the **endpoint**, not by the stored provider id, and the prompt card shows the API **before** the model, so the name is never trimmed away. | `src/ui/providerName.ts`, `src/ui/components/PromptCard.tsx` |
| "The header should carry the multicolour wordmark, at a medium size" | The header writes `▌ VERONICA CODE` in the rainbow of the banner, one colour per letter, at the size of the header. The big block art of the splash stays exactly as it is — it is frozen. | `src/ui/components/TopBar.tsx`, `src/ui/logo.ts` |
| "There are many free APIs" | Seven more presets were added — Chutes AI, SambaNova, DeepInfra, Kimi (Moonshot), Zhipu GLM, Nebius AI Studio and MiniMax — but only after their endpoint answered a probe. Presets whose endpoint is behind a bot check were left out; they still work through `/api <url>`. | `src/config.ts`, `src/safety/endpoint.ts` |

### The idea behind reading the API out of the key

A key is a credential, and a credential should not be sprayed around. The
classic way to "detect" a provider is to try the key against a dozen hosts and
see who answers — which turns one paste into a dozen outbound requests with a
secret in them, and tells every provider on the list that the key is being
tried somewhere else.

Most providers put their own name into the key they issue, so the question
"which API is this?" has a local answer. Reading the prefix is free, silent and
private: no request leaves the machine, and the key is still only ever sent to
the one host the user chose.

The prefix is not always enough. A plain `sk-…` is used by many providers, and
guessing between them would be a lie dressed up as a convenience — so the app
asks instead. It is the rule the whole project already follows: when the app
does not know, it asks; it never invents.

### The harness learned something too

The rainbow wordmark broke the terminal regression in an instructive way: every
letter of the header now carries its own colour code, so the name is no longer
a plain run of text in the raw stream and the check that looked for
"VERONICA CODE" could not find it. The fix was not to weaken the check but to
teach the harness what a coloured wordmark looks like — and, on the way, to
teach the screen buffer to keep an escape sequence that was cut in half by the
read that delivered it. A test harness that lies about the screen is worse than
no test at all.

## Round ten — the workspace belongs to the user, and the CI learned to be quiet

The tenth round was a complaint, not a feature request: the assistant kept
opening and recreating a folder on the user's Desktop, and the user asked for
that to stop — the work stays inside the device, and the CLI is reinstalled and
the repository brought up to date on GitHub.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "Why do you keep taking a folder to my Desktop?" | The workspace is **the user's choice**. `veronica` without `--workspace` opens in the folder it was started in, never a path of its own, and the only Desktop reference in the whole repository (a README example) is gone. | `src/ui/skills.ts`, `README.md` |
| "When files are needed, use the 1-2 approval option" | The approval dialog now names **every** folder the write would create, not only the file. A write to `src/app/main.ts` in an empty workspace creates `src/app` — the dialog says so before you press `y`. | `src/safety/paths.ts`, `src/agents/orchestrator.ts`, `src/ui/App.tsx` |
| "Install the CLI again" | The package is rebuilt and linked again, so the global `veronica` is the current build. | `npm run setup` |
| "Update GitHub properly so this does not happen again" | The workflow uses the current actions (`checkout@v7`, `setup-node@v7` — no more forced Node 20 runtime), gives every job a timeout, and cancels a superseded run instead of letting two of them finish. | `.github/workflows/ci.yml` |

### The rule that came out of it

The app was never the problem here. It has always refused a missing workspace,
always asked before it creates a folder, and always contained every write
inside the chosen folder. The folder on the Desktop was created by the
assistant running the tool — the same hands, not the same code.

That is worth writing down, because it is the kind of rule a tool cannot
enforce on its own: **an assistant that works on a user's machine works on
their disk.** A folder that appears in `~/Desktop` is not a harmless side
effect — it is a change to the user's computer that nobody asked for. The
repair is a habit, not a patch: use the folder the user named, or the folder
the user named (or the folder they launched the app in), and never a
convenient path of your own.

### A cancelled CI job is not a failing test

The macOS job of the round-nine run sat in the GitHub queue for fifteen
minutes and was then cancelled — with **no step ever executed**, which is a
different thing from a test that fails. The culprit was the way it was
watched: `gh run watch` cancels the run when it is interrupted, and the watch
was interrupted by its own timeout. The honest lesson is that a cancelled job
says nothing about the code, and that a watcher which can cancel what it
watches should not be left in a pipeline that gets killed.

## Round eleven — the router, and the endpoint you chose

The eleventh round was a specification rather than a complaint: implement a
**dynamic, provider-agnostic LLM router** inside the CLI. A registry that maps
key prefixes to provider base URLs and headers, a fallback for keys that name
nothing, an asynchronous parallel model fetch with normalised output, and the
models handed to the user for selection. Strictly in-memory — no database.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "Registry mapping known API key prefixes to base URLs and headers" | One table that joins the prefix list with the provider presets, so a route carries the **base URL**, the **wire format** and the **header** the credential goes into. The prefix is read on this machine; nothing is sent to find out. | `src/llm/router.ts`, `src/llm/keyVendor.ts` |
| "Unknown prefix ⇒ assume OpenAI-compatible and ping `/v1/models`" | A key that names nothing is verified against **the endpoint the user chose** — `/models` and `/v1/models`, both asked at once. The key is never sprayed across a list of hosts to see who answers. If the endpoint refuses it, the provider list opens. | `src/llm/router.ts`, `src/ui/App.tsx` |
| "Async, parallel requests, normalised into model ids" | `Promise.any` over the catalogue candidates, with the response read through one normaliser: `data`, `models`, `result`, `items`, a bare array, `models/<id>` names, context windows under five different names. Gemini's embedding-only models are filtered out. | `src/llm/router.ts`, `src/llm/client.ts` |
| "Present the models so the user can select one" | The picker receives one list of model entries, whatever shape the provider published. A model id, label or context window the provider does not publish is simply not shown. | `src/ui/App.tsx` |

### The idea behind verifying instead of guessing

The spec said "assume it is OpenAI-compatible and ping the standard endpoint".
Taken literally, that turns one pasted key into a shotgun: try a dozen hosts
until one answers and tell the user who it was. That is exactly the behaviour
round nine removed, and it would send a credential to hosts the user never
chose.

The router keeps the useful half of the idea and drops the dangerous half. A
key that does not name its service is indeed treated as OpenAI-compatible — but
it is verified against **one** endpoint, the one in use, and the request asks
for the catalogue rather than a completion. The parallelism moved *inside* the
endpoint: `/models` and `/v1/models` are two shapes of the same host, so both
can be asked at once without a second host ever being contacted.

The result is the same in the screen: the user pastes a key, the app verifies
it, and the models of the API they are actually talking to appear. The
difference is that the user's credential never leaves the endpoint they chose.

### The registry is one table, not two

The prefixes lived in `keyVendor.ts` and the endpoints in `config.ts`, and
keeping the two in step by hand was a bug waiting to happen. The router joins
them once, at import time, and the tests walk the joined table and check that
every prefix has an `https` base URL and a credential header. A prefix added
without a preset is a test failure, not a silent dead end at runtime.

### The macOS job was not failing — it was waiting

Two rounds in a row the macOS job of a finished run showed up as *cancelled*.
The details said why: `runner_name` empty, `steps` empty, and exactly **15
minutes and one second** between the queue time and the cancellation. No test
had ever run. A test that fails leaves a log; this left nothing at all.

The cause was the image, not the code. `macos-latest` had just moved to the
newest arm64 image (macOS 26), and that pool was the one that sat in the
queue — while the older `macos-15` image got a runner **in the same second**
the job was queued. The workflow now pins `macos-15`, and a test reads the
matrix and fails if the image ever floats back to `macos-latest`.

Pinning a runner image is good practice on its own — GitHub's own migration
notes recommend it, because `-latest` moves under your feet — but here it also
turned a recurring red cross into a green one without touching a line of the
application.

## Round twelve — the welcome box, the mascot and the Spotlight launcher

The twelfth round came with a picture, not a complaint: the welcome screen
should look like the ones the other coding CLIs use — a bordered box with the
mascot standing at the side of it, a slash mark in the middle, the big
`VERONICA CODE` wordmark below that slash, and the small facts — the API, the
model, the mode — inside the box. The header stays above, the prompt below.
And the tool should be findable: type `veronica` into Spotlight, press enter,
the big splash appears.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "A box like the other CLIs, with the mascot at the side" | A rounded frame whose contents are **planned before they are drawn**: `splashPlan()` decides the wordmark form, whether the mascot fits, and which extras survive, and `splashRows()` returns the exact number of rows the box takes. The caller reserves that many rows, so the splash can never push the prompt card off the screen. | `src/ui/components/Splash.tsx` |
| "The slash in the middle, the big name below it" | The slash sits in its own centred row with a gap under it; the wordmark is centred **by hand**, because Ink measures the block-art rows as a group and `alignItems="center"` leaves them off-centre. The wordmark itself is the frozen art — the shape never changed, only its place. | `src/ui/components/Splash.tsx`, `src/ui/logo.ts` |
| "The API, the model and the mode inside the box" | One faint line at the bottom of the box: `API …  ·  Model …  ·  Mode …`. It is cut to fit — the model gives way first, then the API, then the mode — so the line never wraps. Below it the provider's own note about the model, then the credit. | `src/ui/App.tsx`, `src/ui/components/Splash.tsx` |
| "The mascot at the side of the box" | The PNG is **never decoded at runtime**. A committed script reduces it to half blocks (one cell, two pixels: the top one in the foreground colour, the bottom one in the background colour) and writes a small generated grid. The 2.3 MB PNG stays out of the npm package. | `scripts/render-mascot.mjs`, `src/ui/mascot.ts`, `src/ui/components/Mascot.tsx` |
| "Type `veronica` in Spotlight and the splash appears" | An opt-in `.app` bundle in `~/Applications` that calls the installed `veronica` from Terminal. It holds **no key and no configuration**, and `--remove-launcher` takes it away again. | `src/launcher/macApp.ts`, `src/cli.ts` |

### The idea behind a plan, not a drawing

The first version of the box drew everything and hoped it fitted. That is how
the prompt card ends up half off the bottom of the screen on a short terminal.

So the splash is planned first. `splashPlan(width, height, hasNote)` walks
through the possibilities — mascot first, then the wordmark form (wide,
stacked, plain), then the extras (note, credit, information line, slash) — and
returns the first combination that fits both the width and the height it was
given. `splashRows()` is that answer, and the layout reserves exactly that
many rows. A unit test renders the splash at twelve different sizes and
checks that the rows drawn are the rows reserved, and that no line is longer
than the terminal is wide.

The order of sacrifice is deliberate: the **mascot goes first** because it is
the tallest part, and the frozen wordmark goes **last**, because it was frozen
for good.

### The idea behind half blocks

A terminal cannot show a PNG. It can show a character cell with a colour in
the foreground and another in the background — and that is exactly one
character cell per two vertical pixels, which is what `▀` and `▄` are for.

So the artwork is reduced once, by a script, into a grid of `▀`, `▄` and
spaces with two hex colours per cell. The runtime just prints the grid.

Doing it at build time instead of at startup is not only faster: the PNG is
2.3 MB, and a runtime decoder would have to be shipped to every user to draw
a picture that is 156 cells wide.

The script is also where the first real bug of this round lived. The region
that holds the artwork was computed once in **global** coordinates and once in
**relative** coordinates, and the two were compared — so the bottom rows read
past the end of the image and produced `#NANNANNAN` colours. The unit test
now checks every colour of every cell against `#RRGGBB`, and a second test
re-renders the committed PNG and compares the output with the committed
`src/ui/mascot.ts` byte for byte. The picture cannot drift away from the code
without a test failing.

### The idea behind the launcher

The launcher is **opt-in**. Nothing is written to the user's machine until
`--install-launcher` is run, and the flag is macOS-only — on Linux and
Windows it prints a message and exits cleanly.

The bundle is deliberately thin: an `Info.plist`, one executable script and
one AppleScript. The script calls `osascript`, and the paths are passed
through `quoted form of`, so a workspace path with a space or a quote in it
cannot break the command. **No credential is ever written into the bundle** —
it only calls the `veronica` the user already installed, which reads the key
from the platform config directory with owner-only permissions, exactly as
before.

### What this round deliberately did not take

The screenshot that came with the request was a **reference, not a
specification**. None of it was implemented: no tabs, no bottom toolbar, no
session list, no diff viewer, no permission prompts in the Claude layout. The
round took one thing from it — the shape of the welcome box — and built the
rest from what Veronica Code already had.

## Round thirteen — the question below the banner

> Superseded by round fourteen: the question is gone. It is kept here because
> the band it became is still the model every measured band in the app follows.

The thirteenth round came with a screenshot and a voice note. The screenshot
showed two Terminal windows: one that had been started from Spotlight and
stopped at **"Where should I work?"**, and one that showed the welcome box
after the user had typed a message. The voice note said the picture belonged on
the **right side**, the mascot had to be **inside a box**, the big writing on
top must **not be made smaller**, and the banner had to be **fixed properly**.

The diagnosis was one line of code: the workspace picker was returned as the
**whole screen**. It replaced the dashboard, so the welcome box was never
drawn — the mascot, the slash mark and the frozen wordmark could not appear,
because there was nothing left of the screen to draw them on.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "The banner has to come up when I start it" | The folder question is no longer a screen of its own. It is a **band of the dashboard**, drawn right below the welcome box, so the box is the first thing on the screen. | `src/ui/App.tsx`, `src/ui/components/WorkspacePicker.tsx` |
| "The mascot has to be in a box, on the right side" | The box spans the **whole width** while the question is open (the sidebar steps aside), so the mascot stands at the right of the screen, not at the right of a column. | `src/ui/layout.ts` |
| "The writing on top must not get smaller" | The band gives up its rows **before** the box does: it shrinks towards the fewest rows it can still be answered in, and the box keeps the twenty rows the mascot needs. | `src/ui/App.tsx`, `src/ui/components/Splash.tsx` |
| "The assistant must not choose folders for me" | **Unchanged.** The question still has to be answered, the folder is still the user's, and a folder that does not exist is still created only after an explicit confirmation. | `src/ui/components/WorkspacePicker.tsx` |

### The idea behind a band instead of a screen

A question and a banner are not rivals. The old code treated them as two
states of the screen — one replaced the other — so whichever came last won the
whole window. A terminal screen is not a page: it has room for both, and the
question is small enough to sit under the box.

So the question became a band with a border of its own, drawn under the welcome
box, and the layout learned to reserve its rows: `computeLayout()` now takes a
`workspaceOpen` flag and a `workspaceRows` number. While the band is open the
chrome is compacted — one line of header, one line of pipeline, no footer, no
separate hint row — and the prompt card is hidden, because the band owns the
keyboard while it is open.

The band is measured, not guessed, like every other band in the app:
`workspaceLines()` builds the lines, `workspacePlan()` cuts them to the rows
the band was given, and the lines carry a rank so that the two options and the
line the user types into survive when the terminal is short.

### The idea behind who gives up rows

The mascot is eighteen rows tall, so the box needs twenty of them. At 120×30 —
the size of the window in the screenshot — that is exactly what is left after
the header, the pipeline and the band.

For the question to fit next to it, the band has to be able to shrink. It
starts at eight rows and gives them up one at a time, down to five: the two
borders, the question and the two options. The calculation is in the app, not
in the layout, because only the app knows how tall the box wants to be:

```ts
Math.min(WORKSPACE_BAND_ROWS, Math.max(MIN_WORKSPACE_BAND_ROWS, rows - WORKSPACE_CHROME_ROWS - SPLASH_MASCOT_ROWS))
```

So the mascot survives down to a twenty-eight row terminal, and below that the
box degrades on its own terms — the wordmark first, the facts later — instead
of the question taking the screen away.

### What this round deliberately did not take

The picker was **not** removed. The user must choose the folder; the assistant
still never picks one on its own. What changed is where the question is asked,
not whether it is asked.

The voice note also said the writing on top must not get smaller. That was
already true of the wordmark itself — the frozen art is the last thing the
splash gives up, and the art was not touched in this round. What *was* missing
was the screen to draw it on, and that is what came back.

## Round fourteen — the two boxes on the sides, and no question at all

The fourteenth round came with a snapshot of the running app and a voice note
that asked for three things at once: the empty space on the **left and right**
of the wordmark had to become **two boxes** — one with the information, one with
the mascot — the words **"Where should I work?"** had to be **removed
completely** so that `veronica` simply opens where it was started, and the big
welcome box had to **never** come back once something was asked or typed.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "The gaps on both sides become two boxes — one with the information, one with the mascot" | The welcome box is a **triptych**: the box of facts on the left (API/Model/Mode, with the note and the credit pushed to its bottom), the slash mark and the frozen wordmark in the middle, and the mascot in a box of its own on the right. `splashPlan()` measures all three before a row is drawn and splits the leftover width into a left and a right pad to centre the whole thing. | `src/ui/components/Splash.tsx` |
| "Remove the workspace question completely" | The question is **gone**, and so is the component that asked it. `veronica` opens in the folder it was launched from; `/workspace <path>` switches folders and `/workspace` without an argument prints the current one. The picker, its layout band and its skill entry were deleted. | `src/ui/components/WorkspacePicker.tsx` deleted, `src/ui/layout.ts`, `src/ui/skills.ts`, `src/cli.ts` |
| "When something is asked or typed, the box must never appear again" | The welcome box is the **first screen and nothing else**: one flag — `showSplash = entries.length === 0 && !question && !keyPrompt.active && mode === 'main'` — drives both the box and the sidebar, so the sidebar gives its width to the box while it is up. | `src/ui/App.tsx` |

### The idea behind three measured columns

A terminal cannot lay out "three equal columns" by itself, and it cannot undo a
miscalculation later: a box that is one row too tall pushes the prompt card off
the bottom of the screen. So the splash computes a **plan** first — which
wordmark, whether the mascot stands, whether the facts are drawn, how wide each
of the three columns is — and only then draws exactly that many rows. The plan
is what the tests assert against, and the drawing is what the plan said, so the
two can never disagree.

The degradation order is fixed and honest: the mascot goes first (it is the
tallest part), then the note about the model, then the credit, then the whole
box of facts, and the wordmark — the thing that was frozen for good — is the
very last thing to give itself up. A terminal that is too narrow for all three
columns keeps the wordmark and drops the sides, not the other way round.

### The idea behind removing the question

The old rule was "the user must choose the folder, so the app must ask". That
rule protected the wrong thing: the user **does** choose the folder — by
choosing where to run the command. `cd ~/project && veronica` is a choice, and
`veronica --workspace <dir>` is a choice, and so is `/workspace <path>` later on.
What the question actually cost was the first screen: the mascot, the slash and
the frozen wordmark never appeared on a Spotlight launch, because the question
owned the window.

Nothing about the safety changed. The folder is still shown in the top bar, the
footer and the prompt card; a folder that does not exist is still created only
after an explicit confirmation; and every file write still waits for the
approval dialog. The assistant still never picks a folder on its own — it now
simply takes the one the user is standing in.

### What this round deliberately did not take

The wordmark was **not** touched. It is still the frozen five-row art, 75
columns wide, and the tests still lock it row by row — the middle column can
only ever make it smaller in form (wide, stacked, plain), never in shape.

The box does **not** float over the interface, and the sidebar does not shrink:
while the welcome box is on the screen the sidebar steps aside entirely, because
the three columns need every column the terminal has. Ink merges overlapping
text, so a floating overlay would corrupt the screen instead of decorating it.

## Round fifteen — the README a stranger can follow, and a fresh-machine proof

The fifteenth round came with a standing instruction: nothing goes to GitHub
that could open a vulnerability or break anything — and the README files are
the specific concern, because a README is what somebody who has never heard of
this tool reads first. The ask was to prove it: walk the documented path on
this machine from a completely fresh state, exactly the way a stranger would,
and fix whatever got in the way.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "Make the READMEs easy for a normal user" | The four README files were audited line by line as a stranger's first read. The English file had **three duplicated blocks** in the most-read sections — a paragraph interrupted mid-sentence, the mascot paragraph twice, and two disagreeing copies of the degradation rule — all removed; the install paragraph claimed the installer links **three commands** when `package.json` ships exactly one (`veronica`), corrected in the English file; the stale "from npm" install headings were corrected in the Bangla, Portuguese and Chinese files; the platform notes no longer guess `/usr/local/bin` (Apple Silicon uses the npm prefix) and the Windows note no longer describes the unpublished npm install as the working path. | `README.md`, `README.bn.md`, `README.pt-BR.md`, `README.zh-CN.md` |
| "Test it yourself from a completely fresh state" | A clean-room run: `git clone` of the public repo, a **fresh `HOME`**, a sandboxed npm global prefix, `./install.sh --check`, then the real `./install.sh` — dependencies downloaded from scratch, built, linked. `veronica --version`, `--help` and `--list-providers` answer with no config at all. The full documented path was then driven interactively against a local fake provider: `/api <url>` → masked key prompt → catalogue read → model picked → build request → the Planner's one question → answer → the Coder's file proposal → `y` → `index.html` on disk and the config file written `0600`. | proven, no code change needed |
| "Never push anything that could open a vulnerability or break things" | The changes are documentation-only: Markdown text in four files and this section. No command, permission, policy or safety code was touched, and every fact written is one the walkthrough actually observed. The degradation rule now matches the code instead of promising the wrong order. | this file, `README.md` |

### What the fresh run actually showed

- The installer is honest: `set -eu`, a Node version check, `npm install` →
  `npm run build` → `npm link`, completions copied **only** into folders the
  shell already reads. No `sudo`, no `curl | bash`, nothing behind the user's
  back.
- The first screen before a key exists is the welcome box with the **default
  provider** (OpenRouter) in the header — misleading if the user thinks it was
  chosen for them, harmless because the moment anything is sent the app says
  `No API key is configured. Type /api to add one`. All four READMEs now say
  this up front instead of letting the reader wonder.
- The degradation rule the READMEs promised ("the mascot gives itself up
  first") was **wrong**: at 100 columns the box of facts goes and the mascot
  stays. The tests describe the real order — note, then credit, then facts,
  with the mascot leaving only when the terminal is too short — and the
  READMEs now say exactly that.

## Round sixteen — the cloud mark, the plan file and a README that fits

The sixteenth round asked for five things at once: remove the character picture
from the welcome screen and replace it with a cloud, use the empty top of the
splash, make the Planner write a real Markdown plan file that drives the other
agents, shorten the README to install steps plus slash commands, and make the
build stronger with Python or Rust where it actually helps. The mascot notes in
rounds twelve through fifteen are history; this is what is true now.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "Remove the doll, put a cloud instead" | The PNG, its generator script, the half-block grid and the component are deleted. A new block-art cloud (`22×10` cells, sky blue to violet, one colour per row) stands beside the rainbow wordmark. The splash is still planned before it is drawn and still fills its band exactly. | `src/ui/cloud.ts`, `src/ui/components/CloudMark.tsx`, `src/ui/components/Splash.tsx` |
| "Use the empty top area" | The band under the cloud hero is now filled with three cards: **Session** (API, model, mode, folder, plan directory, model note), **Pipeline** (the four agents and what each does) and **Commands** (the commands a new user needs). On narrow terminals it drops to two cards, then one, then the wordmark, never drawing more rows or columns than it was given. | `src/ui/components/Splash.tsx`, `tests/round12.test.ts`, `tests/round14.test.ts` |
| "The Planner must create an MD plan file the coder reads" | Every build request writes `.veronica/plans/<UTC-stamp>-<slug>.md` with a goal, task checklist, verify command and stage progress. The Coder's first action must be `read_file` on that file — a write before it is refused without opening the approval dialog. The Reviewer and Executor get the same path, and the planner/coder/reviewer/executor progress lines and checkboxes are rewritten as stages finish. The file is plain Markdown, never parsed back, and is written without approval because it is an app artifact. Code writes and commands still wait for `y`. | `src/agents/planFile.ts`, `src/agents/orchestrator.ts`, `src/agents/prompts.ts`, `tests/planFile.test.ts` |
| "Shorten the README, give installs for Mac Intel, Mac Apple Silicon, Windows and Linux" | The 82k-character README became a single practical page: what the app does, four source-install blocks (Apple Silicon, Mac Intel, Windows PowerShell, Linux), first run, plan files, keys/modes, the full slash-command table and a short safety/development section. The npm package is still unpublished and the verified download path is the source install, so the README says exactly that. The Chinese, Brazilian Portuguese and Bangla READMEs were regenerated from the new source. | `README.md`, `README.zh-CN.md`, `README.pt-BR.md`, `README.bn.md` |
| "Use Python or Rust where it makes the build stronger" | No rewrite: the one-command install stays Node/TypeScript. Instead a standard-library Python gate (`scripts/verify.py`, run by `npm run verify` and Linux CI) checks the README against the 44 slash commands the build actually ships, checks install sections and translations, verifies the welcome screen matches the tree (round eighteen flipped this check back to the mascot), checks that plan files use the workspace guard and never touch the approval gate, and runs the compiled plan-file, safety, README and splash suites. | `scripts/verify.py`, `package.json`, `.github/workflows/ci.yml` |

### What this round deliberately did not change

- The pipeline stays linear and the approval gate stays mandatory. The only
  file written without a dialog is the app's own Markdown plan under
  `.veronica/plans/`, and that write still goes through `resolveWorkspacePath`.
- The splash still fills its band exactly; when rows are tight the cloud goes
  before the cards and the cards before the wordmark.
- The plan file has no schema to migrate: it is written for people and agents to
  read as Markdown. A prose-only Planner answer still produces a useful file.
- The README does not advertise npm or prebuilt downloads that do not exist
  yet. `./install.sh` and `npm run setup` remain the working install paths.

## Round eighteen — the round-fourteen box comes back

The eighteenth round came with a screenshot of the running app and one verdict:
the cloud interface is not what the user asked to keep. The round-fourteen
welcome box had a balance the cloud never had — the mascot on the right, the
slash and the wordmark in the middle, the facts at the bottom — and the slash
commands (`/api`, `/model`, `/workspace`, the palette) were the way the app was
driven. This round restores that box exactly and keeps everything the
intervening rounds built on top of it.

| What was asked | What it became | Where it lives now |
| --- | --- | --- |
| "Make it like it was before — the screen had balance" | The three-column triptych of round fourteen is back: the facts box on the left (`API · Model · Mode`, then the model note and the credit pushed to its bottom), the slash mark and the frozen `VERONICA CODE` wordmark in the middle, and the mascot in a box of its own on the right. `splashPlan()` still measures everything before a row is drawn, and the box still fills its band exactly. | `src/ui/components/Splash.tsx` |
| "Bring back the old character picture" | The PNG is back out of git history (`assets/veronica-mascot.png`, 2.3 MB, never published to npm), with its pure-Node renderer (`scripts/render-mascot.mjs`, no native dependency), the generated 10×18 half-block grid (`src/ui/mascot.ts`) and the component (`src/ui/components/Mascot.tsx`). The cloud files are deleted for good. | `assets/veronica-mascot.png`, `scripts/render-mascot.mjs`, `src/ui/mascot.ts`, `src/ui/components/Mascot.tsx` |
| "The release gate must agree with the tree" | The gate still checks the splash — now that mascot files are **present** and the cloud files are **gone** — and the real-terminal regression's welcome-box checks are back on mascot ink, the wordmark and the three facts. 58 Python checks and the full PTY regression agree with the code again. | `scripts/verify.py`, `scripts/pty/regression.py`, `tests/round12.test.ts`, `tests/round14.test.ts` |

### What this round deliberately did not change

- The pipeline stays linear and the approval gate stays mandatory, and the
  Markdown plan file under `.veronica/plans/` keeps working exactly as round
  sixteen built it — only the welcome box around it changed.
- The slash commands a user drives the app with (`/api`, `/model`,
  `/workspace`, `/help`, the `ctrl+p` palette) were never touched; the
  regression still proves each of them in a real terminal.
- The frozen wordmark keeps its shape and its size: the art is the last thing
  the splash gives up on a short terminal, exactly as before.
- The PNG stays out of the npm package; the app never decodes an image at
  runtime.

## What we deliberately did not take

| Idea | Why not (yet) |
| --- | --- |
| Client/server split with a web UI | The product is a terminal tool. A server adds a process, a port and an attack surface for no user benefit here. |
| Plugin marketplace | Installing arbitrary code is the opposite of the approval-gate design. Skills are data, not code. |
| MCP client | **Adopted in round six** — see the browser MCP above: a small stdio client, user-chosen servers, every call approved. |
| ACP / IDE protocol | A separate product surface. The CLI works in any terminal today. |
| Video input | The provider layer supports text only; adding a media pipeline is a different project. |
| Subagent fan-out | The four-stage pipeline is deliberately linear and predictable. Parallel workers would break the cost and safety model. |
| Auto-approving writes | The approval gate is the product. The fix for "too many prompts" is a better plan, not a silent write. |
| A browser engine inside this project | The MCP client speaks to the existing open-source servers instead of shipping a second Chromium. |

## The shape of the hybrid

```
opencode's measured TUI + provider neutrality
        +
Kimi's project context, skills and trust labels
        +
DeepSeek Coder's repo-level context
        +
Veronica's linear four-agent pipeline and mandatory gate
```

The result is not a clone of any of them. It is the smallest set of ideas that
makes the existing pipeline feel like a real coding tool without giving up the
one thing that makes it different: **nothing touches the disk until the user
says yes.**
