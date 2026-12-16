/**
 * Documentation that updates with the code.
 *
 * The README used to drift: a command was added to the terminal UI and the
 * README kept describing the old list, so the docs lied to a new user. This
 * module closes that loop. The install commands and the slash-command list of
 * `README.md` live between HTML-comment markers, and every fact in them is
 * generated from the code itself:
 *
 *   <!-- veronica:install -->      … generated from this module …
 *   <!-- /veronica:install -->
 *   <!-- veronica:commands -->     … generated from the skill registry …
 *   <!-- /veronica:commands -->
 *
 * `veronica --sync-docs` rewrites those blocks, the `/docs` skill runs the
 * same sync against the workspace it is pointed at, and `npm run docs:check`
 * fails a CI job the moment a block is out of date. A block that has drifted
 * is a bug in the repo, not a matter of taste.
 *
 * The translations (README.bn.md, README.pt-BR.md, README.zh-CN.md) keep their
 * prose in their own language — the generator cannot translate — so they are
 * checked, not rewritten: every command name must appear, or the sync says
 * which one went missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import {allSkills} from '../ui/skills.js';
import {readVersion} from '../version.js';

/** The marker that opens a generated block. */
function openMarker(name: string): string {
  return `<!-- veronica:${name} -->`;
}

/** The marker that closes a generated block. */
function closeMarker(name: string): string {
  return `<!-- /veronica:${name} -->`;
}

const REPOSITORY = 'https://github.com/Avecosystem/VERONICA-CODE';

/**
 * The install commands, one block per platform.
 *
 * Every platform lands on the same installer — `install.sh` runs on macOS,
 * Linux and Windows (Git Bash / MSYS / WSL) — so the command is identical and
 * only the way it is opened differs. The package is not published to npm yet,
 * and the docs must never sell a command that fails.
 */
export function installSection(): string {
  return `Requires **Node.js 18 or newer** and \`git\`. The npm package is **not published** yet, so install from the repository — one installer, same commands on every platform.

### macOS — Apple Silicon

\`\`\`bash
git clone ${REPOSITORY}.git
cd VERONICA-CODE
./install.sh
veronica
veronica --install-launcher   # optional: search "veronica" in Spotlight
\`\`\`

### macOS — Intel

\`\`\`bash
git clone ${REPOSITORY}.git
cd VERONICA-CODE
./install.sh
veronica
\`\`\`

### CLI / terminal — any Unix

\`\`\`bash
curl -L -o veronica-code.zip ${REPOSITORY}/archive/refs/heads/main.zip
unzip veronica-code.zip
cd VERONICA-CODE-main
sh install.sh
veronica
\`\`\`

### Windows

\`\`\`powershell
git clone ${REPOSITORY}.git
cd VERONICA-CODE
sh install.sh
veronica
\`\`\`

In Git Bash, MSYS or WSL run \`./install.sh\` instead. \`sh install.sh\` builds the app and links the single \`veronica\` command onto your \`PATH\`.

### Linux

\`\`\`bash
git clone ${REPOSITORY}.git
cd VERONICA-CODE
./install.sh
veronica
\`\`\`

\`./install.sh\` checks the install first with \`./install.sh --check\`; \`veronica --version\` prints what was installed.`;
}

/** The groups the command list is shown in, in the order they are printed. */
const CATEGORY_TITLES: ReadonlyArray<[string, string]> = [
  ['session', 'Session'],
  ['provider', 'API and model'],
  ['workspace', 'Workspace and files'],
  ['agent', 'Agents'],
];

/**
 * The slash-command list, grouped by category.
 *
 * The registry in `src/ui/skills.ts` is the single source of truth: a command
 * that exists there appears here automatically, and a command removed from the
 * code disappears here the next time the docs are synced.
 */
export function commandSection(): string {
  const skills = allSkills();
  const rows = skills.map((skill) => {
    // Two usage styles exist in the registry: the built-ins write the argument
    // ("[provider|url]"), the build packs write the whole command ("/web <idea>").
    // The printed command is `/name` either way.
    const usage = (skill.usage ?? '').trim();
    const base = usage.startsWith('/') ? usage.split(/\s+/)[0] ?? '' : `/${skill.name}`;
    const args = usage.startsWith('/') ? usage.slice(base.length).trim() : usage;
    return {category: skill.category, command: args ? `${base} ${args}` : base, description: skill.description};
  });

  const lines: string[] = ['| Command | What it does |', '| --- | --- |'];
  // A Markdown table cell cannot hold a bare pipe: the usage strings of
  // `/skill` and `/mcp` are alternatives, so their pipes are escaped.
  const cell = (value: string) => value.replace(/\|/g, '\\|');
  for (const [category, title] of CATEGORY_TITLES) {
    const group = rows.filter((row) => row.category === category);
    if (group.length === 0) continue;
    lines.push(`| **${title}** | |`);
    for (const row of group) lines.push(`| \`${cell(row.command)}\` | ${cell(row.description)} |`);
  }
  const rest = rows.filter((row) => !CATEGORY_TITLES.some(([category]) => category === row.category));
  if (rest.length > 0) {
    lines.push('| **Build packs** | |');
    for (const row of rest) lines.push(`| \`${cell(row.command)}\` | ${cell(row.description)} |`);
  }
  lines.push('');
  lines.push('Type `/` alone to see the palette inside the terminal. `shift+tab` switches the mode — Build, Asking or Talking.');
  return lines.join('\n');
}

/** Every block the generator owns, by marker name. */
export function docBlocks(): Array<{name: string; body: string}> {
  return [
    {name: 'install', body: installSection()},
    {name: 'commands', body: commandSection()},
  ];
}

/** The result of syncing — or checking — one file. */
export interface DocSyncResult {
  file: string;
  changed: boolean;
  /** The blocks that were found and rewritten (or found and already exact). */
  blocks: string[];
  /** The blocks that were expected but not found. */
  missing: string[];
}

/**
 * Replace the content between the markers of one file.
 *
 * The markers stay; only the body is replaced. When `check` is true nothing is
 * written and `changed` reports whether a write would have happened.
 */
export function syncDocFile(file: string, check = false): DocSyncResult {
  const result: DocSyncResult = {file, changed: false, blocks: [], missing: []};
  if (!fs.existsSync(file)) return result;
  const original = fs.readFileSync(file, 'utf8');
  let text = original;

  for (const block of docBlocks()) {
    const open = openMarker(block.name);
    const close = closeMarker(block.name);
    const start = text.indexOf(open);
    if (start === -1) {
      result.missing.push(block.name);
      continue;
    }
    const after = start + open.length;
    const end = text.indexOf(close, after);
    if (end === -1) {
      result.missing.push(block.name);
      continue;
    }
    const replacement = `\n${block.body}\n`;
    const current = text.slice(after, end);
    result.blocks.push(block.name);
    if (current !== replacement) {
      text = text.slice(0, after) + replacement + text.slice(end);
      result.changed = true;
    }
  }

  if (result.changed && !check) fs.writeFileSync(file, text, 'utf8');
  return result;
}

/** The README files the sync looks at. */
export function readmeFiles(root: string): {main: string; translations: string[]} {
  const dir = fs.readdirSync(root);
  const translations = dir
    .filter((name) => /^README\..+\.md$/.test(name))
    .sort();
  return {main: path.join(root, 'README.md'), translations: translations.map((name) => path.join(root, name))};
}

/**
 * Sync the README of a workspace and check that the translations still name
 * every command.
 *
 * Returns one line per file so a CLI command or a slash command can print the
 * whole report without knowing the internals.
 */
export function syncWorkspaceDocs(
  root: string,
  options: {check?: boolean} = {},
): {results: DocSyncResult[]; lines: string[]; ok: boolean} {
  const {main, translations} = readmeFiles(root);
  const results: DocSyncResult[] = [];
  const lines: string[] = [];

  const mainResult = syncDocFile(main, options.check);
  results.push(mainResult);
  if (mainResult.missing.length > 0) {
    lines.push(`README.md: no ${mainResult.missing.map((name) => `<veronica:${name}>`).join(', ')} block — add the markers to keep it in sync`);
  } else if (mainResult.changed) {
    lines.push(
      options.check
        ? 'README.md: out of date (run veronica --sync-docs)'
        : 'README.md: updated (install commands and slash-command list regenerated from the code)',
    );
  } else {
    lines.push('README.md: up to date');
  }

  const names = allSkills().map((skill) => `/${skill.name}`);
  for (const file of translations) {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const missing = names.filter((name) => !text.includes(name));
    const base = path.basename(file);
    if (missing.length > 0) {
      lines.push(`${base}: missing ${missing.length} command(s): ${missing.join(' ')}`);
    } else {
      lines.push(`${base}: every command is listed`);
    }
  }

  return {results, lines, ok: lines.every((line) => !/out of date|missing/.test(line))};
}

/** The version the generated docs were built from — shown by the sync report. */
export function docsVersion(): string {
  return readVersion();
}