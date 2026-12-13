---
name: init
description: Analyse the project and create an AGENTS.md for the agents.
usage: /init
---

# /init

Create an AGENTS.md file for the project in the current workspace.

Read the repository first: the manifest (package.json, pyproject.toml, Cargo.toml, go.mod), the README, the test setup and the directory layout. Then write one AGENTS.md that tells a coding agent:

1. what the project is and which stack it uses;
2. the exact install, build, test and lint commands;
3. the directory map (where the source, tests, assets and docs live);
4. the code style and conventions that are visible in the code;
5. the safety rules: which files are generated, which commands are expensive, what must never be committed.

Keep it under 120 lines. Use real commands that exist in the manifest, not guesses. Do not invent features.
