# Operations

Runbook for Veronica Code: the failures you are likely to hit, what causes
them, and what to do.

---

## 1. First run

| Symptom | Cause | Fix |
| --- | --- | --- |
| The setup wizard appears every time | the config file could not be written | check that the config directory exists and is writable: `node -e "console.log(require('os').homedir())"` |
| `EACCES: permission denied` on the config directory | a read-only home directory | set `VERONICA_API_KEY` in the environment instead of using the wizard |
| The wizard accepts the key but `/status` says `api key: missing` | the key was pasted with trailing whitespace or the save failed | re-run the wizard, or set `VERONICA_API_KEY` |

## 2. Providers

### `Authentication failed (401)`

The key is wrong, expired, or belongs to a different provider. Check it in the
provider's dashboard and make sure the provider in `/status` matches.

### `Access denied (403)`

The key is valid but not allowed to use that model. Some providers also require
a referral or a credit balance. Try a different model with `/models` and
`/use`.

### `Endpoint or model not found (404)`

The base URL is wrong. It must include the API version:

- OpenRouter → `https://openrouter.ai/api/v1`
- OpenAI → `https://api.openai.com/v1`
- Anthropic → `https://api.anthropic.com/v1`
- Gemini → `https://generativelanguage.googleapis.com/v1beta`

### `Refusing to send the API credential to "…"`

A host that is not a built-in provider. Acknowledge it once:

```bash
veronica --allow-host my-gateway.internal
# or
export VERONICA_ALLOW_HOST=my-gateway.internal
```

Loopback addresses are trusted automatically, so local models need no extra
step.

### `Plain HTTP is refused for "…"`

Plain HTTP is only allowed for loopback. Use HTTPS, or point the endpoint at
`http://127.0.0.1:port/v1`.

### `The provider returned a response that is not valid JSON`

The endpoint is not an OpenAI-compatible chat-completions API. Pick the
matching provider (`/provider anthropic`, `/provider gemini`) or point
`/provider custom` at an OpenAI-compatible endpoint.

### `/models` returns nothing

The provider has no model catalogue, or the key cannot list models. You can
still set a model by id with `/model <id>`.

## 3. Network behaviour

| Symptom | What happens |
| --- | --- |
| Rate limited (429) | the request is retried with exponential backoff and jitter, honouring `Retry-After`; the UI shows the retry count |
| Provider outage (5xx) | same retry path; after the last attempt the run stops with the provider's message |
| No answer at all | the request times out after 120 seconds and the run stops with a readable message |
| Ctrl+C during a request | the request is aborted, the pipeline stops cleanly, the UI returns to idle |

Veronica Code never crashes on a network error: every failure is reported in
the output pane and the process stays alive.

## 4. The approval gate

### An approval never appears

Only two actions need approval: file writes (Coder) and commands (Executor).
If the agent did not propose one, nothing is waiting for you.

### The command was blocked instead of asking

The allow-list rejected it. The output pane explains why. Only verification
commands are allowed — see [SECURITY.md](../SECURITY.md#4-command-controls).

### I want to change a file the agent may not touch

Credential files (`.env`, `*.pem`, `.ssh/…`) are refused by design, not by
accident. Edit them yourself.

## 5. The workspace

| Symptom | Cause | Fix |
| --- | --- | --- |
| `The path points outside the workspace and was refused` | the agent used an absolute path or `..` | ask it to use a workspace-relative path |
| `The path resolves through a symlink that leaves the workspace` | the file is a link to somewhere else | use the real file, or run with `--workspace` pointing at the directory that contains it |
| The agent cannot find a file | it was in a skipped directory (`node_modules`, `dist`, `target`, `__pycache__`, …) | those are deliberately not listed |

## 6. Diagnostics

```bash
veronica --check              # configuration + connectivity
veronica --list-models        # the provider's model catalogue
veronica --verbose            # writes a debug log next to the config file
```

The debug log lives next to `config.json` and is created with mode `0600`.
Credentials are redacted before anything is written, but read it before
sharing it.

## 7. Installation

| Symptom | Cause | Fix |
| --- | --- | --- |
| `veronica: command not found` | the global bin directory is not on `PATH` | `npm config get prefix` and add `…/bin` to `PATH` |
| `npm install -g` fails with `EACCES` | npm is writing to a root-owned directory | use `nvm`, or install with a user-owned prefix |
| Windows: `'veronica' is not recognized` | the install directory is not on `PATH` | add `%APPDATA%\npm` to `PATH` and open a new terminal |
| macOS: `zsh: killed` after downloading a bundle | the binary is quarantined | `xattr -d com.apple.quarantine /usr/local/bin/veronica` |

## 8. Release checklist

1. `npm run typecheck` and `npm test` are green.
2. `npm run build` produces `dist/src/index.js` with the shebang and the
   executable bit.
3. `node dist/src/index.js --version`, `--help` and `--check` work.
4. The tag points at the commit that contains the build.
5. `SHA256SUMS` matches every published asset.
