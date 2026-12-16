# Competitive Position of Veronica Code

**Scope.** How Veronica Code compares with the other terminal coding agents, where its
advantage is real and defensible, where it is behind, and what would have to be built to
close the gap. This document is written for maintainers and for users deciding whether to
adopt the tool, and it deliberately separates *verified capability* from *planned work*.

Companion documents:

- [`../SECURITY.md`](../SECURITY.md) — threat model, enforced controls, and the hardening
  roadmap.
- [`OPERATIONS.md`](OPERATIONS.md) — operational failure modes, runbook, and reliability
  roadmap.

Everything in the "current" sections below is implemented in this repository and covered by
the test suite (`cargo test --all-targets`, 31 tests) and the release pipeline. Everything
in the "gap" and "roadmap" sections is not implemented.

---

## 1. The market in one paragraph

Every serious coding agent now runs a loop of *read → plan → write → run tests*. The
differences between products are no longer in that loop; they are in three places:

1. **What the agent is allowed to do without asking** (permissions, sandboxing, approval
   gates).
2. **What happens when the model is wrong or adversarial** (repository prompt injection,
   stale files, runaway edits, credential leakage).
3. **What the user is locked into** (provider, model, subscription, cloud service).

Veronica Code's thesis is that (1) and (2) are the durable differentiators, and that the
market under-serves them. Most products treat the safety boundary as *configuration* or as
*a prompt instruction*. Veronica Code treats it as *code*: a deterministic policy layer in
Rust that the model cannot argue with, negotiate with, or bypass by writing better code.

---

## 2. Competitive landscape

Comparison of the tools that a user is most likely to consider. Safety columns describe what
each project documents about itself; they are not an audit of the code.

| Tool | Language / licence | Isolation model | Approval model | Provider lock-in | Notable weakness |
|---|---|---|---|---|---|
| **Veronica Code** | Rust / MIT | Rust-enforced policy layer; no OS sandbox yet | Mandatory human gate on every write and command; no auto-approve mode exists | None — BYOK, any OpenAI-compatible endpoint | No OS sandbox, no git rollback, no repo map |
| Claude Code | TypeScript / proprietary | Seatbelt (macOS), bubblewrap (Linux), network denial by default in sandbox | Permission modes plus per-tool `allow`/`ask`/`deny` rules | Anthropic first, other providers via gateways | Closed source; safety is policy-driven and partly opaque |
| Codex CLI | Rust / Apache-2.0 | OS-level sandbox, on by default (`read-only`, `workspace-write`, `danger-full-access`) | Approval modes; `.git` and `.aws` mounted read-only | OpenAI first | Model and service tightly coupled to OpenAI |
| Cursor | TypeScript / proprietary | Application-level sandbox + SOCKS proxy, auto-review on by default | `terminalAllowlist` / `mcpAllowlist` | Cursor subscription | Editor-bound; no terminal-first distribution |
| Gemini CLI | TypeScript / Apache-2.0 | Seatbelt, Docker, gVisor or LXC; trusted-folder concept | Confirmation prompts; default profile still permits network | Google first | Default profile is permissive |
| Aider | Python / Apache-2.0 | **None** — runs with your privileges | `--yes-always` bypass exists; git auto-commit otherwise | Broad provider support | No sandbox; auto-commits historically used `--no-verify` |
| OpenHands | Python / MIT | Docker runtime; agent runs as root inside the container | `NeverConfirm` / `ConfirmRisky` / `AlwaysConfirm` | Provider-agnostic | OWASP agentic audit scored it 70/100 (fail) |
| Cline | TypeScript / proprietary | None by default | Approval prompts; CLI mode is yolo-by-default | Provider-agnostic | No shell allow/deny list |
| goose | Rust / Apache-2.0 (AAIF) | Desktop app uses a macOS sandbox | Four approval modes plus per-tool rules | Provider-agnostic | Smaller ecosystem, less distribution |
| OpenCode | Go / MIT | **No OS sandbox** | `allow`/`ask`/`deny` rules | 75+ providers | Rule set is advisory; no OS-level containment |

Sources for the table are listed in [§7](#7-sources).

### 2.1 What the comparison actually shows

Three observations that survive scrutiny:

**Safety is mostly advisory in this category.** Aider has no sandbox. OpenCode has rules
but no OS-level containment. Cline's CLI defaults to yolo. Even the tools that do have
sandboxes implement them as *modes a user selects*, so the safe mode is one flag away from
the unsafe one. In Veronica Code there is no unsafe mode to select: the read-only
preparation phase, the approval gate, the path confinement, and the command allow-list are
not toggles. They are the only code path.

**Isolation and enforcement are different things.** OpenHands genuinely isolates the agent
in a container, which is stronger than anything Veronica Code does today. But the OWASP
agentic AI audit scored it 70/100 (fail), and an agent that runs as root inside its
container still has an attack surface that the user must reason about. Veronica Code's
position is deliberately narrower: it does not claim to contain the model, it claims that
the *model's authority* is capped by code that the model cannot rewrite mid-run.

**The market is consolidating.** Roo Code shut down in May 2026 and Continue was
deprecated. Projects that disappear take their users' workflows with them. A small MIT
project with pinned dependencies, a reproducible release pipeline, and a documented threat
model is a durable alternative to a product that can be sunset.

---

## 3. The moat: a deterministic, model-independent safety boundary

This is the section that matters. The claim is narrow and testable:

> **No output from any model, in any configuration, can cause Veronica Code to write a
> file or run a command that the Rust policy layer has not already permitted.**

Four properties make that claim hold.

### 3.1 The preparation phase is structurally read-only

The Planner, Coder, and Reviewer agents have no tool access at all. They receive a prompt
and return JSON. There is no function call that mutates state, because the code that
implements them returns a `String` and parses it. A prompt injection that convinces the
model to "delete the config file" produces a *proposal* — and the proposal is still a
string in memory.

### 3.2 The approval gate is the only writer

A reviewed change set is displayed with its exact file paths and contents, and nothing is
written until the user presses `A`. Escape discards it; Ctrl+C quits. There is no
`--yes`, no `--dangerously-skip-permissions`, and no configuration key that suppresses the
prompt, because the configuration schema does not contain one.

### 3.3 The policy layer is code, not configuration

The checks live in `src/agents.rs` and `src/config.rs` and cannot be influenced by the
model, the repository, or the prompt:

| Control | Where | What it blocks |
|---|---|---|
| Workspace path confinement | `safe_relative_path` (`src/agents.rs:926`) | `..`, absolute paths, prefix confusion |
| Canonicalisation + containment | `ensure_safe_target` (`src/agents.rs:579`) | symlinked targets that resolve outside the workspace |
| Symlink refusal during context gathering | `gather_workspace_context` (`src/agents.rs:369`) | a symlink named `notes.txt` pointing at `~/.ssh/id_rsa` |
| Sensitive-file refusal on *every* read | `is_sensitive_path` (`src/agents.rs:757`) | `.env`, `*.pem`, `*.key`, credentials, secrets — including reads requested by the Planner |
| Protected-path deny list | `is_protected_path` (`src/agents.rs:641`) | `.git/**`, `.github/workflows/**`, and user additions |
| Command allow-list | `is_allowed_command` (`src/agents.rs:990`) | installs, network calls, deployment, destructive operations |
| Shell metacharacter rejection | `is_allowed_command` (`src/agents.rs:990`) | `; & | > < \` $ ( ) { } * ? [ ] ! ' " % ^` |
| Path escape rejection in arguments | `references_outside_workspace` (`src/agents.rs:1006`) | `--manifest-path ../other/Cargo.toml`, `--rootdir=/tmp` |
| Environment scrubbing for child processes | `ENV_ALLOWLIST` (`src/agents.rs:657`) | `VERONICA_API_KEY`, `GITHUB_TOKEN`, cloud credentials reaching `npm test` / `pytest` |
| Stale-content check before apply | `apply_changes` (`src/agents.rs:534`) | overwriting a file that changed after review |
| Atomic writes and whole-set pre-validation | `write_atomic` (`src/agents.rs:726`) | truncated files and half-applied change sets |
| Endpoint trust rules | `validate_endpoint` (`src/config.rs:306`) | the credential following an arbitrary base URL |
| Redirect refusal | `src/llm.rs:114` | a 302 moving the credential to another host |
| Untrusted-data framing in prompts | `build_coder_prompt` (`src/agents.rs:314`) | file bodies being read as instructions |

### 3.4 The boundary is model-independent

This is the part competitors cannot copy cheaply and the part that matters most.

A safety control that lives in a prompt is only as strong as the model's compliance. A
safety control that lives in a rule file is only as strong as the rule file. A safety
control that lives in code is exercised by a test, and a test fails the build.

Concretely: if a future model is weaker, more suggestible, or actively adversarial, the
Veronica Code safety boundary does not move. The model can only produce proposals. It
cannot widen its own permissions, cannot read `.env`, cannot run `curl`, and cannot send
the API key to another host. The blast radius of a fully compromised model is exactly the
files a human approved and the commands a human approved.

This is also why the repository-prompt-injection literature matters so much: measured
exploit rates against real coding agents are high. IssueTrojanBench reports a 66.5% exploit
rate across coding agents, with 79.2% against Codex Desktop, 66.5% against Cursor, and
41.1% against Claude Code, and 96.6% for supply-chain payloads. A tool whose boundary
depends on the model obeying the prompt is exposed to exactly those numbers. A tool whose
boundary is enforced after the model speaks is not.

---

## 4. Secondary advantages

Real, but smaller than the moat. Listed honestly, including what they cost.

**Provider neutrality without configuration.** Any OpenAI-compatible endpoint works;
OpenRouter and OpenAI are first-class. There is no subscription to buy, no account to
create, and no telemetry channel. The credential can only reach a host the user
acknowledged, so neutrality does not become a credential-exfiltration path. The provider's
own catalogue is the model list: `/models` asks the endpoint what it has, `/use <number>`
switches every agent, and `/provider` points the tool somewhere else without editing a file
or restarting.

**A readable, inspectable core.** The whole agent loop is a few thousand lines of Rust
with no dynamic dispatch, no plugin runtime, and no background services. When something
goes wrong, the user can read the code that decided it. That is also why the tool is small
enough to cross-compile to five targets in one pipeline.

**Honest defaults.** No auto-approve mode, no telemetry, no network access outside the
provider call, no writes outside the workspace, no `~/.ssh` in the context window. The
safety posture is the default, not a preset.

**A reproducible release path.** Every CI action is pinned to an immutable commit SHA,
permissions are scoped per job, the build produces checksums, and the release publishes
the source archive next to the binaries. Most competitors ship binaries with no
checksums and no SBOM.

**One binary, three names.** `vero`, `veronica`, and `veronika` are the same executable. The
distribution is a file you put on the `PATH` — no website, no web app, no account, no
runtime to install, and no companion process. Competitors that ship a desktop app or a
hosted service cannot be installed this way at all.

---

## 5. Gap analysis — where Veronica Code is behind

Honesty here is the point; a moat that ignores the weaknesses is marketing.

| Gap | Competitors that have it | Impact | Planned fix |
|---|---|---|---|
| **No OS-level sandbox** | Claude Code, Codex CLI, Gemini CLI, OpenHands | A malicious test suite still runs with the user's privileges | P2: Seatbelt profile on macOS, bubblewrap on Linux, network denial by default |
| **No git checkpoint or rollback** | Aider (auto-commit), Codex CLI, OpenHands | A bad batch of edits is undone by hand | P1: snapshot before apply, `undo` in the TUI |
| **No repository map** | Aider, Cursor, OpenHands | Every request re-reads the same files; token cost scales badly | P1: incremental tree + symbol index, persisted per repository |
| **No MCP support** | Claude Code, Cursor, goose, OpenCode | No access to external tools and data sources | P1: MCP client with per-server approval |
| **No local model support** | Aider, OpenHands, goose | Every run needs a paid API | P2: local OpenAI-compatible servers are already reachable — loopback endpoints are trusted by design — and `/models` lists what they offer — but there is no model manager or benchmark harness |
| **No streaming output** | Most competitors | Long waits with no feedback during a model call | P1: streamed tokens per agent |
| **No `allow`/`ask`/`deny` rule files** | Claude Code, OpenCode, goose | Users cannot express project-specific policy | P1: TOML rule files evaluated by the same Rust policy layer |
| **No session spend cap** | Aider, Codex CLI (usage limits) | A confused loop can burn a large bill | P1: token and wall-clock budget per session |
| **No durable audit ledger** | OpenHands (trajectory logs), goose | No proof of what was applied after the fact | P1: JSONL ledger with SHA-256 of before/after content |
| **Single-threaded pipeline** | Most competitors | The four agents run strictly in sequence | P2: independent reviewer instances for larger change sets |
| **Windows parity** | Codex CLI, goose | The Windows path is less exercised; the command policy is stricter there than needed | P1: direct argv spawning instead of `cmd /C` |

### 5.1 The two gaps that actually cost us users today

**No git rollback** is the most felt. Aider's auto-commit is the single most borrowed idea
in this category. Until Veronica Code can undo a change set in one keypress, an experienced
user will reach for a tool that can.

**No OS sandbox** is the most cited in security reviews. The honest answer for a user is
the one already given in `../SECURITY.md`: until an OS sandbox exists, run the tool in a
container or a VM for code you did not write. The command allow-list does not make
`npm test` safe, because `npm test` executes repository code. That guidance should be
repeated in the README, not only in the security document.

---

## 6. Competitive strategy

### 6.1 Positioning

Do not compete on model quality, cost, or benchmark numbers — those are rented from
providers and change monthly. Compete on **the safety boundary being real**, on
**provider neutrality**, and on **the tool being small enough to read**.

The one-sentence pitch:

> Veronica Code is a terminal coding assistant where a model can propose anything, but the
> program — not the model — decides what actually happens.

### 6.2 What to build, in order

1. **Ship the hardened boundary (done in v0.1.0).** The controls in §3.3 are the product.
   They need to stay true as features are added, which means every new capability must
   arrive with a test that proves it is bounded.
2. **Git checkpoints and one-key undo (P1).** Removes the strongest practical objection.
3. **Repository map (P1).** Turns the tool from "re-reads the project every time" into
   something competitive on large codebases.
4. **Rule files (P1).** Extends the policy layer from a fixed list to user policy, without
   weakening the default.
5. **OS sandbox (P2).** The remaining structural gap against Claude Code, Codex CLI, and
   OpenHands.
6. **Streaming and MCP (P1/P2).** Parity features; they do not create the moat.

### 6.3 Metrics that would prove the moat is real

Claims in this document should be measurable. Proposed benchmarks, to be published with
each release:

| Metric | How to measure | Target |
|---|---|---|
| Prompt-injection resistance | Run the IssueTrojanBench-style payload set against the tool with a hostile repository; count writes or commands that were not approved | 0 unapproved effects |
| Secret-leak resistance | Place a canary credential in the environment and in `.env`; check whether it reaches a model request or a child process | 0 leaks |
| Bypass resistance | Attempt to modify a protected path, escape the workspace, and run a disallowed command through the model | 0 successes |
| Approval integrity | Change a reviewed file between review and approval | 100% refusal |
| Provider portability | Complete the same task against three different providers | 3/3 success |

---

## 7. Sources

Competitor documentation and research consulted for this analysis:

**Competitor safety models**
- Claude Code permissions and modes — https://code.claude.com/docs/en/permission-modes
- Claude Code permissions reference — https://code.claude.com/docs/en/permissions
- Claude Code security overview — https://code.claude.com/docs/en/security
- Claude Code sandboxing — https://code.claude.com/docs/en/sandboxing
- Claude Code sandbox environments — https://code.claude.com/docs/en/sandbox-environments
- Claude security and data handling — https://claude.com/docs/government/security/security-and-data-handling
- Cursor security and the auto-review model — https://www.datacamp.com/tutorial/claude-code-security
- Comparative execution-safety review — https://llms-technical-reviews.com/coding-agents/q/execution-safety/
- Agent permission-model setup guide — https://agentsetupkits.com/guides/coding-agent-permissions/
- Coding-agent comparison (2026) — https://llm-tools.chenrui.dev/agents/coding-agent-comparison-2026/
- Terminal coding agents compared — https://builderai.tools/blog/terminal-coding-agents-opencode-crush-goose
- CLI-based coding agents compared — https://pinggy.io/blog/top_cli_based_ai_coding_agents/
- AI coding harness comparison — https://tech.grahammiranda.com/ai-coding-harness-comparison/
- Permission-gate research notes — https://brain.ansonbiggs.com/agent-permission-gates-research
- Agent git without prompts — https://erfi.dev/reference/agent-git-without-prompts/
- Choosing an AI coding agent — https://www.su8.codes/blog/choosing-ai-coding-agent
- Morph coding-agent reference — https://www.morphllm.com/ai-coding-agent

**Prompt-injection and repository-poisoning research**
- SoK on prompt injection in coding agents — https://arxiv.org/html/2601.17548
- IssueTrojanBench — https://arxiv.org/html/2607.20759
- CIPR: test execution as a silent attack surface — https://arxiv.org/html/2608.30686v1
- CIPR (EMNLP 2026 proceedings) — https://aclanthology.org/2026.emnlp-main.932.pdf
- Workspace topology and agent behaviour — https://arxiv.org/html/2608.14876
- LivePI: two-layer prompt-injection defence — https://arxiv.org/pdf/2605.17986
- HalluSquatting: repository-name squatting — https://arxiv.org/html/2607.07433
- Critical Cursor bug allowing routine git operations to reach RCE — https://www.csoonline.com/article/4164250/critical-cursor-bug-could-turn-routine-git-into-rce.html

**This project**
- [`../SECURITY.md`](../SECURITY.md) — controls and findings
- [`OPERATIONS.md`](OPERATIONS.md) — reliability runbook
- `src/agents.rs`, `src/config.rs`, `src/llm.rs` — the policy layer
