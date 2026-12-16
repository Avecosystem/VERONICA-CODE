---
name: integrate
description: Connect an external API safely — the key stays on the server.
usage: /integrate <api and what it should do>
---

# /integrate

Integrate an external API into the project in the current workspace.

Request: {{task}}

Implement the integration end to end in this run:
- a small server-side proxy or endpoint when a key is required — the key is read from an environment variable and never shipped to the browser;
- typed/validated request and response handling, with timeouts and a readable error message;
- loading, empty and error states in the UI;
- a short README section naming the environment variable and how to set it;
- a safe fallback when the API is unreachable.

Do not hard-code credentials. Do not commit .env files.
