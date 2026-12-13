#!/usr/bin/env node
/**
 * Write the `skills/` folder of this repository.
 *
 * The skill briefs live in `src/ui/skillPacks.ts` — that is the single source
 * of truth and the runtime uses it. This script mirrors them into one
 * Markdown file per skill, so the repository has the same `skills/` layout
 * that other coding agents use and a person can read what a skill does.
 *
 *   npm run skills:sync
 *   npm run skills:sync -- --check     (only report differences)
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {SKILL_PACK_DOCUMENTS} from '../dist/src/ui/skillPacks.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const skillsDir = path.join(root, 'skills');

const args = parseArgs({
  options: {check: {type: 'boolean', default: false}},
  allowPositionals: false,
});

/** The Markdown file of one skill. */
function documentFor(skill) {
  return [
    '---',
    `name: ${skill.name}`,
    `description: ${skill.description}`,
    `usage: ${skill.usage}`,
    '---',
    '',
    `# /${skill.name}`,
    '',
    skill.body.trim(),
    '',
  ].join('\n');
}

let differences = 0;
if (!args.values.check) {
  fs.mkdirSync(skillsDir, {recursive: true});
}

for (const skill of SKILL_PACK_DOCUMENTS) {
  const file = path.join(skillsDir, `${skill.name}.md`);
  const expected = documentFor(skill);
  let current = null;
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    current = null;
  }
  if (current === expected) continue;
  differences += 1;
  if (args.values.check) {
    console.error(`skills/${skill.name}.md is out of date`);
    continue;
  }
  fs.writeFileSync(file, expected, 'utf8');
  console.log(`wrote skills/${skill.name}.md`);
}

// A file that no longer belongs to a skill is removed, so the folder always
// mirrors the registry exactly.
if (fs.existsSync(skillsDir)) {
  const known = new Set(SKILL_PACK_DOCUMENTS.map((skill) => `${skill.name}.md`));
  for (const name of fs.readdirSync(skillsDir)) {
    if (!name.endsWith('.md') || known.has(name)) continue;
    differences += 1;
    if (args.values.check) {
      console.error(`skills/${name} is not a known skill`);
      continue;
    }
    fs.rmSync(path.join(skillsDir, name));
    console.log(`removed skills/${name}`);
  }
}

if (args.values.check && differences > 0) {
  console.error(`\n${differences} skill file(s) differ — run "npm run skills:sync".`);
  process.exitCode = 1;
} else if (differences === 0) {
  console.log('every skill file is up to date');
}
