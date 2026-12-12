# Third-party notices

Veronica Code is MIT licensed — see [LICENSE](LICENSE). This file lists the
third-party projects whose code or ideas are part of it.

## opencode

- **Project:** <https://github.com/anomalyco/opencode>
- **License:** MIT
- **Copyright:** Copyright (c) 2025 opencode
- **License text:** <https://github.com/anomalyco/opencode/blob/dev/LICENSE>

### Adapted code

`src/llm/modelRef.ts` is adapted from
`packages/tui/src/util/model.ts` of the opencode repository (MIT licence,
Copyright (c) 2025 opencode). The idea of splitting a namespaced model id
(`vendor/model`) into its two parts was taken over unchanged. The handling of
a plain id without a slash was changed: a model without a vendor is no longer
mistaken for a vendor, so `gpt-4o-mini` stays `gpt-4o-mini` instead of
becoming `gpt-4o-mini/`.

### Ideas that shaped our own implementation

The command palette, the model picker, the semantic theme roles and the
live activity line of the pipeline strip follow the behaviour of the opencode
TUI and the rules of its `AGENTS.md`. No further code was copied. The
research notes are in [docs/OPENCODE-NOTES.md](docs/OPENCODE-NOTES.md).

## Codex CLI and Claude Code

- **Codex CLI:** <https://github.com/openai/codex> — Apache-2.0 licence.
- **Claude Code:** <https://github.com/anthropics/claude-code> — proprietary.

Both were read to understand how a coding CLI is put together — the model
picker, the approval model and the way the running agent stays visible. No
code from either project is included in this repository.
