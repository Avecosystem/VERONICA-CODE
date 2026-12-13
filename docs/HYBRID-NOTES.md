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

## What we deliberately did not take

| Idea | Why not (yet) |
| --- | --- |
| Client/server split with a web UI | The product is a terminal tool. A server adds a process, a port and an attack surface for no user benefit here. |
| Plugin marketplace | Installing arbitrary code is the opposite of the approval-gate design. Skills are data, not code. |
| MCP client | Valuable, but it needs a permission model for every server. It should be designed together with the gate, not bolted on. |
| ACP / IDE protocol | A separate product surface. The CLI works in any terminal today. |
| Video input | The provider layer supports text only; adding a media pipeline is a different project. |
| Subagent fan-out | The four-stage pipeline is deliberately linear and predictable. Parallel workers would break the cost and safety model. |
| Auto-approving writes | The approval gate is the product. The fix for "too many prompts" is a better plan, not a silent write. |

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
