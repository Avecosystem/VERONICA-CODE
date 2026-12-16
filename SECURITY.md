# Security model

Veronica Code runs an AI model against your filesystem and your shell. The
model is not trusted. Every capability is therefore either **read-only by
construction** or **gated behind an explicit human decision**.

The goal is not "the model cannot do bad things". The goal is: **the model can
only propose, and a human decides.**

---

## 1. Trust boundaries

| Zone | Trust | Notes |
| --- | --- | --- |
| The model and its output | **untrusted** | treated as data, never as instructions |
| The workspace files | semi-trusted | read freely, written only with approval |
| The human at the keyboard | **trusted** | the only actor allowed to change the machine |
| The provider endpoint | trusted only after acknowledgement | the credential follows the host |
| Child processes | untrusted | get a filtered environment, no shell, no secrets |

## 2. The approval gate

Two kinds of action need a human decision, and both are presented in the TUI
with enough context to make the decision:

1. **File writes** — path, purpose and a preview of the first lines.
2. **Command execution** — the exact command line and the working directory.

Denials are not fatal. The agent is told that the proposal was declined and
continues with the rest of the plan.

There is **no auto-approve mode and no "yes to everything" flag.** The gate is
the product.

## 3. Choosing the workspace

The workspace is the whole security boundary, so it is chosen explicitly:

- on the first run the TUI asks: use the launch folder, or type a path;
- a path that does not exist is only created after a second confirmation;
- the chosen folder is printed in the top bar, the footer and the prompt card,
  so the screen always says which folder the next task may touch;
- `/workspace` changes it, `--workspace <dir>` skips the question, and the
  launchers pass an explicit folder.

The folder is resolved with `realpath` before it becomes the root. Every later
path check is relative to that resolved root, so switching workspaces cannot
leave a check pointing at the old one.

### Project instructions and `@file` mentions

Before the first turn an agent reads `AGENTS.md`, `VERONICA.md` or
`.veronica/instructions.md` if present, in that order. A prompt may attach up to
five files with `@relative/path`; each is cut to 12,000 characters. Both use the
same path guard as every other read, so a symlink, an absolute path outside the
root or a sensitive file is refused and simply left out of the prompt.

## 4. File-system controls

| Control | Implementation |
| --- | --- |
| Workspace containment | every path is resolved against the workspace root; `..` traversal and absolute paths outside the root are refused |
| Symlink safety | the nearest existing ancestor is resolved with `realpath` and checked against the root, so a link cannot escape the workspace |
| Sensitive-file refusal | `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `id_rsa`, `.npmrc`, `.pypirc`, `.netrc`, `credentials.json`, `service-account*.json`, `.ssh/`, `.aws/`, `.gnupg/`, `.kube/`, `.docker/` and friends are never read, written or sent to the model |
| Atomic writes | a temporary file in the same directory is written and then renamed, so an interrupted run cannot leave a half-written file |
| Write size limit | a single write is capped at 2 MB |

## 5. Command controls

Commands are checked **before** you are asked to approve them, and are executed
**without a shell**.

- **Allow-list** — only verification commands may run: `npm test`,
  `npm run test|lint|typecheck|check|build`, `cargo test|check|build|clippy`,
  `cargo fmt --check`, `pytest`, `go test|vet`, `tsc --noEmit`, `eslint`,
  `vitest run`, `jest`, `make test|check|lint`, `ruff check`, `mypy`,
  `black --check`, `flake8`, `dotnet test`, `mvn test`, `gradle test`, and the
  read-only git verbs (`status`, `diff`, `log`, `show`, `ls-files`).
- **Never allowed** — `rm`, `curl`, `wget`, `sudo`, `ssh`, `scp`, `dd`, `mkfs`,
  `shutdown`, package installers, `git push`, `git commit`, `git reset`.
- **Shell metacharacters are rejected**: `; & | > < \` $ ( ) { }` and newlines.
  Because commands are spawned directly, chaining, redirection and substitution
  do not exist.
- **Path escapes are rejected**: an argument containing a `..` segment is
  refused.
- **Timeout** — a command that runs longer than the configured limit is killed.

## 6. Credential handling

| Control | Implementation |
| --- | --- |
| Storage | the API key is stored in the platform config file, created with mode `0600` on POSIX systems |
| No command-line key | there is no `--api-key` flag; a key in the command line ends up in shell history and in the process list |
| No logging | the debug log redacts anything that looks like a credential before writing it, and the log file is `0600` |
| No child inheritance | child processes receive a small environment allow-list; variables whose name contains `key`, `token`, `secret`, `password`, `credential`, `auth`, `session` or `cookie` are dropped |
| No model exposure | credential files are never read, so they never enter the model context |
| No redirects | the HTTP client refuses to follow redirects, so a trusted host cannot bounce the credential to another host |

## 7. Endpoint trust

The credential is only sent to a host you know about.

- **Built-in providers** are trusted: `api.openai.com`, `openrouter.ai`,
  `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.deepseek.com`,
  `api.groq.com`, `api.together.xyz`, `api.fireworks.ai`, `api.mistral.ai`,
  `api.cohere.ai`, `api.x.ai`.
- **Loopback** is trusted, which makes local models (Ollama, LM Studio) work
  without ceremony.
- **Everything else must be acknowledged**: `--allow-host <host>`,
  `VERONICA_ALLOW_HOST` or the saved configuration.
- **Plain HTTP is refused** for anything except loopback.

## 8. Provider traffic

- Gemini's key travels in the `x-goog-api-key` header, never as a query
  parameter, so it does not end up in access logs or `Referer` headers.
- Anthropic's key travels in the `x-api-key` header together with a pinned
  `anthropic-version`.
- Retryable failures (network errors, 408/429/5xx) are retried with
  exponential backoff and jitter, honouring `Retry-After`. A failure never
  crashes the CLI; it is reported in the UI and the run stops cleanly.

## 9. Known limitations

Honest list of what this release does **not** do:

- There is **no OS-level sandbox**. The approval gate is a policy layer inside
  the application, not a kernel boundary. A bug in the path resolver would
  still be a bug.
- There is **no git rollback**. Changes are not committed, stashed or reverted
  automatically; use version control.
- There is **no repository map**. The agents read what they are told to read;
  they do not build an index of the project.
- There is **no streaming output**. A stage completes before the next begins.
- There is **no MCP support** and no plugin system yet.
- The provider still sees the code you ask it to read. Sensitive files are
  filtered locally, but the model provider is outside this boundary.

## 10. Reporting a vulnerability

Please open a security advisory on the repository rather than a public issue.
Include the version, the platform, and a reproduction if you have one.
