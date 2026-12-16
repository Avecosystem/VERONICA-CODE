import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {commandSection, docBlocks, syncDocFile, syncWorkspaceDocs} from '../src/docs/syncDocs.js';
import {allSkills} from '../src/ui/skills.js';

/** A workspace with a README that carries the generated markers. */
function workspaceWithReadme(body: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-docs-'));
  fs.writeFileSync(path.join(root, 'README.md'), body, 'utf8');
  return root;
}

const README_SKELETON = [
  '# Veronica Code',
  '',
  '<!-- veronica:install -->',
  'old',
  '<!-- /veronica:install -->',
  '',
  '<!-- veronica:commands -->',
  'old',
  '<!-- /veronica:commands -->',
  '',
].join('\n');

test('the generated command list covers every registered skill', () => {
  const section = commandSection();
  for (const skill of allSkills()) {
    assert.ok(section.includes(`/${skill.name}`), `missing /${skill.name}`);
    assert.ok(section.includes(skill.description), `missing description of /${skill.name}`);
  }
});

test('the install section names every platform the installer supports', () => {
  const section = docBlocks().find((block) => block.name === 'install')?.body ?? '';
  for (const platform of ['macOS', 'Windows', 'Linux']) {
    assert.ok(section.includes(platform), `missing ${platform}`);
  }
  assert.ok(section.includes('./install.sh'));
});

test('syncing rewrites a drifted block and leaves the prose alone', () => {
  const root = workspaceWithReadme(README_SKELETON);
  const file = path.join(root, 'README.md');
  const result = syncDocFile(file);
  assert.equal(result.changed, true);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.startsWith('# Veronica Code\n'));
  assert.ok(after.includes('<!-- veronica:commands -->'));
  assert.ok(!after.includes('\nold\n'));
  // A second sync is a no-op: the docs are then in step with the code.
  assert.equal(syncDocFile(file).changed, false);
});

test('check mode reports drift without writing', () => {
  const root = workspaceWithReadme(README_SKELETON);
  const file = path.join(root, 'README.md');
  const result = syncDocFile(file, true);
  assert.equal(result.changed, true);
  assert.match(fs.readFileSync(file, 'utf8'), /\nold\n/);
});

test('a README without markers is reported, not silently rewritten', () => {
  const root = workspaceWithReadme('# No markers here\n');
  const result = syncDocFile(path.join(root, 'README.md'));
  assert.equal(result.changed, false);
  assert.deepEqual(result.missing, ['install', 'commands']);
});

test('the workspace report tells a translation which commands went missing', () => {
  const root = workspaceWithReadme(README_SKELETON);
  fs.writeFileSync(path.join(root, 'README.bn.md'), '# বাংলা\n\nOnly /help and /api are listed.\n', 'utf8');
  syncDocFile(path.join(root, 'README.md'));
  const report = syncWorkspaceDocs(root);
  assert.equal(report.ok, false);
  const bangla = report.lines.find((line) => line.startsWith('README.bn.md')) ?? '';
  assert.match(bangla, /missing \d+ command/);
  assert.match(bangla, /\/web/);
  const main = report.lines.find((line) => line.startsWith('README.md')) ?? '';
  assert.match(main, /up to date/);
});

test('a workspace where every translation lists every command reports ok', () => {
  const root = workspaceWithReadme(README_SKELETON);
  const names = allSkills().map((skill) => `/${skill.name}`).join(' ');
  fs.writeFileSync(path.join(root, 'README.bn.md'), `# বাংলা\n\n${names}\n`, 'utf8');
  syncDocFile(path.join(root, 'README.md'));
  const report = syncWorkspaceDocs(root);
  assert.equal(report.ok, true);
  assert.ok(report.lines.some((line) => line.includes('every command is listed')));
});