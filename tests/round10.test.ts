import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Orchestrator} from '../src/agents/orchestrator.js';
import type {ApprovalRequest} from '../src/agents/types.js';
import {folderToCreate} from '../src/safety/paths.js';
import {inspectWorkspace} from '../src/ui/workspacePath.js';

/**
 * Round ten — the workspace belongs to the user.
 *
 * The tenth round started with a complaint: a folder kept appearing on the
 * user's Desktop. The application was never the culprit — it refuses a
 * missing workspace, asks before it creates a folder and keeps every write
 * inside the chosen folder. But a tool that runs on someone's disk deserves
 * a lock, and a lock needs tests.
 *
 * These tests say four things:
 * - a write that needs a new folder names that folder in the approval;
 * - the CLI refuses a workspace that does not exist and creates nothing;
 * - the picker reports a missing folder and creates nothing;
 * - no source file, and no README example, points at the user's Desktop.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

async function tempWorkspace(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'veronica-r10-'));
}

async function sourceFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, {withFileTypes: true})) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) found.push(full);
    }
  };
  await walk(root);
  return found;
}

test('a write that needs a new folder names the first folder it would create', async () => {
  const root = await tempWorkspace();
  try {
    // A file in the root needs no folder at all.
    assert.equal(folderToCreate(root, path.join(root, 'notes.md')), null);
    // A file two levels deep creates the top missing folder, not the last one.
    assert.equal(folderToCreate(root, path.join(root, 'src', 'app', 'main.ts')), 'src');
    // Once the first folder exists, the next one is named.
    await (await import('node:fs/promises')).mkdir(path.join(root, 'src'));
    assert.equal(folderToCreate(root, path.join(root, 'src', 'app', 'main.ts')), path.join('src', 'app'));
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('a path outside the workspace never gets a folder name', async () => {
  const root = await tempWorkspace();
  try {
    const outside = path.join(path.dirname(root), 'somewhere-else', 'file.ts');
    assert.equal(folderToCreate(root, outside), null);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('the approval says which folder the write would create', async () => {
  const root = await tempWorkspace();
  const requests: ApprovalRequest[] = [];
  try {
    const orchestrator = new Orchestrator({
      client: {
        chat: async () =>
          JSON.stringify({
            thought: 'writing the file',
            actions: [
              {
                type: 'write_file',
                path: path.join('src', 'app', 'main.ts'),
                content: 'export const answer = 42;\n',
              },
            ],
          }),
      } as never,
      workspace: root,
      gate: {
        request: async (request: ApprovalRequest) => {
          requests.push(request);
          return false; // the user says no, so nothing is written
        },
      },
      emit: () => undefined,
    });

    await orchestrator.runStage('coder', 'make a file');

    assert.equal(requests.length, 1, 'the write asked for approval exactly once');
    const detail = requests[0]?.detail ?? '';
    assert.match(detail, /src/, 'the approval names the folder that will be created');
    assert.ok(!detail.includes('Desktop'));
    // A denied write leaves the disk exactly as it was.
    assert.deepEqual(await readdir(root), []);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('the CLI refuses a workspace that does not exist and creates nothing', async () => {
  const parent = await tempWorkspace();
  const missing = path.join(parent, 'not-created');
  try {
    const cli = path.join(repoRoot, 'dist', 'src', 'index.js');
    const result = spawnSync(process.execPath, [cli, '--workspace', missing], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not exist/);
    assert.equal(existsSync(missing), false, 'the CLI did not create the folder');
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test('the picker reports a missing folder and creates nothing', async () => {
  const parent = await tempWorkspace();
  const missing = path.join(parent, 'new-folder');
  try {
    const checked = inspectWorkspace(missing);
    assert.equal(checked.ok, false);
    assert.equal(checked.missing, true);
    assert.equal(existsSync(missing), false, 'inspecting a path does not create it');
  } finally {
    await rm(parent, {recursive: true, force: true});
  }
});

test('no source file points at the user\'s Desktop', async () => {
  const files = await sourceFiles(path.join(repoRoot, 'src'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    assert.ok(!text.includes('Desktop'), `${path.relative(repoRoot, file)} mentions a Desktop path`);
  }
});

test('the README example does not point at a Desktop folder', async () => {
  const readme = await readFile(path.join(repoRoot, 'README.md'), 'utf8');
  const line = readme.split('\n').find((entry) => entry.startsWith('Build ·'));
  assert.ok(line, 'the prompt bar example is still in the README');
  assert.ok(!line.includes('Desktop'), 'the example folder is not on the Desktop');
});

test('the CI workflow uses current actions, a timeout and a concurrency group', async () => {
  const workflow = await readFile(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(workflow.includes('actions/checkout@v7'), 'checkout is on a current major');
  assert.ok(workflow.includes('actions/setup-node@v7'), 'setup-node is on a current major');
  assert.ok(workflow.includes('timeout-minutes'), 'a hanging job fails on its own');
  assert.ok(workflow.includes('cancel-in-progress'), 'a superseded run is cancelled');
});
