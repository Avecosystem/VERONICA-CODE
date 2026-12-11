import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Read the package version.
 *
 * The compiled entry point lives in dist/src, and npm installs the package
 * with the same layout, so the manifest is found by walking up until a
 * package.json for this package shows up.
 */
export function readVersion(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, 'package.json');
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {name?: string; version?: string};
        if (parsed.name === 'veronica-code' && parsed.version) return parsed.version;
      }
    } catch {
      // Keep walking; a broken manifest must not crash the CLI.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '0.0.0';
}
