#!/usr/bin/env node
/**
 * Remove the build output.
 *
 * Kept as a script instead of an inline `node -e` so it behaves the same on
 * every supported Node version and on every shell, including Windows cmd.exe.
 */
import {rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
rmSync(path.join(root, 'dist'), {recursive: true, force: true});
