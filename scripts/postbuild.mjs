/**
 * Post-build step.
 *
 * TypeScript keeps the shebang, but the executable bit is not preserved by the
 * compiler and npm expects the bin target to be runnable. This makes the
 * result safe to run straight from a clone on macOS, Linux and Windows.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const entry = path.join(root, 'dist', 'src', 'index.js');

if (!fs.existsSync(entry)) {
  console.error(`postbuild: ${entry} is missing — did the TypeScript build fail?`);
  process.exit(1);
}

const source = fs.readFileSync(entry, 'utf8');
if (!source.startsWith('#!')) {
  fs.writeFileSync(entry, `#!/usr/bin/env node\n${source}`, 'utf8');
}

if (process.platform !== 'win32') {
  fs.chmodSync(entry, 0o755);
}

console.log('postbuild: dist/src/index.js is executable');
