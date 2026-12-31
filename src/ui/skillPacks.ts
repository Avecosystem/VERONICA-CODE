/**
 * Pre-installed build skills.
 *
 * These are the skills that ship with Veronica Code so a fresh install can
 * build a complete website or web app without the user having to explain the
 * basics every time. They are deliberately briefs, not code generators: the
 * normal Planner → Coder → Reviewer → Executor pipeline does the work, and the
 * mandatory approval gate still protects every file write.
 *
 * The briefs encode the things that make a first build usable:
 * - every file is created in one run (no "part 1 of 3" stopping point),
 * - semantic HTML, responsive CSS and accessible JavaScript by default,
 * - no placeholder content, no TODOs, no dead links,
 * - API keys stay on the server, never in the browser,
 * - refine only after the whole thing runs.
 */
import type {Skill} from './skills.js';

function tail(argument: string): string {
  return argument.trim() || 'a small, polished landing page';
}

async function build(context: Parameters<Skill['run']>[0], brief: string): Promise<void> {
  if (context.mode === 'ask') {
    const answer = await context.ask(brief);
    for (const line of answer.split(/\r?\n/)) context.emit('agent', line, 'answer');
    return;
  }
  await context.runPipeline(brief);
}

const WEB_BRIEF = (task: string): string => `Build a complete, production-quality website in the current workspace.

Request: ${task}

Deliver the whole site in this run — every file it needs (HTML pages, CSS, JavaScript, images or inline SVG assets, and a README when useful). Do not stop at a plan or a fragment.

Quality bar:
- Semantic HTML5: header, nav, main, sections, footer; one h1 per page; meaningful alt text.
- Real CSS, in its own stylesheet (styles.css) — never bare markup with inline styles: modern responsive CSS with :root custom properties for the colours, spacing, radii and type scale, grid/flex layouts, clamp() typography and at least one mobile breakpoint. No framework unless the request asks for one.
- Every interactive element gets :hover, :focus-visible and :disabled states; a dark mode is wired with prefers-color-scheme when the design has one, and animations respect prefers-reduced-motion.
- Accessible by default: keyboard focus states, visible focus rings, labels, aria attributes where needed.
- Vanilla JavaScript with small, readable functions; no dead code, no console noise.
- Real content in the user's language and theme — no lorem ipsum, no "TODO", no placeholder links.
- If the request needs an API, use a small server-side endpoint or a public read-only API; never put a secret key in the browser.
- After the first complete version exists, polish it: spacing, typography, hover states, empty states, error states.

Verification: if a package.json exists, run its build or test command. For a static site, check that every referenced file exists.`;

const APP_BRIEF = (task: string): string => `Build a complete, working web application in the current workspace.

Request: ${task}

Deliver the whole application in this run — every file it needs (HTML, CSS, JavaScript, data/API layer, README). Do not stop at a plan or a fragment.

Quality bar:
- A clear state model: loading, empty, success and error states are all designed.
- Real CSS, in its own stylesheet (app.css): modern responsive CSS with :root custom properties for the colours, spacing, radii and type scale, grid/flex layouts, clamp() typography and at least one mobile breakpoint.
- Every control gets :hover, :focus-visible and :disabled states; a dark mode is wired with prefers-color-scheme when the design has one, and animations respect prefers-reduced-motion.
- Accessible forms with validation messages that are announced, not just red borders.
- Responsive layout that works from 360 px to a wide desktop.
- Data survives a reload (localStorage or a real backend), and destructive actions ask for confirmation.
- API keys and privileged calls stay on the server; the browser only sees public configuration.
- No placeholder pages, no dead buttons, no console errors.
- After the first complete version works, refine the interaction details.

Verification: run the available build/test command, or start the app and check the main flow.`;

const UIUX_BRIEF = (task: string): string => `Review and improve the user interface of the project in the current workspace.

Request: ${task}

First read the existing pages/components and identify the real problems. Then implement the improvements in this run — do not only describe them.

Focus on:
- visual hierarchy: one clear primary action per screen, consistent spacing scale, readable line lengths;
- typography: a deliberate type scale, comfortable line-height, no tiny text;
- colour: accessible contrast (WCAG AA), consistent tokens, dark/light behaviour if the project has it;
- motion: subtle, purposeful transitions; honour prefers-reduced-motion;
- states: hover, focus, active, disabled, loading, empty, error and success;
- mobile: touch targets at least 44 px, no horizontal scroll, a usable navigation pattern.

Keep the existing stack and design language. Report the concrete changes you made.`;

const API_BRIEF = (task: string): string => `Integrate an external API into the project in the current workspace.

Request: ${task}

Implement the integration end to end in this run:
- a small server-side proxy or endpoint when a key is required — the key is read from an environment variable and never shipped to the browser;
- typed/validated request and response handling, with timeouts and a readable error message;
- loading, empty and error states in the UI;
- a short README section naming the environment variable and how to set it;
- a safe fallback when the API is unreachable.

Do not hard-code credentials. Do not commit .env files.`;

const FIX_BRIEF = (task: string): string => `Find and fix the reported problem in the project in the current workspace.

Report: ${task}

Read the relevant files first, reproduce the cause from the code, then make the smallest correct change. Add or update a test when the project has a test setup. Verify with the project's own command and report exactly what passed. Do not refactor unrelated code.`;

const INIT_BRIEF = `Create an AGENTS.md file for the project in the current workspace.

Read the repository first: the manifest (package.json, pyproject.toml, Cargo.toml, go.mod), the README, the test setup and the directory layout. Then write one AGENTS.md that tells a coding agent:

1. what the project is and which stack it uses;
2. the exact install, build, test and lint commands;
3. the directory map (where the source, tests, assets and docs live);
4. the code style and conventions that are visible in the code;
5. the safety rules: which files are generated, which commands are expensive, what must never be committed.

Keep it under 120 lines. Use real commands that exist in the manifest, not guesses. Do not invent features.`;

// ─── Open-source skill integrations ───

const BROWSER_AUTOMATION_BRIEF = (task: string): string => `Automate browser tasks using browser-use (Stealth browser infrastructure for AI agents).

Request: ${task}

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

Verification: run the automation and confirm the task completes. Check screenshots/live-view if needed.`;

const PERSISTENT_MEMORY_BRIEF = (task: string): string => `Set up and use persistent, cross-session memory with AgentMemory.

Request: ${task}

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

Verification: save a test decision, restart agent, recall it. Check viewer at http://localhost:3113.`;

const SCIENTIFIC_RESEARCH_BRIEF = (task: string): string => `Conduct scientific research using 177 validated skills from Scientific Agent Skills (K-Dense-AI).

Request: ${task}

Deliver a complete research workflow in this run:
- Use relevant skills from 177 skills across 18+ scientific domains
- Domains: Bioinformatics, Cheminformatics, Proteomics, Clinical Research, Healthcare AI, Preclinical, Microscopy, Neuroscience, ML/AI, Materials Science, Physics, Engineering, Data Analysis, Oceanography, Geospatial, Lab Automation, Scientific Communication, Multi-omics, Protein Engineering, Research Methodology, Regulatory
- Access 100+ scientific databases (PubChem, ChEMBL, UniProt, COSMIC, ClinicalTrials.gov, FRED, USPTO, DepMap, Imaging Data Commons, PrimeKG, NCATS ARAX, etc.)
- Use 70+ optimized Python package skills (RDKit, Scanpy, PyTorch Lightning, scikit-learn, PyTDC, PathML, pydicom, NeuroKit2, PufferLib, QuTiP, GeoPandas, pymatgen, BioPython, Qiskit, OpenMM/MDAnalysis)
- Use 9 scientific integration skills (Benchling, DNAnexus, LatchBio, OMERO, Protocols.io, Open Notebook, Ginkgo Cloud Lab, LabArchives, Opentrons)
- Use 30+ analysis & communication tools (literature review, evidence-traceable writing, Paperclip for full-text papers/FDA filings, Paperzilla, Exa Search, macro-free PPTX, Mermaid diagrams)
- Follow agentskills.io open standard — works with Cursor, Claude Code, Codex, Pi, Antigravity
- Cite arXiv:2609.00065 if using in research

Quality bar:
- Each skill provides curated documentation, examples, and validation checks
- Scientific conventions and domain-specific validation built into each skill
- Evidence-traceable outputs with line-pinned citations
- Portable Agent Plugins package (plugin.json + skills/)
- K-Dense BYOK option: free local AI co-scientist with 40+ models

Verification: run the research workflow and verify outputs against scientific standards.`;

const DIAGRAM_DESIGN_BRIEF = (task: string): string => `Create editorial diagrams using Diagram Design (54 diagram types, self-contained HTML+SVG, brand-matched).

Request: ${task}

Deliver a complete diagram in this run:
- Pick the right type from 54: Architecture, Flowchart, Sequence, State Machine, ER Model, Timeline, Swimlane, Quadrant, Radar, Loop, Nested, Tree, Org Chart, Layer Stack, Venn, Pyramid, Bar Chart, Treemap, Line Chart, Gantt, Scatter, High-Level, Process, Medallion, Data Flow, DP Integration, DP Security Matrix, Sankey, Fishbone, Wardley Map, Kanban, User Journey, Deployment, Dependency Graph, UML Class, Story Map, Database Schema, Polar Chart, Waterfall, Architecture Delta, Exploded Axonometric, Axonometric Plan, Heatmap, Service Blueprint, SBGN, Requirement Traceability, Event Modeling, Steps, Unit Grid, Schedule Network, Git Graph, Packet Structure, Procedure Chart
- Each type has 3 variants: minimal light, minimal dark, full-editorial
- Onboard to brand: "Onboard diagram-design to https://yoursite.com" pulls palette/fonts
- Output: one .html file with inline SVG (open by double-click, no build step, no JS)
- Redraws Mermaid, draw.io, Excalidraw, PlantUML files
- 4px grid placement, CI checks for overlaps/clipping
- Opinionated editorial style: one accent color for 1-2 key elements, 1px hairlines, no shadows

Quality bar:
- Agent states plan, writes HTML file in one run
- Brand-matched colors and typography
- Exportable to SVG or PNG
- Target density: 4/10 — every node earns its place
- Architecture type supports nested bands, traffic boxes, DDD context maps
- Architecture delta for Before/Changes/After comparisons

Verification: open the .html file in browser — verify layout, brand match, no overlaps.`;

const CYBERSECURITY_ANALYSIS_BRIEF = (task: string): string => `Perform cybersecurity analysis using 818 structured skills mapped to 6 frameworks (MITRE ATT&CK, NIST CSF 2.0, MITRE ATLAS, D3FEND, NIST AI RMF, MITRE F3).

Request: ${task}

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

Verification: run the skill workflow and verify against framework mappings. Check SECURITY.md and CODE_OF_CONDUCT.md.`;

const HARNESS_ENGINEERING_BRIEF = (task: string): string => `Apply harness engineering patterns from Awesome Harness Engineering (ai-boost) to build reliable agent scaffolding.

Request: ${task}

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

Verification: implement the harness pattern and run eval suite. Measure reliability improvement.`;

const CONTEXT_DATABASE_BRIEF = (task: string): string => `Set up and use OpenViking self-evolving context database (viking:// virtual filesystem for knowledge, memory, skills).

Request: ${task}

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

Verification: deploy server, import a repo, run ov find queries, verify recall in new agent session.`;

export const PRESET_SKILLS: Skill[] = [
  {
    name: 'web',
    description: 'Build a complete responsive website (HTML, CSS, JS)',
    usage: '/web <what the site is>',
    category: 'agent',
    run: (context, argument) => build(context, WEB_BRIEF(tail(argument))),
  },
  {
    name: 'site',
    description: 'Alias of /web — build a complete website',
    usage: '/site <what the site is>',
    category: 'agent',
    run: (context, argument) => build(context, WEB_BRIEF(tail(argument))),
  },
  {
    name: 'app',
    description: 'Build a complete working web application',
    usage: '/app <what the app does>',
    category: 'agent',
    run: (context, argument) => build(context, APP_BRIEF(tail(argument))),
  },
  {
    name: 'uiux',
    description: 'Audit and improve the UI/UX of the current project',
    usage: '/uiux <what to improve>',
    category: 'agent',
    run: (context, argument) => build(context, UIUX_BRIEF(tail(argument))),
  },
  {
    name: 'integrate',
    description: 'Connect an external API safely (key stays on the server)',
    usage: '/integrate <api and what it should do>',
    category: 'agent',
    run: (context, argument) => build(context, API_BRIEF(tail(argument))),
  },
  {
    name: 'fix',
    description: 'Reproduce and fix a bug in the current project',
    usage: '/fix <what is broken>',
    category: 'agent',
    run: (context, argument) => build(context, FIX_BRIEF(tail(argument))),
  },
  {
    name: 'init',
    description: 'Analyse the project and create an AGENTS.md for the agents',
    usage: '/init',
    category: 'agent',
    run: (context) => build(context, INIT_BRIEF),
  },
  // ─── Open-source skill integrations ───
  {
    name: 'browser-automation',
    description: 'Automate browser tasks with browser-use (stealth, CDP, persistent REPL)',
    usage: '/browser-automation <what to automate>',
    category: 'agent',
    run: (context, argument) => build(context, BROWSER_AUTOMATION_BRIEF(tail(argument))),
  },
  {
    name: 'persistent-memory',
    description: 'Set up cross-session memory with AgentMemory (MCP, hooks, REST, graph index)',
    usage: '/persistent-memory <what to remember or recall>',
    category: 'agent',
    run: (context, argument) => build(context, PERSISTENT_MEMORY_BRIEF(tail(argument))),
  },
  {
    name: 'scientific-research',
    description: 'Conduct research with 177 Scientific Agent Skills (bio, chem, medical, physics, ML, etc.)',
    usage: '/scientific-research <research question or task>',
    category: 'agent',
    run: (context, argument) => build(context, SCIENTIFIC_RESEARCH_BRIEF(tail(argument))),
  },
  {
    name: 'diagram-design',
    description: 'Create editorial diagrams (54 types, HTML+SVG, brand-matched, no Mermaid slop)',
    usage: '/diagram-design <what diagram to create>',
    category: 'agent',
    run: (context, argument) => build(context, DIAGRAM_DESIGN_BRIEF(tail(argument))),
  },
  {
    name: 'cybersecurity-analysis',
    description: 'Security investigation with 818 skills (MITRE ATT&CK, NIST CSF, ATLAS, D3FEND, AI RMF, F3)',
    usage: '/cybersecurity-analysis <security task or investigation>',
    category: 'agent',
    run: (context, argument) => build(context, CYBERSECURITY_ANALYSIS_BRIEF(tail(argument))),
  },
  {
    name: 'harness-engineering',
    description: 'Apply harness engineering patterns (context, planning, memory, evals, observability)',
    usage: '/harness-engineering <what to improve or build>',
    category: 'agent',
    run: (context, argument) => build(context, HARNESS_ENGINEERING_BRIEF(tail(argument))),
  },
  {
    name: 'context-database',
    description: 'Set up OpenViking context DB (viking:// filesystem, L0/L1/L2 tiers, session recall)',
    usage: '/context-database <what to store, search, or recall>',
    category: 'agent',
    run: (context, argument) => build(context, CONTEXT_DATABASE_BRIEF(tail(argument))),
  },
];

/**
 * The same skills as readable documents.
 *
 * The `skills/` folder of this repository holds one Markdown file per skill,
 * so a coding agent (or a person) can read exactly what a skill does without
 * starting the terminal. The files are generated from this module by
 * `npm run skills:sync`, and a test keeps them in step.
 */
export interface SkillPackDocument {
  name: string;
  description: string;
  usage: string;
  /** The brief, with `{{task}}` where the user's request goes. */
  body: string;
}

export const SKILL_PACK_DOCUMENTS: SkillPackDocument[] = [
  {
    name: 'web',
    description: 'Build a complete responsive website (HTML, CSS, JS).',
    usage: '/web <what the site is>',
    body: WEB_BRIEF('{{task}}'),
  },
  {
    name: 'site',
    description: 'Alias of /web — build a complete website.',
    usage: '/site <what the site is>',
    body: WEB_BRIEF('{{task}}'),
  },
  {
    name: 'app',
    description: 'Build a complete working web application.',
    usage: '/app <what the app does>',
    body: APP_BRIEF('{{task}}'),
  },
  {
    name: 'uiux',
    description: 'Audit and improve the UI/UX of the current project.',
    usage: '/uiux <what to improve>',
    body: UIUX_BRIEF('{{task}}'),
  },
  {
    name: 'integrate',
    description: 'Connect an external API safely — the key stays on the server.',
    usage: '/integrate <api and what it should do>',
    body: API_BRIEF('{{task}}'),
  },
  {
    name: 'fix',
    description: 'Reproduce and fix a bug in the current project.',
    usage: '/fix <what is broken>',
    body: FIX_BRIEF('{{task}}'),
  },
  {
    name: 'init',
    description: 'Analyse the project and create an AGENTS.md for the agents.',
    usage: '/init',
    body: INIT_BRIEF,
  },
  // ─── Open-source skill integrations ───
  {
    name: 'browser-automation',
    description: 'Automate browser tasks with browser-use (stealth, CDP, persistent REPL).',
    usage: '/browser-automation <what to automate>',
    body: BROWSER_AUTOMATION_BRIEF('{{task}}'),
  },
  {
    name: 'persistent-memory',
    description: 'Set up cross-session memory with AgentMemory (MCP, hooks, REST, graph index).',
    usage: '/persistent-memory <what to remember or recall>',
    body: PERSISTENT_MEMORY_BRIEF('{{task}}'),
  },
  {
    name: 'scientific-research',
    description: 'Conduct research with 177 Scientific Agent Skills (bio, chem, medical, physics, ML, etc.).',
    usage: '/scientific-research <research question or task>',
    body: SCIENTIFIC_RESEARCH_BRIEF('{{task}}'),
  },
  {
    name: 'diagram-design',
    description: 'Create editorial diagrams (54 types, HTML+SVG, brand-matched, no Mermaid slop).',
    usage: '/diagram-design <what diagram to create>',
    body: DIAGRAM_DESIGN_BRIEF('{{task}}'),
  },
  {
    name: 'cybersecurity-analysis',
    description: 'Security investigation with 818 skills (MITRE ATT&CK, NIST CSF, ATLAS, D3FEND, AI RMF, F3).',
    usage: '/cybersecurity-analysis <security task or investigation>',
    body: CYBERSECURITY_ANALYSIS_BRIEF('{{task}}'),
  },
  {
    name: 'harness-engineering',
    description: 'Apply harness engineering patterns (context, planning, memory, evals, observability).',
    usage: '/harness-engineering <what to improve or build>',
    body: HARNESS_ENGINEERING_BRIEF('{{task}}'),
  },
  {
    name: 'context-database',
    description: 'Set up OpenViking context DB (viking:// filesystem, L0/L1/L2 tiers, session recall).',
    usage: '/context-database <what to store, search, or recall>',
    body: CONTEXT_DATABASE_BRIEF('{{task}}'),
  },
];
