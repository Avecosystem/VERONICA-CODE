---
name: context-database
description: Set up OpenViking context DB (viking:// filesystem, L0/L1/L2 tiers, session recall).
usage: /context-database <what to store, search, or recall>
---

# /context-database

Set up and use OpenViking self-evolving context database (viking:// virtual filesystem for knowledge, memory, skills).

Request: {{task}}

Deliver a complete context database integration in this run:
- Deploy OpenViking server (uv, Python 3.10+, embedding model + VLM provider)
- Use ov CLI: ov add-resource, ov find, ov grep, ov tree, ov ls
- Virtual filesystem: viking://resources/, viking://user/{user_id}/memories/, viking://user/{user_id}/skills/, viking://user/{user_id}/peers/
- Three loading tiers: L0 (Abstract — one-sentence summary), L1 (Overview — core info), L2 (Details — full content on demand)
- Semantic search scoped to project/memory subtree (not flat vector pool)
- Sessions become files: commit archives conversation, extracts memories as Markdown
- VikingBot: ov compile organizes source into wiki, knowledge graph, or report
- Integrations: Claude Code, Codex, TraeCode CLI, Cursor, TRAE, CodeBuddy, Qoder, GitHub Copilot, MiniMax Code, ZCode, Kimi Code, Antigravity, OpenCode, pi, DeepSeek Harness
- Each integration: recalls context before prompt, captures every turn into memory
- DolphinBench: 79.2% pass rate (475/600) vs 65.7% built-in — 81 more tasks, 33.6s median time
- Native app for macOS, Windows, Linux (local folder sync, multi-agent setup, session recall tracing)

Quality bar:
- One filesystem for knowledge, memory, skills — inspect and edit what agent knows
- Generated directory abstracts (L0) and overviews (L1) for relevance judgment
- Resources hold docs/repos/web pages; memories retain preferences/experience; skills define task procedures
- Every directory carries viking:// URI for browsing and retrieval
- Local-first, self-hostable, privacy-preserving

Verification: deploy server, import a repo, run ov find queries, verify recall in new agent session.
