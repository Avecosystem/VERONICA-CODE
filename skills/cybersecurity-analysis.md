---
name: cybersecurity-analysis
description: Security investigation with 818 skills (MITRE ATT&CK, NIST CSF, ATLAS, D3FEND, AI RMF, F3).
usage: /cybersecurity-analysis <security task or investigation>
---

# /cybersecurity-analysis

Perform cybersecurity analysis using 818 structured skills mapped to 6 frameworks (MITRE ATT&CK, NIST CSF 2.0, MITRE ATLAS, D3FEND, NIST AI RMF, MITRE F3).

Request: {{task}}

Deliver a complete security investigation in this run:
- Use skills from 34 security domains: Cloud Security (66), SOC Operations (63), Threat Hunting (58), Threat Intelligence (52), Web App Security (46), Network Security (43), Digital Forensics (41), IAM (40), Malware Analysis (39), Red Teaming (35), Container Security (33), OT/ICS (29), API Security (28), Incident Response (26), Vuln Management (25), Pen Testing (23), DevSecOps (18), Zero Trust (18), Endpoint Security (17), Phishing Defense (16), Cryptography (16), AI Security (14), Mobile Security (13), Ransomware Defense (13), Compliance (10), Supply Chain (8), Threat Detection (7), Hardware/Firmware (6), Deception (6), Blockchain (2), Wireless (2), Privacy (2), Data Protection (1), Purple Team (1)
- Each skill maps to relevant frameworks: ATT&CK (805 skills), NIST CSF 2.0 (804), D3FEND (139), AI RMF (97), F3 (94), ATLAS (93)
- MITRE ATT&CK v19.1 validated — 290 distinct techniques across Enterprise/Mobile/ICS
- MITRE F3 v1.1: fraud-specific tactics Positioning (FA0001) and Monetization (FA0002)
- Follow agentskills.io standard — works with Claude Code, Copilot, Codex CLI, Cursor, Gemini CLI
- YAML frontmatter for sub-second discovery, structured Markdown for step-by-step execution

Quality bar:
- Authorized & lawful use only — explicit written permission required
- Real practitioner workflows, not generated summaries
- Step-by-step execution with prerequisites, verification steps
- Reference files for deep technical context
- Framework mappings validated against upstream STIX bundles

Verification: run the skill workflow and verify against framework mappings. Check SECURITY.md and CODE_OF_CONDUCT.md.
