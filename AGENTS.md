# AGENTS.md

This file tells a coding agent how this repository is built. Read it before
changing anything.

## What this is

Veronica Code is a terminal AI coding assistant. It runs a strict, linear
pipeline of four agents — **Planner → Coder → Reviewer → Executor** — and
every file write and every command waits for the user's approval.

The user can also use it as a plain chat: the Planner decides whether a
message is a question or real work, and only real work continues to the
Coder. A normal chat message costs one model call, not four.

## The stack

- **Node.js + TypeScript** (ES modules, `node:path` / `node:os` only).
- **Ink 6 + React 19** for the terminal UI.
- **cli-spinners** for the spinner inside Ink, **ora** only for the
  non-interactive commands (`--check`, `--list-models`, `--list-providers`).
- No database, no server, no telemetry.

The Rust implementation is preserved on the branch `rust-v0.1.0` (tag
`v0.1.0`). `main` is the TypeScript one.

## Commands

```bash
npm install --no-audit --no-fund
npm run build        # clean + tsc + postbuild (shebang and chmod 755)
npm test             # build + the compiled unit tests
npm run typecheck    # tsc --noEmit
npm run setup        # build + npm link → the global `veronica` command
npm run selftest     # build + a live check against the configured provider
npm run skills:sync  # regenerate skills/ from src/ui/skillPacks.ts
npm run skills:check # fail when skills/ is out of date
```

## The layout

```
src/
  agents/       the four agents: prompts, the JSON protocol, the orchestrator
  config.ts     provider registry, wire formats, credential styles, config file
  context/      the repository map the Planner reads
  languages/    the language registry (Rust, JS, CSS, SCSS, MDX, …)
  llm/          the provider-neutral client, the model catalogue, the picker
  safety/       path containment, sensitive files, the command allow-list
  tools/        file and process helpers
  ui/           the Ink application: App.tsx, layout.ts, components/, skills
tests/          the unit tests (node:test)
scripts/        build, test runner, self-test, README translator, skill sync
skills/         one Markdown file per built-in skill (generated)
docs/           the notes on opencode, deepseek-coder and kimi-code
```

## The rules that matter

1. **The pipeline is linear.** `Planner → Coder → Reviewer → Executor`. There
   is no backward transition; `canTransitionTo` throws on anything else.
2. **Nothing touches the machine without the gate.** `writeFile` and
   `runShellCommand` in `src/agents/orchestrator.ts` are the only places that
   write or execute, and both ask the approval gate first.
3. **The workspace is the boundary.** Every path goes through
   `resolveWorkspacePath`, which refuses to leave the workspace and refuses
   the sensitive files (`.env`, `*.pem`, `*.key`, `.ssh/…`).
4. **The key never leaks.** It is read from the environment or from the
   config file (0600), never from a command line argument, never printed and
   redacted in the logs.
5. **The screen is measured before it is drawn.** `src/ui/layout.ts` gives
   every band a number of rows and drops the optional ones in a fixed order.
   The prompt card and the approval dialog are never dropped.
6. **One JSON object per answer.** The agents answer with
   `{"thought", "summary", "actions"}`; `parseAgentTurn` is forgiving about
   the shape, but the code stays the source of truth.

## The style

- Two spaces, no semicolons at the end of statements, single quotes.
- `node:` prefixed imports for the built-ins.
- Comments explain *why*, not *what*.
- Every exported function has a short doc comment that says what it guarantees.

## Never

- Never log or print a credential.
- Never run a command that was not checked by `checkCommand`.
- Never write outside the workspace.
- Never rewrite the Rust branch or the `v0.1.0` tag.
