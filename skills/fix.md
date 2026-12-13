---
name: fix
description: Reproduce and fix a bug in the current project.
usage: /fix <what is broken>
---

# /fix

Find and fix the reported problem in the project in the current workspace.

Report: {{task}}

Read the relevant files first, reproduce the cause from the code, then make the smallest correct change. Add or update a test when the project has a test setup. Verify with the project's own command and report exactly what passed. Do not refactor unrelated code.
