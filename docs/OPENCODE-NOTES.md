# What we took from opencode, Codex and Claude Code

> This is the first research round. The second round — the workspace picker,
> the live terminal layout, file-change visibility and the Kimi/DeepSeek ideas —
> is recorded in [`HYBRID-NOTES.md`](HYBRID-NOTES.md).

A short record of the research that shaped this round of work: what the three
reference CLIs are built with, which of their ideas are now in Veronica Code,
and which ones we deliberately did not take.

Everything here was read from the public repositories:

| Project | Repository | License | Main stack |
| --- | --- | --- | --- |
| opencode | <https://github.com/anomalyco/opencode> | MIT | TypeScript (SolidJS TUI) + Rust (`cli-rs`, `ai-rs`) |
| Codex CLI | <https://github.com/openai/codex> | Apache-2.0 | Rust |
| Claude Code | <https://github.com/anthropics/claude-code> | — (proprietary) | TypeScript / Node |

## 1. What the three projects really are

**opencode** is a client/server application. The TypeScript side owns the
logic — the provider layer, the agent loop, the server — and the TUI in
`packages/tui` is written with SolidJS. The repository also contains two
Rust packages:

- `packages/cli-rs` — "The OpenCode CLI and TUI in Rust, built on OpenTUI's
  Rust crates. It is a client of the TypeScript `opencode` server and talks to
  it over HTTP. Its binary is `opencode-native`, and it does not ship yet."
- `packages/ai-rs` — "Schema-first multi-provider AI SDK for Rust (Rust port
  of `@opencode/ai`)" with 38 providers, typed errors, prompt caching, tool
  loops, WebSocket mode and media support.

The root `AGENTS.md` documents the package dependency direction
(Schema → Core/Protocol → Server), the rule that `@opencode/ai` and
`opencode-ai` stay in sync, the semantic theme tokens
(`text.feedback` / `background.feedback` for outcome feedback) and how the TUI
is live-tested (`bun run dev:live`, storybook fixtures).

**Codex CLI** is Rust end to end: a native binary, a `ratatui` interface and
a Rust core. Its README is deliberately short — the architecture lives in the
repository.

**Claude Code** is TypeScript on Node, shipped as a bundled CLI. It is closed
source, so nothing was copied from it — only its behaviour was observed.

## 2. What we adopted

| Idea | Where it came from | Where it lives now |
| --- | --- | --- |
| The model catalogue is a first-class object, not a string in the config | opencode model dialog, Claude Code `/model` | `src/llm/modelPicker.ts`, `src/ui/components/ModelPicker.tsx` |
| A namespaced model id is split into vendor and model | opencode `packages/tui/src/util/model.ts` (MIT, adapted) | `src/llm/modelRef.ts` |
| Semantic theme roles instead of raw colours | opencode `AGENTS.md` theme rules | `src/ui/theme.ts` |
| One provider record: wire format × credential style, plus a catalogue per provider | opencode provider registry, `ai-rs` `Provider::builder` | `src/config.ts`, `src/llm/providers.ts` |
| Failures are typed and say whether they may be retried | `ai-rs` `AiErrorReason` (17 variants) | `src/llm/types.ts` — `LlmError` with `code`, `retryable`, `retryAfterMs` |
| The command list keeps a fixed frame while you type | opencode / Claude Code command menus | `src/ui/components/CommandPalette.tsx` |
| The newest output stays in sight | Codex and opencode scroll to the bottom | `src/ui/components/OutputPane.tsx` |
| The agent that is running is always visible | Codex status line, opencode pipeline strip | `src/ui/components/PipelineBar.tsx` (live activity line) |
| The first agent decides whether the other agents are needed at all | Claude Code decides per message whether it needs tools; opencode classifies the request before it acts | `src/agents/types.ts` (`intent`), `src/agents/orchestrator.ts` (the gate) |
| A plan is a structured document, not prose | Codex plan/apply split, opencode task tool | `src/agents/types.ts` (`PlanDocument`), `src/agents/prompts.ts` |

### The intent gate

The four agents used to run for **every** message, so a "hi" woke up four
models and produced four copies of "please describe the task". Now the Planner
reads the message first and returns an intent in the same turn:

| Intent | Meaning | What runs |
| --- | --- | --- |
| `answer` | a question, a greeting, an explanation | the Planner answers; Coder, Reviewer and Executor are marked *skipped* |
| `clarify` | too vague to plan | the Planner asks one question; the pipeline stops |
| `build` | real work | the full pipeline, with a structured plan |

That is the same idea the reference CLIs use: Claude Code decides from the
message whether it needs a tool at all, and opencode classifies the request
before it starts acting. The pipeline is still strictly forward-only — a stage
is only skipped when the Planner itself said the request needs no work.

The two changes that matter most for the "the work is invisible" complaint:

1. **The pipeline strip grew a second line.** It shows the live activity of
   the stage that is running — the last thing the agent said or did — so the
   Coder's work is visible while the pipeline runs.
2. **The transcript became line based.** A long answer is stored line by line
   and the pane shows its *end*, instead of dropping the whole message when it
   does not fit. Before this change a single long agent message could push
   everything out of the pane.

## 3. What we did not adopt — and why

**A Rust rewrite of the whole CLI.** The Rust parts of opencode are not a
rewrite of its TUI: `cli-rs` is a *native client* that talks to the
TypeScript server over HTTP, and its TUI is built on OpenTUI's native
library. Codex CLI really is Rust end to end — that is the one project where
the Rust choice is proven for a coding CLI. For Veronica Code the main branch
stays Node + TypeScript, because:

- the distribution model (an npm package, published when a token is configured)
  and the Ink/React
  rendering are already there and work on macOS, Linux and Windows;
- our hot path is the HTTP call to the provider, not the rendering;
- the earlier Rust implementation of Veronica Code is preserved untouched on
  the `rust-v0.1.0` branch (tag `v0.1.0` and its release assets are
  unchanged), so the Rust work is not lost.

If the CLI ever needs a faster cold start or a heavier streaming parser, the
opencode pattern is the blueprint: keep the logic in TypeScript, add a Rust
binary as a native client.

**The static model catalogue.** opencode ships a catalogue of the known
providers. Veronica Code asks *your* API instead (`/models` on the endpoint
you configured), so any OpenAI-compatible, Anthropic-style or Gemini-style
API works, and the list is always the list of the account in use.

## 4. Licence and attribution

opencode is MIT licensed, so its code may be reused with the copyright notice
kept. We adapted one small file — `packages/tui/src/util/model.ts` — and the
notice is in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Everything
else in this repository is our own code.
