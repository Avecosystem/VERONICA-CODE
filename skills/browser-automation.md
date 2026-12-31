---
name: browser-automation
description: Automate browser tasks with browser-use (stealth, CDP, persistent REPL).
usage: /browser-automation <what to automate>
---

# /browser-automation

Automate browser tasks using browser-use (Stealth browser infrastructure for AI agents).

Request: {{task}}

Deliver a complete browser automation solution in this run:
- Use browser-use's persistent REPL with raw Chrome DevTools Protocol (CDP)
- Write Python code that the model executes step-by-step in a real browser
- Handle CAPTCHAs, stealth browsing, and complex multi-step workflows
- Support both local Chrome/Chromium and Browser Use Cloud browsers
- Pin exact browser-use version (==1.0.12) — releases move fast and break APIs
- Use sensitive_data for secrets (never hard-code credentials)
- Configure allowed_domains/prohibited_domains for guardrails
- Enable highlights for visual debugging (orange box around clicks/types)
- Use Judge for self-evaluation after each run

Quality bar:
- Complete automation in one run — no "part 1 of 3" stopping
- Proper error handling with timeouts and readable error messages
- Sensitive data typed with type_secret(), replaced with <secret:...> in output
- Downloads land in workspace/downloads (cloud: copied when run ends)
- Follow-ups supported via agent.add_new_task() with Browser(keep_alive=True)
- Custom tools via @tools.action('description') decorator

Verification: run the automation and confirm the task completes. Check screenshots/live-view if needed.
