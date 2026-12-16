# Operations and Reliability

**Scope.** How Veronica Code behaves when things go wrong: provider outages, rate limits,
malformed model output, concurrent edits, interrupted writes, credential problems, and
release failures. This document is the runbook: what can break, what the tool does about
it, what it deliberately does not do, and what is still on the roadmap.

Companion documents:

- [`../SECURITY.md`](../SECURITY.md) — threat model and security controls.
- [`COMPETITIVE-ANALYSIS.md`](COMPETITIVE-ANALYSIS.md) — market position and roadmap.

---

## 1. Design principle

> The tool must fail *closed* and *loudly*.

- **Closed**: a failure never degrades into "the model decides". If a check cannot be
  evaluated, the operation is refused.
- **Loud**: every refusal, block, and safety notice is visible in the interface, not
  silently swallowed.

The single most common failure mode in this category of tool is a safety control that
fails open — a path check that returns `false` on error, a timeout that falls back to
"assume it is fine", a retry that changes the payload. Every control in this codebase is
written so that the error branch refuses.

---

## 2. Failure-mode matrix

| # | Failure | Detection | Built-in response | Residual risk | Roadmap |
|---|---|---|---|---|---|
| 1 | Provider returns HTTP 429 | `LlmError::Api { status: 429 }` | Retry with exponential backoff (1s, 2s, 4s), up to 3 attempts per agent call (`src/llm.rs:250`) | Sustained rate limiting ends the run with a clear error | Longer backoff with jitter, resumable sessions |
| 2 | Provider returns 5xx | `LlmError::Api { status }` | Same retry path as above | A provider outage longer than the retry budget fails the run | Circuit breaker across agents |
| 3 | Request times out | `LlmError::Timeout` | Retried, then surfaced with the configured timeout in the message | A slow but working provider is indistinguishable from a hung one | Streaming, which surfaces progress |
| 4 | Credential missing or rejected | `LlmError::Authentication` on 401/403 | **Not retried.** The run stops with "authentication failed; check VERONICA_API_KEY" | — | — |
| 5 | Model returns malformed JSON | `serde_json` error in `extract_json` | Three-stage extraction: raw parse, fenced-block strip, embedded `{…}` scan | A model that emits prose with no JSON object fails the run | Schema-guided retry with a repair prompt |
| 6 | Model returns an empty message | `LlmError::InvalidResponse` | Not retried; reported as "provider returned no usable response" | — | — |
| 7 | Model asks for a forbidden file (`.env`) | `read_context_file` refusal | The read is refused **and** reported to the user as a blocked request | — | — |
| 8 | Model proposes a protected path | `validate_changes` refusal | The proposal is rejected before the Reviewer ever sees it | — | — |
| 9 | Model proposes a command outside the allow-list | `is_allowed_command` | The command is dropped during preparation, so it never reaches the approval prompt | A dropped command is visible in the Execution tab | Show dropped commands explicitly in the TUI |
| 10 | File changed after review | Content comparison in `apply_changes` | The apply is refused: "file changed since review" | The user must re-run the task | Show a diff of what changed |
| 11 | Write interrupted (crash, full disk) | — | Writes go to a temporary file in the same directory and are renamed into place; a partial file never replaces a good one | The temporary file can be left behind after a hard kill | Cleanup sweep at startup |
| 12 | One file in a change set fails | Pre-validation pass | The whole set is validated before anything is written, so a rejected set changes nothing | A failure *during* the write phase leaves earlier files applied | Transactional apply with automatic rollback |
| 13 | Concurrent edit by another tool | Same as #10 | Refused | — | — |
| 14 | Symlink pointing outside the workspace | `symlink_metadata` + canonicalisation | The link is never traversed and never read | — | — |
| 15 | Secret in the environment | `ENV_ALLOWLIST` | Child processes receive only allow-listed variables | Repository code still runs with the user's privileges | OS sandbox (P2) |
| 16 | Huge repository | Context bounds: 120 files, 200 KB per file, 250 000 characters total | Context is truncated deterministically | Relevant files may be omitted | Repository map (P1) |
| 17 | Model loops on the same task | `max_iterations` (default 3, max 20) | The run ends with "reviewer rejected the changes" | — | Cost and repetition detection |
| 18 | Provider returns an unexpected contract | `serde` deserialisation of the agent contract | The run fails with a contract error naming the agent | — | Schema-driven repair |
| 19 | Terminal resized or SIGWINCH | `Event::Resize` | The TUI re-lays out and redraws | — | — |
| 20 | User cancels mid-run | Esc | The in-flight task is aborted; no pending change is applied; the terminal is restored | — | — |
| 21 | User quits with Ctrl+C | `Ctrl+C` | The terminal is restored to its original state before exit | — | — |
| 22 | Panic in a background task | Tokio task join | The pipeline error is converted into a visible `Failed` state; the TUI stays alive | — | Panic hook with a clean restore |
| 23 | Disk full during write | `write` error | The error propagates and the run stops; the previous file is intact (atomic rename) | The temporary file may remain | Cleanup sweep |
| 24 | Config file in the current directory | Config discovery | Ignored — only user-scoped config paths and `--config` are read | A user who expects local config must pass `--config` explicitly | Document in the README |
| 25 | CI build fails on one target | Release workflow matrix | `fail-fast: false`, so all targets are attempted and the failing one is named | The release is skipped until every target succeeds | Per-target artifact publishing |
| 26 | CI runner capacity exhausted | Job stays queued | A job may be cancelled after a long queue wait | The release is delayed or skipped | Fewer, larger runner requests (implemented: one job per OS) |
| 27 | Provider has no `/models` endpoint | `LlmError::Api` or `InvalidResponse` from `list_models` | The failure is reported in the chat; the current model keeps working | The user must type the model identifier by hand | Fallback to a cached catalogue (P1) |
| 28 | Model listing returns an unknown shape | `parse_models_response` | Both `{"data": […]}` and a bare array are accepted; entries without an identifier are dropped | A provider with a third shape shows no models | Schema probing (P1) |
| 29 | The saved configuration cannot be written | `Config::save` error | The error is reported in the chat; the running session keeps its settings | Settings are lost when the session ends | — |
| 30 | The saved configuration is too permissive | — | The file is created with mode `0600` on Unix-like systems | A hand-written config file may still be world-readable | Warn on permissive modes (P1, F11) |
| 31 | The command alias is missing after install | `command -v veronica` | The installer creates the alias beside the binary; the bundle assets ship it too | A `PATH` that does not contain the install directory | — |

---

## 3. Operational guarantees

These are properties the code guarantees today. Each is backed by a test.

| Guarantee | Mechanism | Test |
|---|---|---|
| No file outside the workspace is ever written | `safe_relative_path` + `ensure_safe_target` + canonical containment | `rejects_parent_traversal`, `writes_are_atomic_and_refuse_stale_content` |
| No sensitive file is ever sent to the provider | `is_sensitive_path` on both automatic and Planner-directed reads | `planner_reads_of_sensitive_files_are_refused`, `sensitive_paths_are_detected_in_any_component` |
| No symlink is followed out of the workspace | `symlink_metadata` + canonicalisation | `symlinks_are_not_followed_out_of_the_workspace` |
| No protected path is ever modified | Deny list checked in `validate_changes` | `protected_paths_cannot_be_modified` |
| No command outside the allow-list is ever run | `is_allowed_command` at preparation **and** at execution | `only_allows_verification_commands`, `rejects_shell_injection_in_allowed_prefix` |
| The API credential never reaches a child process | `env_clear` + allow-list | `child_processes_never_see_the_api_key` |
| The API credential only reaches an acknowledged host | `validate_endpoint` + no redirects | `unknown_host_must_be_acknowledged`, `insecure_endpoints_are_refused_unless_allowed` |
| A reviewed file that changed is never overwritten | Content equality before apply | `writes_are_atomic_and_refuse_stale_content` |
| A partial write never replaces a good file | Temporary file + rename | `writes_are_atomic_and_refuse_stale_content` |
| The saved configuration never holds the credential | `api_key` skipped during serialization | `saved_configuration_never_contains_the_credential` |
| The saved configuration is readable only by its owner | Created with mode `0600` on Unix | `saved_configuration_is_owner_only` |
| The terminal is always restored | Idempotent restore in the TUI lifecycle | PTY smoke test |

---

## 4. Runbook

### 4.1 "It says the configuration is invalid"

The most common first-run failure, now caused by a deliberate control.

| Message | Cause | Fix |
|---|---|---|
| `refusing to send the API credential to '<host>'` | A custom endpoint that was never acknowledged | `--allow-host <host>`, `VERONICA_ALLOW_HOST=<host>`, or `api.allowed_hosts = ["<host>"]` in the config |
| `refusing to use the insecure endpoint '<url>'` | Plain HTTP to a non-loopback host | Use HTTPS, point at `127.0.0.1` for a local model, or pass `--allow-insecure-endpoint` |
| `base_url is required for provider 'openai-compatible'` | The provider needs an explicit endpoint | Set `base_url` in the config or pass `VERONICA_BASE_URL` |
| `unsupported provider '<name>'` | Unknown provider name | Use `openrouter`, `openai`, or `openai-compatible` |

### 4.2 "The model never sees my file"

The file was refused. Look for the *Blocked read request(s)* notice in the chat — it names
the path and the reason. Common causes:

- the path or one of its components matches a sensitive-name rule (`.env`, `*.key`, …);
- the path is under a protected path (`.git/**`, `.github/workflows/**`);
- the path is a symbolic link;
- the path escapes the workspace.

To read a file the rules block by name, add it to `workspace.protected_paths`… no — to
*unblock* it you cannot: the sensitive-name rules are fixed. This is intentional. If a
legitimate file is blocked, the rule needs to be changed in the source, with a test.

### 4.3 "My change was rejected"

Distinguish the three rejection points by the message:

| Message | Rejected by | What to do |
|---|---|---|
| `refusing to change the protected path …` | Deny list, before review | Change the task, or consciously edit that file yourself |
| `file changed since review: …` | Stale-content check at apply time | Re-run the task so the proposal is rebuilt against the current file |
| `refusing to create existing file …` | Create-vs-modify confusion | Re-run and let the tool modify instead of create |

### 4.4 "A command did not run"

Only allow-listed verification commands run: `cargo check`, `cargo test`, `cargo clippy`,
`cargo fmt -- --check`, `npm test`, `npm run build`, `npm run lint`, `pytest`,
`python -m pytest`, `go test`. Everything else is dropped during preparation.

If a command you expected is missing, it is usually because it contained a shell
metacharacter, referenced a path outside the workspace, or used a flag that could redirect
the build (`--manifest-path`, `--target-dir`, `--config`, `-C`). The dropped command is not
currently shown in the interface; this is on the P1 list.

### 4.5 "The provider keeps failing"

1. Check the endpoint host shown in the TUI header and in `veronica --check`.
2. Check the key: `VERONICA_API_KEY`, or the provider-specific variable, or the config.
3. 401/403 is never retried — the key is wrong.
4. 429/5xx is retried three times per agent call with backoff. A four-agent pipeline can
   therefore make up to twelve requests per iteration.
5. For persistent rate limits, lower `max_iterations` or switch models.

### 4.6 "`/models` says the provider has no model list"

The tool asks the provider for `GET <base_url>/models`. A provider that does not implement
that endpoint answers with 404 or with a body the tool cannot read, and the chat reports
`could not list models: …`. The current model keeps working — only the catalogue is
unavailable.

Fix it in one of two ways:

- switch to a provider that publishes a catalogue (OpenRouter and OpenAI do);
- type the model identifier yourself: `/model <model-id>`.

The endpoint has to be the same one the chat calls use. A proxy that forwards
`/chat/completions` but blocks `/models` will produce exactly this message.

### 4.7 "The alias does not work"

```bash
command -v veronica  veronica
```

If nothing is found, the install directory is not on the `PATH`:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

If `veronica` works but `veronica` does not, the alias was never created — reinstall with
`install.sh`, or create it by hand:

```bash
ln -sf "$(command -v veronica)" ~/.local/bin/veronica
ln -sf "$(command -v veronica)" ~/.local/bin/
```

All three names are the same binary. The name you type is the name shown in the help text
and the version line.

### 4.8 Release procedure

1. `cargo fmt --all -- --check`
2. `cargo check --all-targets`
3. `cargo test --all-targets`
4. `cargo clippy --all-targets -- -D warnings`
5. `cargo build --release --bin veronica`
6. Update `SECURITY.md` and `docs/` if the change affects them.
7. Commit, push `main`, move the tag, push the tag.

The release workflow builds every target on one runner per operating system, publishes
`SHA256SUMS` and a source archive alongside the binaries, and refuses to publish if any
target fails. macOS runners are the most common source of queue delay; the workflow was
restructured to make a single macOS request rather than two.

Each platform also gets a bundle that carries the command aliases: a tarball with the
binary plus the `veronica` and `` symlinks on macOS and Linux, and a zip with
`veronica.exe` plus the two `.cmd` shims on Windows. The bundles are checksummed together with
the rest of the release.

---

## 5. Reliability roadmap

Each item states the failure it removes and how it will be verified.

### P1 — the month after release

| Item | Removes | Verification |
|---|---|---|
| Git checkpoints and one-key undo | Failure #12 residual risk; the strongest objection in `COMPETITIVE-ANALYSIS.md` | Undo restores byte-identical content for create, modify, and delete |
| Session token and wall-clock budget | Failure #17 residual risk | A run that exceeds the budget stops before the next model call |
| Rule files (`allow`/`ask`/`deny`) | The need to change code to express project policy | A rule file narrows or widens exactly one command class; default rules still apply when a file is absent |
| Repository map | Failure #16 | The same task on a large repository uses fewer tokens than the file-bounds path |
| Streaming output | Failure #3 | Tokens appear while the request is in flight; cancel works mid-stream |
| Audit ledger (JSONL, SHA-256 of before/after) | The absence of proof of what was applied | The ledger entry matches the file content byte-for-byte |
| Dropped-command visibility | Failure #9 | Every command the Executor proposed is visible, with the reason it was dropped |
| Warning about a permissive or hand-written credential config | Failure #30 residual risk; F11 | A config the user wrote with an `api_key` is reported, with its file mode |
| Cached model catalogue | Failure #27 | The catalogue survives a provider outage, and the cache expires on a schedule |
| Startup cleanup of `*.veronica-tmp` | Failure #11 residual risk | A leftover temporary file is removed on the next run |
| Direct argv spawning on Windows | The `cmd /C` injection surface | A command containing `%` or `^` can never reach a shell |

### P2 — the quarter after release

| Item | Removes | Verification |
|---|---|---|
| OS sandbox (Seatbelt on macOS, bubblewrap on Linux) with network denial by default | The largest residual risk: repository code running with the user's privileges | A sandboxed run cannot read `~/.ssh` or open a socket |
| Transactional apply with rollback | Failure #12 residual risk | An induced failure on the last file leaves the workspace unchanged |
| `cargo audit` / `cargo deny` in CI | Dependency vulnerabilities | The pipeline fails on a known advisory |
| SBOM per release | Supply-chain transparency for downstream users | Each release contains an SBOM |
| Signed tags | F13 in `SECURITY.md` | `git verify-tag` succeeds for a release tag |
| Dependabot for Rust and Actions | Stale pinned dependencies | A weekly job proposes updates; the pinned SHAs are updated deliberately |

---

## 6. Telemetry and privacy

Veronica Code sends nothing to anyone except the provider endpoint the user configured.

- No analytics, no crash reporting, no usage counters, no update pings.
- No background process, no daemon, no scheduled task.
- The optional debug log (`veronica-code.log`) is local, created with mode `0600`, and is
  the only file the tool writes outside the workspace.
- `Debug` output for the configuration redacts the API key, and the `Authorization`
  header is marked sensitive so it does not appear in HTTP client logs.

The one unavoidable disclosure is the one every coding agent has: the model request
contains the file contents the task needs. The sensitive-file and protected-path rules
exist to bound exactly that disclosure.

---

## 7. Sources

- [`../SECURITY.md`](../SECURITY.md) — findings F1–F13 referenced above
- [`COMPETITIVE-ANALYSIS.md`](COMPETITIVE-ANALYSIS.md) — gap analysis
- `src/agents.rs`, `src/config.rs`, `src/llm.rs`, `src/app.rs`, `src/tui.rs` — implementation
