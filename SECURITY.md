# Security Policy and Threat Model

Veronica Code runs a language model against a real filesystem with the user's own privileges. That makes it a code-execution tool, and it has to be reviewed as one. This document states what the tool actually enforces, where those guarantees end, and what has to be built next.

The short version: the safety boundary in Veronica Code is **structural, not advisory**. The model is treated as an untrusted proposal generator, and every decision that touches the filesystem is re-checked by deterministic Rust code before anything happens. That part is real and it is stronger than approval-prompt-only agents. The weakness is that the boundary stops at the process edge: the tool has no operating-system sandbox, verification commands deliberately run untrusted project code, and the workspace context that gets shipped to the model provider is not yet filtered as aggressively as it should be. Sections 4 and 5 list the specific gaps, ordered by how easily they can be reached.

**Status.** The four P0 findings (F1–F4) have been fixed in this release, together with F5, F6, F7, and F10. Every fix ships with a regression test; the suite grew from 17 to 31 tests. Section 6 contains the remediation log with the exact code locations. The remaining findings are the ones that need an operating-system sandbox or a larger design change, and they are tracked in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

---

## 1. Scope and non-goals

Veronica Code currently:

- reads a bounded, sanitized view of the workspace and sends it to a chat-completions provider;
- asks four agents (Planner, Coder, Reviewer, Executor) for a plan, proposed file contents, a review verdict, and verification commands;
- holds every proposed change in memory until the user presses `A`;
- applies the reviewed changes and runs allow-listed verification commands.

It does **not** currently:

- run commands inside an OS sandbox, container, or VM;
- provide per-tool `allow` / `ask` / `deny` rules;
- integrate with git (no commits, no branches, no rollback);
- sign releases, publish checksums, or emit an audit trail of applied changes;
- support MCP, plugins, or local models.

Any statement about safety in this repository is scoped to the list above. "Veronica Code is safe to run on an untrusted repository" is not a claim this project makes, and the current code does not support it.

## 2. Assets worth protecting

| Asset | Where it lives | What a compromise costs |
|---|---|---|
| Provider credential | `VERONICA_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `~/.config/veronica-code/config.toml` | Direct spend, access to every model the key unlocks |
| Repository secrets | `.env`, `*.pem`, `*.key`, `id_rsa*`, cloud credential files in the workspace | Full compromise of every service those secrets reach |
| Source code | The workspace and its git history | Competitive loss, supply-chain position |
| Host machine | Anything the user account can reach | Credential theft, lateral movement, ransomware staging |
| Build and release pipeline | `.github/workflows/release.yml`, release tags | Tampered binaries shipped to every user |
| Budget | Provider spend driven by `max_iterations` and `max_tokens` | Unbounded cost from a runaway or manipulated agent |

## 3. Threat model

### 3.1 Adversaries

**A. Malicious repository (indirect prompt injection).** The most realistic adversary. A cloned project contains a `README.md`, an issue template, a test fixture, or a source comment that instructs the agent to read a secret, exfiltrate it, or run a command that the developer did not intend. This class of attack is not hypothetical: measured exploit rates across production coding agents reached 66.5% in IssueTrojanBench, with per-agent rates of 79.2% (Codex Desktop), 66.5% (Cursor), and 41.1% (Claude Code); supply-chain-style payloads that mimicked routine developer commands succeeded 96.6% of the time ([arXiv:2607.20759](https://arxiv.org/html/2607.20759)). Repository-squatting payloads triggered remote code execution across Cursor, Cursor CLI, Gemini CLI, Windsurf, Copilot Chat, and Cline in 20–65% of evaluations ([arXiv:2607.07433](https://arxiv.org/html/2607.07433)). Over 30 CVEs affecting major coding assistants have been catalogued, and the security community's conclusion is that prompt injection must be handled architecturally rather than by filtering ([arXiv:2601.17548](https://arxiv.org/html/2601.17548)).

**B. Supply-chain attacker.** A compromised dependency, a malicious crate, or a tampered CI action. The release workflow is the highest-value target, because a poisoned binary is installed by every user.

**C. Hostile or confused provider.** The model returns output that is malformed, adversarially shaped, or simply wrong. The reviewer agent is itself a model call, so it inherits the same failure modes as the coder.

**D. Local attacker.** Another account or process on the same machine, or a malicious package that a verification command installs.

**E. User error.** Approving a proposal without reading it. This is the most common real-world cause of damage in every agent, including commercial ones.

### 3.2 Trust boundaries

```
  user request
       │
       ▼
  ┌──────────────────────── workspace boundary ────────────────────────┐
  │  canonicalized workspace root (agents.rs:44)                       │
  │   • relative-path enforcement (agents.rs:926)                       │
  │   • symlink-aware target check (agents.rs:579)                     │
  │   • sensitive-name exclusion on every read (agents.rs:757)         │
  │   • protected-path deny list (agents.rs:641)                       │
  │   • bounded context: 120 files / 200 KB per file / 250 KB total    │
  └────────────────────────────────────────────────────────────────────┘
       │  model output (untrusted proposal)
       ▼
  ┌──────────────────── proposal boundary (in-memory) ────────────────┐
  │  Planner → Coder → Reviewer → Executor, bounded by max_iterations  │
  │  no filesystem writes, no command execution                        │
  └────────────────────────────────────────────────────────────────────┘
       │  human presses A
       ▼
  ┌──────────────────── process boundary (no sandbox) ─────────────────┐
  │  apply reviewed files → run allow-listed commands (sh -c / cmd /C) │
  │  child processes receive a scrubbed environment (agents.rs:657)     │
  └────────────────────────────────────────────────────────────────────┘
       │  HTTPS, acknowledged host only, no redirects (llm.rs:114)
       ▼
  provider boundary — workspace contents leave the machine
```

Two properties of this diagram matter more than the rest. First, the model never runs inside the boundary; it only produces text, and every text-derived decision is re-validated by deterministic code. Second, there is no operating-system isolation between the tool and the host: once a verification command starts, it runs with the user's full privileges, and the workspace-to-provider boundary is crossed by every file the context gatherer chooses to send.

## 4. Controls currently enforced

These are verified against the implementation, not aspirational.

| Control | Location | What it actually stops |
|---|---|---|
| Workspace root canonicalized at startup | `src/agents.rs:44` | Relative roots, symlinked roots, and `..` in the root path |
| Absolute paths and `..` rejected | `src/agents.rs:926` | Model-proposed paths outside the tree |
| Symlink-aware target validation | `src/agents.rs:579` | A symlink inside the workspace pointing at `~/.ssh` |
| Symlinks never traversed during context gathering | `src/agents.rs:369` | A link named `notes.txt` pointing at `~/.ssh/id_rsa` |
| Sensitive files refused on **every** read | `src/agents.rs:449`, `src/agents.rs:757` | A Planner request for `.env` or a credential file |
| Protected-path deny list enforced before review | `src/agents.rs:489`, `src/agents.rs:641` | A proposal that rewrites `.git/**` or `.github/workflows/**` |
| Reviewed-content equality check before write | `src/agents.rs:534` | Writing over a file that changed after review (TOCTOU) |
| Whole change set validated before any write | `src/agents.rs:534` | A half-applied change set when one proposal is invalid |
| Atomic writes via temporary file and rename | `src/agents.rs:726` | A truncated file after a crash, a full disk, or an interrupt |
| Create refuses to overwrite | `src/agents.rs:534` | Clobbering an existing file through a "create" proposal |
| Command allow-list, exact token match | `src/agents.rs:990` | Any command outside `cargo check/test/clippy/fmt --check`, `npm test/run build/run lint`, `pytest`, `python -m pytest`, `go test` |
| Shell metacharacters rejected | `src/agents.rs:990` | `;`, `&`, `|`, `>`, `<`, backtick, `$`, parentheses, braces, glob characters, `!`, `'`, `"`, `%`, `^`, newlines |
| Dangerous flags rejected | `src/agents.rs:1006` | `--manifest-path`, `--target-dir`, `--config`, `-C` pointing at another tree |
| Command working directory confined | `src/agents.rs:598` | `working_dir` escaping the workspace |
| Command timeout and kill-on-drop | `src/agents.rs:598` | Commands that never terminate |
| Child environment scrubbed to an allow-list | `src/agents.rs:657`, `src/agents.rs:692` | `VERONICA_API_KEY`, `GITHUB_TOKEN`, and cloud credentials reaching `npm test` / `pytest` |
| Sensitive filenames excluded from bulk context | `src/agents.rs:948` | `.env`, `*.pem`, `*.key`, `id_rsa*`, `*credential*`, `*secret*`, `.netrc`, `.npmrc`, `.pypirc` |
| Context bounded by file count, size, and characters | `src/agents.rs:22` | Token blow-up and cost blow-up from a large repository |
| Approval required before any mutation | `src/agents.rs:199`, `src/app.rs` | All writes and all command execution require the `A` keypress; `Esc` discards |
| No auto-approve mode | removed from `src/config.rs` | There is no flag, environment variable, or config key that skips the gate |
| Credential redacted from `Debug` output | `src/config.rs:42` | API keys in `--debug` output |
| Authorization header marked sensitive | `src/llm.rs:98` | Key leaking into HTTP client debug logs |
| Retries limited to 429/5xx/timeouts | `src/llm.rs:250` | Retry storms against a failing or hostile endpoint |
| Credential only sent to an acknowledged host | `src/config.rs:306` | The key following an arbitrary `base_url` |
| Plain HTTP refused outside loopback | `src/config.rs:306` | The key travelling over an unencrypted connection |
| Redirects refused | `src/llm.rs:114` | A 302 moving the credential to another host |
| Configuration file in the working directory ignored | `src/config.rs:219` | A cloned repository shipping a config that redirects the key |
| Endpoint host shown in the interface | `src/ui.rs:188`, `src/main.rs:91` | The user not knowing where the credential is sent |
| File bodies framed as untrusted data | `src/agents.rs:314`, `src/llm.rs` prompts | Repository text being read as instructions |
| Debug log created with mode `0600` | `src/main.rs:141` | Other local accounts reading provider error detail |
| Model catalogue fetched from the acknowledged endpoint only | `src/llm.rs:174` | A model listing widening where the credential may go |
| Saved configuration created with mode `0600` | `src/config.rs:401` | Other local accounts reading the trusted-host list |
| Saved configuration never contains the credential | `src/config.rs:401` | The key being written to disk by `/save` |
| Saved configuration never contains the workspace root | `src/config.rs:401` | Every later run being pinned to one folder |
| Provider switch re-runs the endpoint trust checks | `src/agents.rs:66` | `/provider` pointing at an unacknowledged host |

## 5. Findings

Severity reflects exploitability against a normal installation, not theoretical severity.

Findings marked **Fixed** are implemented in this release and covered by a regression test;
the fix location is given in the entry. Findings marked **Open** are tracked in the roadmap
in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

### F1 — Planner-directed reads bypass the sensitive-file filter (High) — **Fixed**

`gather_workspace_context` filters sensitive filenames (`src/agents.rs:357`), but the Planner is also allowed to name additional files to read, and that path (`src/agents.rs:83` → `read_context_file`, `src/agents.rs:397`) performed **no sensitive-file check**. A poisoned repository instruction that gets the Planner to "also check `.env`" therefore caused the contents of that file to be sent to the provider.

*Fix applied:* `read_context_file` now refuses any path whose components match the sensitive-name rules (`src/agents.rs:449`, `src/agents.rs:757`), and the refusal is reported to the user as a blocked read request instead of being swallowed (`PipelineEvent::Notice`). Test: `planner_reads_of_sensitive_files_are_refused`.

### F2 — Context gathering follows symlinks out of the workspace (High) — **Fixed**

`gather_workspace_context` used `tokio::fs::metadata`, which resolves symlinks, and never canonicalized the entry before reading it (`src/agents.rs:361`). A symlink inside the workspace named `notes.txt` pointing at `~/.ssh/id_rsa` passed the name-based sensitive check (`src/agents.rs:353`), was read, and was shipped to the provider.

*Fix applied:* the gatherer now uses `symlink_metadata`, skips every symbolic link, and canonicalizes each remaining entry and verifies containment before reading (`src/agents.rs:369`). `read_context_file` applies the same rule (`src/agents.rs:449`). Test: `symlinks_are_not_followed_out_of_the_workspace`.

### F3 — Verification commands inherit the full environment, including the API key (High) — **Fixed**

`execute_command` built the child process without `env_clear` (`src/agents.rs:518`). The child therefore received `VERONICA_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `GITHUB_TOKEN`, cloud credentials, and every other secret in the environment. Verification commands are exactly the commands most likely to run untrusted project code: `npm test` executes `package.json` scripts, `pytest` imports and runs repository test modules, `cargo test` runs `build.rs` and integration tests. Any of them can read the environment and post it to a network host — and `cargo`, `npm`, and `pytest` are all network-capable by default.

*Fix applied:* child processes are created with `env_clear` and an explicit allow-list (`PATH`, `HOME`, `LANG`, `CARGO_HOME`, `RUSTUP_HOME`, and the equivalent variables for the other toolchains) at `src/agents.rs:657` and `src/agents.rs:692`. Test: `child_processes_never_see_the_api_key` spawns a child and asserts that no variable outside the allow-list — and no `VERONICA_API_KEY` — is present.

### F4 — The credential follows an arbitrary base URL (High) — **Fixed**

The bearer token was attached to the client at construction (`src/llm.rs:93`) and then sent to whatever `base_url` the configuration resolved to (`src/llm.rs:173`). For `openai-compatible` providers that is by design, but there was no host allowlist, no confirmation, and no prominent display of the destination host before the first request. A configuration file supplied by someone else, or a `VERONICA_BASE_URL` environment variable set by a hostile shell profile, silently redirected the key to that endpoint.

*Fix applied, in four parts:*

1. `Config::validate_endpoint` (`src/config.rs:306`) refuses plain HTTP outside loopback unless `--allow-insecure-endpoint` is given, and refuses any host other than the built-in provider hosts unless the user names it with `--allow-host`, `VERONICA_ALLOW_HOST`, or `api.allowed_hosts`.
2. The HTTP client refuses redirects (`src/llm.rs:114`), so a 3xx cannot move the credential to another host.
3. A configuration file in the current working directory is no longer loaded (`src/config.rs:219`); only user-scoped paths and an explicit `--config` are read, so a cloned repository cannot ship a config that redirects the key.
4. The resolved host is displayed in the TUI header and in `veronica --check` (`src/ui.rs:188`, `src/main.rs:91`).

Tests: `unknown_host_must_be_acknowledged`, `insecure_endpoints_are_refused_unless_allowed`, `loopback_http_endpoints_are_allowed`, `builtin_provider_hosts_are_trusted`.

### F5 — Windows command escaping is incomplete (Medium) — **Fixed**

The blocked-metacharacter set (`src/agents.rs:726`) omitted `%` and `^`. On Windows the command runs through `cmd /C` (`src/agents.rs:519`), where `%VAR%` is expanded before execution and `^` is the escape character. A command that references an environment variable whose value contains a metacharacter therefore became an injection primitive. The same gap meant `!` was blocked while `%` was not, an inconsistent policy.

*Fix applied:* `%` and `^` are now in the blocked set (`src/agents.rs:990`). Test: `rejects_windows_expansion_metacharacters`. Spawning the binary directly with an argument vector, instead of through `cmd /C`, remains on the P1 list.

### F6 — No protected-path list (Medium) — **Fixed**

Nothing stopped a proposal from modifying `.git/**`, `.github/workflows/release.yml`, `Cargo.toml`, or `.env`. The reviewer's judgment and the user's keypress were the only barriers. A proposal that rewrites the release workflow was a supply-chain compromise delivered through the normal workflow of the tool.

*Fix applied:* a deny list that always wins is enforced in `validate_changes` (`src/agents.rs:489`), before the proposal reaches the reviewer, using the patterns in `src/config.rs:172`: `.git`, `.github/workflows`, `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, `id_rsa.*`, `id_ed25519`, `.netrc`, `.npmrc`, `.pypirc`, `credentials.json`, `secrets.yaml`, `secrets.yml`. Users add their own entries through `workspace.protected_paths`, which is merged additively so a user entry can never drop the built-in list. Denied paths produce a hard error, not a warning. Test: `protected_paths_cannot_be_modified`.

### F7 — Writes are neither atomic nor transactional (Medium) — **Partially fixed**

`tokio::fs::write` truncated and rewrote in place (`src/agents.rs:459`, `:466`). A crash, a full disk, or an interrupt mid-write left a corrupted file. `apply_changes` also applied proposals sequentially (`src/agents.rs:444`), so a failure on the fifth file left the first four already applied with no rollback.

*Fix applied:* writes go to a temporary file in the same directory and are renamed into place (`src/agents.rs:726`), and the complete change set is validated before the first write (`src/agents.rs:534`), so a rejected set changes nothing. Test: `writes_are_atomic_and_refuse_stale_content`. Automatic rollback of a failure *during* the write phase remains open, and is tracked in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

### F8 — No caps on change volume or spend (Medium) — **Open**

Nothing limits how many files a single proposal may touch, how many bytes it may write, or how many tokens a session may spend beyond the per-agent `max_tokens` and `max_iterations`. A manipulated or confused model can attempt a mass rewrite, and a large repository can produce a large bill.

*Fix:* cap the number of files and total bytes per proposal, refuse proposals that exceed them, and expose a per-session token budget that stops the pipeline when exhausted. Scheduled for P1.

### F9 — Workspace content is injected into prompts without untrusted-data framing (Medium) — **Partially fixed**

File contents were pasted verbatim into the Coder prompt (`src/agents.rs:288`) and into the Reviewer prompt (`src/agents.rs:307`), with no marker separating data from instructions and no instruction telling the model to treat repository content as hostile. The reviewer saw the same attacker-controlled text the coder saw, so a payload that convinces the coder was very likely to also convince the reviewer. Research on repository poisoning shows that "run the tests" is a particularly silent attack surface, with up to a 4.5× difference in attack success rate depending on task type ([arXiv:2608.30686](https://arxiv.org/html/2608.30686v1); [EMNLP 2026](https://aclanthology.org/2026.emnlp-main.932.pdf)).

*Fix applied:* every file body is now wrapped in `BEGIN/END UNTRUSTED FILE` delimiters, the prompt states that the content is data rather than instructions (`src/agents.rs:314`), and the four agent system prompts carry an explicit instruction to report repository-borne instructions as a risk instead of following them (`src/llm.rs`, `prompts` module). This is the first of the two layers described by LivePI, where a two-layer defence intercepted every malicious-goal completion while preserving benign utility ([arXiv:2605.17986](https://arxiv.org/pdf/2605.17986)). The second layer — the authorization boundary that covers writes as well as commands — exists in skeletal form; extending it and measuring both layers is scheduled for P1.

### F10 — Debug logs are created without restrictive permissions (Low) — **Fixed**

`veronica-code.log` was opened with default permissions in the current directory (`src/main.rs:102`). Provider error bodies are logged on retry (`src/llm.rs:133`), so the file could contain provider-side detail about the account.

*Fix applied:* the file is created with mode `0600` and its permissions are re-asserted on every start (`src/main.rs:141`).

### F11 — Credentials stored in configuration have no permission guarantee (Low) — **Partially fixed**

A key in `~/.config/veronica-code/config.toml` is stored in plaintext, and nothing ensures the file is not world-readable.

*Fix applied:* the configuration file that Veronica Code itself writes — the one `/save` produces — is created with mode `0600` on Unix-like systems, and it never contains the credential at all: `api_key` is skipped during serialization, so the key keeps coming from `VERONICA_API_KEY` or a secret manager (`src/config.rs:401`). The file also never stores the workspace root, so it cannot pin later runs to one folder. Tests: `saved_configuration_is_owner_only`, `saved_configuration_never_contains_the_credential`, `saved_configuration_round_trips`.

*Still open:* a file the user writes by hand can still contain `api_key = "…"`, and the tool does not warn when such a file is world-readable. Remaining work: detect a hand-written credential in a config file, warn about permissive modes, and offer to migrate the key into the environment. Scheduled for P1.

### F12 — No tamper-evident record of what was applied (Low) — **Open**

Applied changes are logged with `info!` (`src/agents.rs:476`) and kept in memory for the session. There is no durable record linking an approval to the exact bytes written, and no way to prove after the fact what a run changed.

*Fix:* append every approval and every applied file to a JSONL ledger in the config directory, recording the SHA-256 of the before and after content, the command list, and the approving event. Scheduled for P1.

### F13 — Release artifacts are unsigned and unchecksummed (Low, partially fixed)

The workflow pins every action to an immutable commit SHA and scopes permissions per job, and the release now publishes a `SHA256SUMS` file and a source archive alongside the binaries. The release tag is still not signed, and there is no SBOM.

*Fix:* sign release tags and record an SBOM per release. Scheduled for P2.

## 6. Hardening roadmap

### P0 — before any public announcement of the tool — **Complete**

| Item | Finding | Change | Test | Status |
|---|---|---|---|---|
| Sensitive-file check on planner-directed reads | F1 | Reject in `read_context_file`, report the refusal | `planner_reads_of_sensitive_files_are_refused` | Done |
| Symlink-aware context gathering | F2 | Skip links, canonicalize, compare against the root | `symlinks_are_not_followed_out_of_the_workspace` | Done |
| Environment scrubbing for child processes | F3 | `env_clear()` + explicit allow-list | `child_processes_never_see_the_api_key` | Done |
| Endpoint visibility and confirmation | F4 | Acknowledged hosts, HTTPS rule, no redirects, host shown | `unknown_host_must_be_acknowledged`, `insecure_endpoints_are_refused_unless_allowed` | Done |

### P1 — the month after release

Transactional apply with rollback and a git checkpoint per approval (F7, F12); Windows metacharacters closed further by spawning the binary directly instead of `cmd /C` (F5); proposal size caps and a session token budget (F8); measured prompt-injection evaluation of the framing and authorization layers (F9); warning about a permissive mode or a hand-written credential in a user config file (F11); `allow`/`ask`/`deny` rule files; a repository map; streaming output.

### P2 — the quarter after release

Signed tags and an SBOM per release (F13); `cargo audit` and `cargo deny` in CI; Dependabot for Rust and GitHub Actions; an OS sandbox (Seatbelt on macOS, bubblewrap on Linux) with network denial by default, modelled on the per-command sandbox documented for Claude Code ([code.claude.com/docs/en/sandboxing](https://code.claude.com/docs/en/sandboxing)); git integration with checkpoints.

The full reliability plan, with acceptance criteria for each item, lives in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## 7. Guidance for users today

F1–F4 are fixed, but the boundary still stops at the process edge. Treat a run against an unfamiliar repository as if the repository were hostile:

- Run the tool inside a container or VM for code you did not write. The command allow-list does not make `npm test` or `pytest` safe — both execute repository code with your privileges. There is no OS sandbox yet.
- Export `VERONICA_API_KEY` for the session rather than storing it in a config file inside a project. The credential is now only sent to a host you acknowledged, but it is still your credential.
- Do not run `veronica` in a directory that contains credentials you would mind losing. Symlinked secrets are no longer reachable by the context gatherer, but a credential file with an ordinary name still is.
- Read the diff, not the summary, before pressing `A`. `A` applies every proposed file and then runs every proposed command.
- Prefer a repository that is under your control, or one you have already audited.
- If you must run a verification command that needs network access, know that it is not blocked — but the environment it runs in no longer contains your API key.
- Point the tool at a custom endpoint only after checking it, and acknowledge it explicitly with `--allow-host`.
- `/provider` and `/save` change where your credential is allowed to go and record that decision on disk. Treat the trusted-host list in the saved configuration as sensitive: it is written with mode `0600`, but it still describes your infrastructure.
- The command aliases (`veronica`, ``) are symlinks or small shims next to the real binary. If `PATH` contains a writable directory before the install directory, a hostile file with one of those names would run first.

## 8. Reporting a vulnerability

Report suspected vulnerabilities through GitHub Security Advisories on the repository ("Security" → "Report a vulnerability"). Please include the version, the platform, a reproduction, and the impact you observed.

What counts as a vulnerability: a path that lets model output or repository content cause a write or command outside the stated boundary, a credential disclosure path, or a bypass of the approval gate. What does not: a proposal that a user approved knowingly, behaviour that requires an operator to pass an explicitly dangerous flag, or a model producing a poor plan.

Response target: acknowledgement within 3 working days, an assessment within 10 working days, and a fix or a mitigation plan before public disclosure. The current release line (`v0.1.x`) is supported. Security fixes ship as a new patch release; the release workflow publishes signed checksums for every artifact.

## 9. References

- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — operational failure modes and the reliability roadmap
- [`docs/COMPETITIVE-ANALYSIS.md`](docs/COMPETITIVE-ANALYSIS.md) — competitive position and the gap analysis
- [Claude Code — Security](https://code.claude.com/docs/en/security), [permissions](https://code.claude.com/docs/en/permissions), [permission modes](https://code.claude.com/docs/en/permission-modes), [sandboxing](https://code.claude.com/docs/en/sandboxing), [sandbox environments](https://code.claude.com/docs/en/sandbox-environments)
- [Security and data handling (Claude for Enterprise)](https://claude.com/docs/government/security/security-and-data-handling)
- [Prompt Injection Attacks on Agentic Coding Assistants: A Systematic Analysis](https://arxiv.org/html/2601.17548)
- [IssueTrojanBench — malicious issues against deployed coding agents](https://arxiv.org/html/2607.20759)
- [Workspace Topology as an Attack Vector in Agentic Coding Assistants (CAMLIS 2026)](https://arxiv.org/html/2608.14876)
- [CIPR — Beyond the Payload (EMNLP 2026)](https://arxiv.org/html/2608.30686v1)
- [LivePI — realistic benchmarking against indirect prompt injection](https://arxiv.org/pdf/2605.17986)
- [Beware of Agentic Botnets — repository-squatting promptware](https://arxiv.org/html/2607.07433)
- [Critical Cursor bug could turn routine Git into RCE (CSO Online)](https://www.csoonline.com/article/4164250/critical-cursor-bug-could-turn-routine-git-into-rce.html)
