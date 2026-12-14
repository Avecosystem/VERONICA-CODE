import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';

const {detectRunTarget, previewState, startPreview, stopPreview} = await import('../src/tools/preview.js');

/** Whatever happens, no server may stay behind and block the test runner. */
after(() => {
  stopPreview();
});

/** A throw-away workspace for the preview. */
function workspace(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-preview-'));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, content);
  }
  return root;
}

test('a plain website is served by the built-in preview server', () => {
  const root = workspace({'index.html': '<h1>hello</h1>', 'styles.css': 'body{}'});
  const target = detectRunTarget(root);
  assert.ok(target);
  assert.equal(target?.kind, 'static');
  assert.equal(target?.project, 'static');
});

test('a project with a dev script is started with that script', () => {
  const root = workspace({
    'package.json': JSON.stringify({name: 'demo', scripts: {dev: 'vite', test: 'node --test'}}),
    'index.html': '<h1>hi</h1>',
  });
  const target = detectRunTarget(root);
  assert.equal(target?.kind, 'command');
  assert.equal(target?.program, 'npm');
  assert.deepEqual(target?.args, ['run', 'dev']);
  assert.match(target?.detail ?? '', /dev/);
});

test('a project without a start script falls back to the website', () => {
  const root = workspace({'package.json': JSON.stringify({name: 'demo'}), 'index.html': '<h1>hi</h1>'});
  assert.equal(detectRunTarget(root)?.kind, 'static');
});

test('an empty folder has nothing to run', () => {
  const root = workspace({'readme.txt': 'nothing here'});
  assert.equal(detectRunTarget(root), null);
});

test('the preview serves the website and reports its address', async () => {
  const root = workspace({'index.html': '<h1>veronica</h1>', 'styles.css': 'body{color:red}'});
  const target = detectRunTarget(root);
  assert.ok(target);

  const result = await startPreview(root, target!);
  assert.equal(result.ok, true);
  const url = result.url ?? '';
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(previewState()?.url, url);

  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /veronica/);

  const css = await fetch(new URL('styles.css', url));
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);

  const stopped = stopPreview();
  assert.equal(stopped.ok, true);
  assert.equal(previewState(), null);
});

test('the preview never leaves the workspace and never serves a credential', async () => {
  const root = workspace({'index.html': '<h1>veronica</h1>', '.env': 'SECRET=1'});
  const outside = path.join(path.dirname(root), 'outside.txt');
  fs.writeFileSync(outside, 'not yours');

  const target = detectRunTarget(root);
  assert.ok(target);
  const result = await startPreview(root, target!);
  assert.equal(result.ok, true);
  const url = result.url ?? '';

  const escaped = await fetch(new URL('../outside.txt', url));
  assert.notEqual(escaped.status, 200);

  const secret = await fetch(new URL('.env', url));
  assert.notEqual(secret.status, 200);

  stopPreview();
  fs.rmSync(outside, {force: true});
});

test('only one preview runs at a time', async () => {
  const root = workspace({'index.html': '<h1>one</h1>'});
  const target = detectRunTarget(root);
  assert.ok(target);

  const first = await startPreview(root, target!);
  assert.equal(first.ok, true);
  const second = await startPreview(root, target!);
  assert.equal(second.ok, false);
  assert.match(second.reason ?? '', /already running/);

  stopPreview();
  assert.equal(stopPreview().ok, false);
});
