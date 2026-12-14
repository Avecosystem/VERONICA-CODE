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
];
