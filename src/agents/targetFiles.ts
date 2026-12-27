/**
 * Target files of a request.
 *
 * When the user asks to build, make or create something, the app has to say
 * which file(s) it will work on before the Coder touches anything:
 *
 * - a file the user named in the request (for example `src/app.js` or
 *   `index.html`) is used at exactly that path and checked first;
 * - a file the Planner names in its plan is checked as well;
 * - an existing file is reported with its size, a missing one is reported as
 *   a new file that will be created.
 *
 * Every path goes through the workspace guard, and only plain workspace
 * relative paths are accepted here — URLs, absolute paths and `..` are not
 * target files.
 */
import fs from 'node:fs';
import {resolveWorkspacePath} from '../safety/paths.js';
import type {PlanDocument} from './types.js';

/** Code and document extensions a bare file name may have. */
const CODE_EXTENSIONS = new Set([
  'html',
  'htm',
  'css',
  'scss',
  'sass',
  'less',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'json',
  'md',
  'mdx',
  'txt',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'swift',
  'php',
  'vue',
  'svelte',
  'sh',
  'yml',
  'yaml',
  'toml',
  'xml',
  'sql',
  'csv',
]);

export interface TargetFileCheck {
  /** Workspace-relative path, forward slashes. */
  path: string;
  exists: boolean;
  isDirectory: boolean;
  bytes: number;
}

/**
 * Clean one path candidate.
 *
 * Returns `null` for anything that is not a plain workspace-relative file
 * path: URLs, absolute paths, home paths and anything with `..`.
 */
export function normalizeTargetPath(raw: string): string | null {
  const cleaned = raw.trim().replace(/^['"`(]+|['"`),.;:]+$/g, '').replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)) return null;
  if (cleaned.startsWith('/') || cleaned.startsWith('~')) return null;
  const parts = cleaned.split('/').filter((part) => part && part !== '.');
  if (parts.length === 0 || parts.includes('..')) return null;
  return parts.join('/');
}

/**
 * Find the file paths a user wrote in their request.
 *
 * A bare name is accepted only when it has a code or document extension, so
 * "make example.com" is not mistaken for the file `example.com`; a path with
 * a slash is accepted when it ends in a short extension.
 */
export function extractExplicitPaths(task: string): string[] {
  const pattern = /(?<![\w./:-])((?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z0-9]{1,8})(?![\w/])/g;
  const found: string[] = [];
  for (const match of task.matchAll(pattern)) {
    const token = match[1] ?? '';
    const dot = token.lastIndexOf('.');
    const extension = dot >= 0 ? token.slice(dot + 1).toLowerCase() : '';
    if (!token.includes('/') && !CODE_EXTENSIONS.has(extension)) continue;
    const normalised = normalizeTargetPath(token);
    if (!normalised) continue;
    if (!found.includes(normalised)) found.push(normalised);
  }
  return found;
}

/** The files a plan names, plus any path the user named explicitly. */
export function collectPlanTargets(plan: PlanDocument, task: string): string[] {
  const found: string[] = [];
  const add = (raw: string | undefined) => {
    if (!raw) return;
    const normalised = normalizeTargetPath(raw);
    if (normalised && !found.includes(normalised)) found.push(normalised);
  };
  for (const step of plan.steps) add(step.file);
  for (const explicit of extractExplicitPaths(task)) add(explicit);
  return found;
}

/** Check every target file inside the workspace: exists or will be created. */
export function checkTargetFiles(workspace: string, paths: readonly string[]): TargetFileCheck[] {
  const checks: TargetFileCheck[] = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    const normalised = normalizeTargetPath(raw);
    if (!normalised || seen.has(normalised)) continue;
    const resolution = resolveWorkspacePath(workspace, normalised);
    if (!resolution.ok || !resolution.absolute || !resolution.relative) continue;
    const path = resolution.relative.replace(/\\/g, '/');
    if (seen.has(path)) continue;
    seen.add(path);
    try {
      const stat = fs.statSync(resolution.absolute);
      checks.push({
        path,
        exists: true,
        isDirectory: stat.isDirectory(),
        bytes: stat.isDirectory() ? 0 : stat.size,
      });
    } catch {
      checks.push({path, exists: false, isDirectory: false, bytes: 0});
    }
  }
  return checks;
}

/** The one-line notice the user reads before the build starts. */
export function targetFileNotice(check: TargetFileCheck): string {
  if (check.exists && check.isDirectory) {
    return `will work on: ${check.path}/ — existing folder`;
  }
  if (check.exists) {
    return `will work on: ${check.path} — existing file (${check.bytes} bytes), checked`;
  }
  return `will work on: ${check.path} — new file, it will be created`;
}

/**
 * The context block the Planner reads when the user named a path.
 *
 * It tells the Planner to check an existing file first and to keep the
 * complete code in the exact path the user asked for.
 */
export function explicitPathsPrompt(workspace: string, task: string): string {
  const paths = extractExplicitPaths(task);
  if (paths.length === 0) return '';
  const checks = checkTargetFiles(workspace, paths);
  if (checks.length === 0) return '';
  const lines = checks.map((check) => {
    if (check.exists && !check.isDirectory) {
      return `- ${check.path}: exists (${check.bytes} bytes) — check it with read_file before changing it and put the complete code in this exact file.`;
    }
    if (check.exists && check.isDirectory) {
      return `- ${check.path}/: folder exists — inspect it with list_dir and keep the files inside it.`;
    }
    return `- ${check.path}: does not exist yet — plan to create it at this exact path and put the complete code in this file.`;
  });
  return `\nExplicit file path(s) the user named:\n${lines.join('\n')}\n`;
}
