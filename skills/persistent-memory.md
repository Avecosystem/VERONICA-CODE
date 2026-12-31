---
name: persistent-memory
description: Set up cross-session memory with AgentMemory (MCP, hooks, REST, graph index).
usage: /persistent-memory <what to remember or recall>
---

# /persistent-memory

Set up and use persistent, cross-session memory with AgentMemory.

Request: {{task}}

Deliver a complete memory integration in this run:
- Deploy AgentMemory server locally (npx -y @agentmemory/agentmemory@latest)
- Connect via MCP (memory_save, memory_recall tools) or REST API
- Configure capture: hooks for automatic capture, or explicit memory_save calls
- Set up privacy filter and AGENTMEMORY_CAPTURE_DENY_PATHS for sensitive paths
- Use keyword search (keyless) or embeddings+reranking (opt-in) for recall
- Scope memories to project — global and project-scoped directories
- Versioned memories in local data directory (no separate DB required)
- Graph index for relationship tracing (agentmemory graph-index incomplete)
- Import existing transcripts (Claude Code, Codex, etc.)

Quality bar:
- Memories persist across agent restarts and different agents (Claude Code, Codex, OpenCode, etc.)
- Recall returns passages within token budget with source links
- Search combines keyword matches with graph results when available
- Cross-language: Python saves, Go finds, Rust reads — share memory ID
- REST API with JSON for any language; MCP for native tool calling
- 92.6% LongMemEval-S accuracy, 89.5% LoCoMo accuracy benchmarks

Verification: save a test decision, restart agent, recall it. Check viewer at http://localhost:3113.
