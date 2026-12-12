/**
 * Workspace path helpers.
 *
 * The picker and the tests share this module: the rules for `~`, relative
 * paths, "does not exist yet" and "not a directory" should not live inside a
 * React component where they cannot be checked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface WorkspaceCheck {
  /** The path can be used right now. */
  ok: boolean;
  /** The absolute path, whether or not it exists. */
  absolute: string;
  /** The folder does not exist yet; offer to create it. */
  missing?: boolean;
  /** A human-readable reason when the path cannot be used. */
  reason?: string;
}

/** `~` and `~/…` only; `~user` is deliberately not expanded. */
export function expandHome(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/')) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

export function inspectWorkspace(target: string): WorkspaceCheck {
  const absolute = path.resolve(expandHome(target));
  try {
    const stats = fs.statSync(absolute);
    if (!stats.isDirectory()) {
      return {ok: false, reason: 'That path is a file, not a folder.', absolute};
    }
    fs.accessSync(absolute, fs.constants.W_OK);
    return {ok: true, absolute};
  } catch (error) {
    const code = (error as {code?: string}).code;
    if (code === 'ENOENT') {
      return {ok: false, missing: true, reason: 'That folder does not exist yet.', absolute};
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return {ok: false, reason: 'That folder is not writable.', absolute};
    }
    return {ok: false, reason: (error as Error).message, absolute};
  }
}
