import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {expandHome, inspectWorkspace} from '../src/ui/workspacePath.js';
import {findSkill} from '../src/ui/skills.js';

function sandbox(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-workspace-'));
}

test('a home-relative path is expanded, a bare home returns the home folder', () => {
  assert.equal(expandHome('~'), os.homedir());
  assert.equal(expandHome('~/projects/site'), path.join(os.homedir(), 'projects/site'));
  assert.equal(expandHome('~notme'), '~notme', 'only the current user is expanded');
  assert.equal(expandHome('  /tmp  '), '/tmp', 'pasted paths are trimmed');
});

test('an existing writable folder is accepted and returned as an absolute path', () => {
  const workspace = sandbox();
  const checked = inspectWorkspace(workspace);
  assert.equal(checked.ok, true);
  assert.equal(checked.absolute, path.resolve(workspace));
});

test('a relative path is resolved against the current directory', () => {
  const checked = inspectWorkspace('relative/project');
  assert.equal(checked.absolute, path.resolve('relative/project'));
});

test('a missing folder is reported as missing, not as an error', () => {
  const target = path.join(sandbox(), 'does-not-exist');
  const checked = inspectWorkspace(target);
  assert.equal(checked.ok, false);
  assert.equal(checked.missing, true);
  assert.match(checked.reason ?? '', /does not exist/i);
});

test('a file is refused with a clear reason', () => {
  const workspace = sandbox();
  const file = path.join(workspace, 'index.html');
  fs.writeFileSync(file, '<h1>hi</h1>');
  const checked = inspectWorkspace(file);
  assert.equal(checked.ok, false);
  assert.equal(checked.missing, undefined);
  assert.match(checked.reason ?? '', /file, not a folder/i);
});

function workspaceSkillContext() {
  const selected: string[] = [];
  const errors: string[] = [];
  const lines: string[] = [];
  return {
    selected,
    errors,
    lines,
    context: {
      workspace: '/current/folder',
      setWorkspace: (next: string) => selected.push(next),
      emit: (kind: string, text: string) => {
        if (kind === 'error') errors.push(text);
        else lines.push(text);
      },
    },
  };
}

test('/workspace switches to an existing folder', async () => {
  const workspace = sandbox();
  const fake = workspaceSkillContext();
  const skill = findSkill('workspace');
  assert.ok(skill);
  await skill.run(fake.context as never, workspace);
  assert.deepEqual(fake.selected, [path.resolve(workspace)]);
  assert.deepEqual(fake.errors, []);
});

test('/workspace refuses a missing folder and says so', async () => {
  const target = path.join(sandbox(), 'missing');
  const fake = workspaceSkillContext();
  const skill = findSkill('workspace');
  await skill?.run(fake.context as never, target);
  assert.deepEqual(fake.selected, []);
  assert.match(fake.errors[0] ?? '', /does not exist/i);
});

test('/workspace with no argument prints the current folder', async () => {
  const fake = workspaceSkillContext();
  const skill = findSkill('workspace');
  await skill?.run(fake.context as never, '   ');
  assert.deepEqual(fake.selected, [], 'nothing switches');
  assert.equal(fake.errors.length, 0);
  assert.match(fake.lines.join('\n'), /folder: \/current\/folder/);
});
