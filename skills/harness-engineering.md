---
name: harness-engineering
description: Apply harness engineering patterns (context, planning, memory, evals, observability).
usage: /harness-engineering <what to improve or build>
---

# /harness-engineering

Apply harness engineering patterns from Awesome Harness Engineering (ai-boost) to build reliable agent scaffolding.

Request: {{task}}

Deliver a complete harness improvement in this run:
- Context engineering: filesystem-based context (read_file, grep, find, shell) over specialized tooling — "Intent Met" 45%→75%
- Planning artifacts: Plan.md, Implement.md, Documentation.md as reusable harness artifacts
- Compound multi-model architecture: different models for execution, reasoning, critique, vision
- 5-layer defense-in-depth safety
- Schema-filtered planning subagents (behavioral constraints via tool schema)
- Memory systems: cross-session persistence, context compaction against "context rot"
- Verification & CI: eval harnesses, unit-test-style evals don't work for agents
- Observability & tracing: telemetry, code repositories, incident management integration
- Human-in-the-loop governance: structured permission systems, not natural-language prompts
- Tool interface design: naming, schemas, error surfaces, tool design = agent UX
- MCP integrations: CI status, deployment logs, runtime metrics as real data sources
- Eager-construction scaffolding: pre-build all components before first message
- Hibernate-and-wake checkpointing for multi-day tasks (Meta REA pattern)

Quality bar:
- Harness setup alone can swing benchmarks by 5+ percentage points (Anthropic 2026 report)
- Shift from single-agent to orchestrated multi-agent teams
- "Agentic engineering platform" bridging agent frameworks and production infra
- Computational controls (linters, tests) + inferential controls (LLM-as-judge)
- Harnessability as first-class criterion in technology decisions
- Feedforward guides + feedback sensors that self-correct before human review

Verification: implement the harness pattern and run eval suite. Measure reliability improvement.
