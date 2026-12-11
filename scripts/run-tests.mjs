#!/usr/bin/env node
/**
 * Run the compiled unit tests.
 *
 * The test files are collected here instead of relying on a shell glob or on
 * `node --test <dir>`, because neither behaves the same on Node 18, 20, 22 and
 * on Windows cmd.exe. The list is passed to the test runner explicitly.
 */
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'dist', 'tests');

let entries = [];
try {
  entries = readdirSync(testDir);
} catch {
  console.error(`No compiled tests found in ${testDir}. Run "npm run build" first.`);
  process.exit(1);
}

const files = entries
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join(testDir, name));

if (files.length === 0) {
  console.error(`No compiled test files found in ${testDir}.`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], {stdio: 'inherit'});
process.exit(result.status ?? 1);
