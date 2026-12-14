# Competitive analysis

Where Veronica Code stands against the tools people actually use, and what we
deliberately do not try to be.

---

## 1. The landscape

| Tool | Shape | Model policy | Local models | Safety gate |
| --- | --- | --- | --- | --- |
| **Veronica Code** | terminal, 4-agent pipeline | provider-neutral, any OpenAI-compatible endpoint | yes | **mandatory, per action** |
| DeepSeek Coder | terminal / web / IDE plugin | DeepSeek models | no | optional |
| Cursor | IDE | own + BYOK | partly | auto-approve modes exist |
| Claude Code | terminal | Anthropic | no (proxy) | ask-per-edit variants |
| Aider | terminal | many providers | yes | git-first, auto-commits |
| Continue | IDE | many providers | yes | configurable |
| Cline | VS Code | many providers | yes | per-action approval |
| OpenHands | agent server / web UI | many providers | yes | sandboxed container |

Two observations shape everything below.

1. **Most tools are a client for one model.** The model *is* the product.
2. **Most tools treat the model as trusted.** The user approves a plan or a
   diff, and the agent executes.

## 2. Our thesis

**The model is interchangeable. The safety boundary is not.**

A coding agent that can write to your disk and run commands is only as safe as
the model behind it. Every provider will eventually ship a model that is
confident, wrong and eager. The only defence that does not depend on the
provider is a **deterministic, model-independent policy layer** that the model
cannot argue its way past.

That is what Veronica Code is built around:

- the pipeline is a **state machine**, not a conversation — there is no way for
  the model to ask for another turn of the same phase;
- file writes and commands are **policy-checked before** the human is asked, so
  the prompt is always a real decision with real context;
- the model **never sees a credential file**, and never runs with a credential
  in its environment;
- the endpoint that receives the credential is **explicitly acknowledged**.

The result is that a weak model is merely *less useful*, not *dangerous*.

## 3. Secondary advantages

| Advantage | Why it is real |
| --- | --- |
| **Provider neutrality** | one `openai-compatible` adapter covers OpenRouter, OpenAI, Ollama, LM Studio, vLLM, Together, Groq and private gateways; Anthropic and Gemini have their own adapters |
| **Model catalogue at runtime** | `/models` asks the provider what it has, so a new model needs no release from us |
| **Three names, one binary** | `vero`, `veronica`, `veronika` — the command you remember is the command you get |
| **Nothing to install but Node** | no Python environment, no Docker, no virtualenv, no editor plugin |
| **Pure text protocol** | the agents speak one small JSON format, which makes the orchestrator deterministic and the whole system testable without a provider |

## 4. Honest gaps

We are not better than the incumbents at everything. These are real:

| Gap | Incumbent advantage | Our position |
| --- | --- | --- |
| **Model quality** | a closed model vendor can train a better coder | we do not compete here; we make their model usable safely |
| **Streaming output** | Claude Code and Cursor stream tokens | we render per stage; the spinner keeps the UI honest but it is not token streaming |
| **Repository understanding** | Cursor indexes the workspace; Aider builds a repo map | we read what we are told to read |
| **Context management** | Cursor compacts and re-ranks context | we send what fits |
| **Sandboxing** | OpenHands runs in a container | our gate is an application-level policy, not a kernel boundary |
| **Git integration** | Aider commits, branches and rolls back | we do not touch your history at all — which is safer, but less convenient |
| **Ecosystem** | Cline and Continue have a large extension community | no plugin system yet |
| **Local model quality** | Ollama users get many models | we support local endpoints; we do not run them |

## 5. Why the implementation is TypeScript

The first implementation of this tool was Rust (the `rust-v0.1.0` branch). It
was excellent at memory safety and produced a single native binary, but it made
the tool much harder to extend: every provider format, every command, every UI
element is a compile-and-rebuild cycle, and the safety policy is easier to
audit when it is readable by the people who ship it.

The rewrite keeps the **architecture** — linear state machine, approval gate,
policy layer, provider adapters — and changes the **substrate**:

| | Rust version | TypeScript version |
| --- | --- | --- |
| Install | download a binary per platform | `./install.sh` today — `npm install -g veronica-code` as soon as the package is published |
| Dependencies | none (static binary) | Node.js 18+ |
| Iteration | compile + cross-compile | `npm run build` |
| Extending a provider | edit Rust, rebuild | edit one adapter file |
| Terminal UI | Ratatui | Ink (React) |
| Memory safety | guaranteed by the compiler | guaranteed by the runtime's GC, at the cost of a runtime dependency |

The trade is deliberate: **one runtime dependency in exchange for a
contribution surface that does not require a systems programming background.**
The security model is unchanged, because it was never implemented in the parts
that Rust made safer — it was implemented in path resolution, command policy
and the approval gate, and those are now plain, testable TypeScript.

## 6. What we would build next

1. **Streaming stage output** — render tokens as they arrive.
2. **A repository map** — a cheap file index so the Planner sees the project.
3. **Git-aware checkpoints** — snapshot before a stage, diff on demand.
4. **MCP support** — let the user attach their own tools.
5. **A dry-run mode** — show exactly what would be written and run.
6. **Session transcripts** — export a run as a reviewable document.

## 7. Sources

- [DeepSeek Coder](https://github.com/deepseek-ai/deepseek-coder)
- [Aider](https://github.com/Aider-AI/aider)
- [Cline](https://github.com/cline/cline)
- [OpenHands](https://github.com/All-Hands-AI/OpenHands)
- [Continue](https://github.com/continuedev/continue)
- [Ink](https://github.com/vadimdemedes/ink)
