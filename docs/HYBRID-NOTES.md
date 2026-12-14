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
| Workspace as a first-class choice | `WorkspacePicker`, `/workspace` | The agent must know which folder it may touch, and the user must see it in the prompt card. |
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
