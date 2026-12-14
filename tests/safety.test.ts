import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkCommand, parseCommand} from '../src/safety/commands.js';
import {isSensitivePath, resolveWorkspacePath} from '../src/safety/paths.js';
import {buildChildEnv} from '../src/safety/env.js';
import {validateEndpoint} from '../src/safety/endpoint.js';

function tempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-test-'));
}

test('command policy allows verification commands', () => {
  assert.equal(checkCommand('npm test', '/tmp').allowed, true);
  assert.equal(checkCommand('npm run lint', '/tmp').allowed, true);
  assert.equal(checkCommand('npm run typecheck', '/tmp').allowed, true);
  assert.equal(checkCommand('cargo test', '/tmp').allowed, true);
  assert.equal(checkCommand('cargo fmt --check', '/tmp').allowed, true);
  assert.equal(checkCommand('pytest -q', '/tmp').allowed, true);
  assert.equal(checkCommand('git status', '/tmp').allowed, true);
  assert.equal(checkCommand('tsc --noEmit', '/tmp').allowed, true);
});

test('command policy blocks destructive and network programs', () => {
  assert.equal(checkCommand('rm -rf /', '/tmp').allowed, false);
  assert.equal(checkCommand('curl https://example.com', '/tmp').allowed, false);
  assert.equal(checkCommand('sudo reboot', '/tmp').allowed, false);
  assert.equal(checkCommand('npm publish', '/tmp').allowed, false);
  assert.equal(checkCommand('npm install left-pad', '/tmp').allowed, false);
  assert.equal(checkCommand('npm run deploy', '/tmp').allowed, false);
  assert.equal(checkCommand('cargo fmt', '/tmp').allowed, false);
  assert.equal(checkCommand('tsc', '/tmp').allowed, false);
  assert.equal(checkCommand('git push', '/tmp').allowed, false);
});

test('command policy blocks shell metacharacters and path escapes', () => {
  assert.equal(checkCommand('npm test && rm -rf /', '/tmp').allowed, false);
  assert.equal(checkCommand('npm test; echo hi', '/tmp').allowed, false);
  assert.equal(checkCommand('npm test | tee log', '/tmp').allowed, false);
  assert.equal(checkCommand('npm test $(whoami)', '/tmp').allowed, false);
  assert.equal(checkCommand('npm test > out.txt', '/tmp').allowed, false);
  assert.equal(checkCommand('cat ../../etc/passwd', '/tmp').allowed, false);
  assert.equal(checkCommand('npm test ../../etc', '/tmp').allowed, false);
});

test('command tokenizer keeps quoted arguments together', () => {
  const parsed = parseCommand('npm test -- --grep "two words"');
  assert.ok(parsed);
  assert.equal(parsed.program, 'npm');
  assert.deepEqual(parsed.args, ['test', '--', '--grep', 'two words']);
});

test('paths outside the workspace are refused', () => {
  const root = tempWorkspace();
  const outside = path.resolve(root, '..', 'outside.txt');
  assert.equal(resolveWorkspacePath(root, '../outside.txt').ok, false);
  assert.equal(resolveWorkspacePath(root, outside).ok, false);
  assert.equal(resolveWorkspacePath(root, 'nested/file.ts').ok, true);
});

test('symlinks that leave the workspace are refused', () => {
  const root = tempWorkspace();
  const outsideDir = tempWorkspace();
  fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'nope');
  try {
    fs.symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(root, 'link.txt'));
  } catch {
    return; // Symlinks may be unavailable (Windows without developer mode).
  }
  const resolution = resolveWorkspacePath(root, 'link.txt');
  assert.equal(resolution.ok, false);
  assert.match(resolution.reason ?? '', /symlink/);
});

test('credential files are treated as sensitive', () => {
  assert.equal(isSensitivePath('.env'), true);
  assert.equal(isSensitivePath('config/.env.production'), true);
  assert.equal(isSensitivePath('certs/server.pem'), true);
  assert.equal(isSensitivePath('id_rsa'), true);
  assert.equal(isSensitivePath('.ssh/config'), true);
  assert.equal(isSensitivePath('src/index.ts'), false);
});

test('sensitive paths are refused inside the workspace', () => {
  const root = tempWorkspace();
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1');
  const resolution = resolveWorkspacePath(root, '.env');
  assert.equal(resolution.ok, false);
  assert.equal(resolution.sensitive, true);
});

test('the child environment never carries credentials', () => {
  process.env.VERONICA_API_KEY = 'super-secret-value';
  const env = buildChildEnv();
  assert.equal(env.VERONICA_API_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  // The path variable is spelled "Path" on Windows and "PATH" everywhere
  // else, and the child needs the spelling of its own platform.
  const pathEntry = Object.entries(env).find(([name]) => name.toLowerCase() === 'path');
  assert.ok(pathEntry?.[1], 'the child must find its programs');
  assert.equal(pathEntry?.[1], process.env.PATH ?? process.env.Path);
  delete process.env.VERONICA_API_KEY;
});

test('the child environment keeps the spelling of the path variable', () => {
  const env = buildChildEnv();
  const names = Object.keys(env).filter((name) => name.toLowerCase() === 'path');
  assert.equal(names.length, 1, 'there is exactly one path variable');
  const own = Object.keys(process.env).find((name) => name.toLowerCase() === 'path');
  assert.equal(names[0], own, 'the name of the parent environment is kept');
});

test('endpoint trust allows built-in providers and loopback only', () => {
  assert.equal(validateEndpoint('https://openrouter.ai/api/v1').ok, true);
  assert.equal(validateEndpoint('https://api.openai.com/v1').ok, true);
  assert.equal(validateEndpoint('http://127.0.0.1:11434/v1').ok, true);
  assert.equal(validateEndpoint('http://localhost:8080/v1').ok, true);

  const refused = validateEndpoint('https://models.example.com/v1');
  assert.equal(refused.ok, false);
  assert.match(refused.reason ?? '', /allow-host/);

  assert.equal(validateEndpoint('https://models.example.com/v1', ['models.example.com']).ok, true);
  assert.equal(validateEndpoint('http://models.example.com/v1', ['models.example.com']).ok, false);
});
