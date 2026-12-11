/**
 * File tools used by the agents.
 *
 * Writes are atomic (temp file + rename) so an interrupted run cannot leave a
 * half-written file behind, and the parent directory is created when needed.
 */
import fs from 'node:fs';
import path from 'node:path';
import {logger} from '../util/logger.js';

export interface ReadResult {
  ok: boolean;
  content?: string;
  reason?: string;
  truncated?: boolean;
}

const MAX_READ_BYTES = 400_000;

export function readTextFile(absolutePath: string, maxBytes = MAX_READ_BYTES): ReadResult {
  try {
    const stats = fs.statSync(absolutePath);
    if (stats.isDirectory()) return {ok: false, reason: 'That path is a directory, not a file.'};
    if (stats.size > maxBytes) {
      const handle = fs.openSync(absolutePath, 'r');
      try {
        const buffer = Buffer.alloc(maxBytes);
        fs.readSync(handle, buffer, 0, maxBytes, 0);
        return {
          ok: true,
          content: `${buffer.toString('utf8')}\n\n[truncated: file is ${stats.size} bytes]`,
          truncated: true,
        };
      } finally {
        fs.closeSync(handle);
      }
    }
    return {ok: true, content: fs.readFileSync(absolutePath, 'utf8')};
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return {ok: false, reason: 'The file does not exist.'};
    if (code === 'EACCES' || code === 'EPERM') return {ok: false, reason: 'The file cannot be read (permission denied).'};
    return {ok: false, reason: `The file could not be read: ${(error as Error).message}`};
  }
}

export interface WriteResult {
  ok: boolean;
  bytes?: number;
  reason?: string;
}

/** Write a file atomically. */
export function writeTextFileAtomic(absolutePath: string, content: string): WriteResult {
  try {
    const directory = path.dirname(absolutePath);
    fs.mkdirSync(directory, {recursive: true});
    const temp = path.join(directory, `.veronica-${process.pid}-${Date.now()}.tmp`);
    fs.writeFileSync(temp, content, {encoding: 'utf8', mode: 0o644});
    try {
      fs.renameSync(temp, absolutePath);
    } catch (error) {
      // Windows cannot rename over an existing file.
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform === 'win32' && (code === 'EEXIST' || code === 'EPERM' || code === 'EACCES')) {
        fs.rmSync(absolutePath, {force: true});
        fs.renameSync(temp, absolutePath);
      } else {
        throw error;
      }
    }
    logger.info('file written', {path: absolutePath, bytes: Buffer.byteLength(content, 'utf8')});
    return {ok: true, bytes: Buffer.byteLength(content, 'utf8')};
  } catch (error) {
    return {ok: false, reason: `The file could not be written: ${(error as Error).message}`};
  }
}

export function fileExists(absolutePath: string): boolean {
  try {
    return fs.existsSync(absolutePath);
  } catch {
    return false;
  }
}

export function deleteFile(absolutePath: string): boolean {
  try {
    fs.rmSync(absolutePath, {force: true});
    return true;
  } catch {
    return false;
  }
}

/** Produce a short preview of a file for the approval dialog. */
export function previewFile(absolutePath: string, maxLines = 12): string[] {
  const result = readTextFile(absolutePath, 20_000);
  if (!result.ok || !result.content) return [];
  return result.content.split(/\r?\n/).slice(0, maxLines);
}
