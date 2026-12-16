/**
 * Path safety.
 *
 * Every file the agents touch is resolved inside the workspace root:
 * - `..` traversal and absolute paths outside the root are rejected;
 * - symlinks that point outside the root are rejected;
 * - sensitive files (credentials, keys, dotenv files…) are never read, written
 *   or shown to the model.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface PathResolution {
  ok: boolean;
  absolute?: string;
  relative?: string;
  reason?: string;
  sensitive?: boolean;
}

const SENSITIVE_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.development',
  '.env.production',
  '.env.test',
  '.npmrc',
  '.pypirc',
  '.netrc',
  '.htpasswd',
  '.git-credentials',
  'credentials',
  'credentials.json',
  'secrets.json',
  'secrets.yaml',
  'secrets.yml',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'known_hosts',
  'authorized_keys',
  '.kubeconfig',
  'keystore',
]);

const SENSITIVE_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.keystore',
  '.jks',
  '.ppk',
  '.crt',
  '.der',
  '.asc',
  '.gpg',
  '.kdbx',
]);

const SENSITIVE_DIRECTORIES = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.gcloud']);

/** Heuristic check: does this path look like it contains a credential? */
export function isSensitivePath(candidate: string): boolean {
  const normalised = candidate.replace(/\\/g, '/').toLowerCase();
  const segments = normalised.split('/').filter(Boolean);
  const base = segments.at(-1) ?? '';

  if (SENSITIVE_DIRECTORIES.has(base)) return true;
  if (segments.some((segment) => SENSITIVE_DIRECTORIES.has(segment))) return true;
  if (SENSITIVE_NAMES.has(base)) return true;
  if (base.startsWith('.env')) return true;
  if (base.endsWith('.secret') || base.endsWith('.secrets')) return true;
  if (base.startsWith('service-account') && base.endsWith('.json')) return true;

  const extension = path.extname(base);
  if (SENSITIVE_EXTENSIONS.has(extension)) return true;

  return false;
}

function isInside(root: string, target: string): boolean {
  if (root === target) return true;
  const relative = path.relative(root, target);
  if (relative === '') return true;
  if (path.isAbsolute(relative)) return false;
  return !relative.split(path.sep).includes('..');
}

function nearestExistingAncestor(target: string): string {
  let current = target;
  for (;;) {
    if (fs.existsSync(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

/**
 * The folder a write would have to create, if any.
 *
 * A write to `src/app/main.ts` in an empty workspace creates `src/app` on the
 * way. The user is asked to approve that write, so the dialog has to say what
 * else appears on the disk — a folder that nobody mentioned is still a folder
 * that was created on the user's machine.
 *
 * The answer is the **first** missing folder on the way, not the last one:
 * `src/app` is what the user has to picture, `src/app/main.ts` is already on
 * the screen.
 */
export function folderToCreate(root: string, absolutePath: string): string | null {
  const parent = path.dirname(absolutePath);
  if (fs.existsSync(parent)) return null;
  // The root can be reached through a symlink (`/tmp` is a link on macOS),
  // while the path that comes back from the resolver is the real one. Both
  // sides have to be spelled the same way before they can be compared.
  let rootReal = root;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    // A root that does not exist has no real path; the comparison below will
    // simply find nothing inside it.
  }
  // Canonicalise the parent: the part that exists is resolved through its
  // symlinks, the part that does not is kept as it was written.
  const ancestor = nearestExistingAncestor(parent);
  let ancestorReal: string;
  try {
    ancestorReal = fs.realpathSync(ancestor);
  } catch {
    return null;
  }
  const tail = path.relative(ancestor, parent).split(path.sep).filter(Boolean);
  if (tail.length === 0) return null;
  // The first folder that does not exist yet — the one the write would create.
  const firstMissing = path.join(ancestorReal, tail[0] as string);
  const relative = path.relative(rootReal, firstMissing);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return relative;
}

/**
 * Resolve a candidate path (from the model) to an absolute path inside the
 * workspace. Symlinks are followed and checked so a link cannot be used to
 * escape the workspace.
 */
export function resolveWorkspacePath(root: string, candidate: string): PathResolution {
  const raw = candidate.trim();
  if (!raw) return {ok: false, reason: 'The path is empty.'};
  if (raw.includes('\0')) return {ok: false, reason: 'The path contains an invalid character.'};

  let rootReal: string;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    return {ok: false, reason: `The workspace root does not exist: ${root}`};
  }

  const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(rootReal, raw);
  if (!isInside(rootReal, absolute)) {
    return {ok: false, reason: 'The path points outside the workspace and was refused.'};
  }

  // Follow symlinks on the existing part of the path.
  const ancestor = nearestExistingAncestor(absolute);
  let ancestorReal: string;
  try {
    ancestorReal = fs.realpathSync(ancestor);
  } catch {
    return {ok: false, reason: 'The path could not be resolved.'};
  }
  if (!isInside(rootReal, ancestorReal)) {
    return {ok: false, reason: 'The path resolves through a symlink that leaves the workspace and was refused.'};
  }

  const relative = path.relative(rootReal, absolute) || '.';
  if (isSensitivePath(relative)) {
    return {ok: false, sensitive: true, reason: 'The path looks like a credential file and is protected.'};
  }

  return {ok: true, absolute, relative};
}

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  'coverage',
  'vendor',
  '.idea',
  '.vscode',
  '.gradle',
  'Pods',
]);

export interface ListEntry {
  name: string;
  type: 'file' | 'directory';
  size?: number;
}

export interface ListResult {
  ok: boolean;
  entries?: ListEntry[];
  reason?: string;
}

/** List a directory inside the workspace, skipping noisy and sensitive entries. */
export function listWorkspace(root: string, relativeDir: string, options: {maxEntries?: number} = {}): ListResult {
  const resolution = resolveWorkspacePath(root, relativeDir || '.');
  if (!resolution.ok || !resolution.absolute) {
    return {ok: false, reason: resolution.reason ?? 'The directory could not be resolved.'};
  }
  let stats: fs.Stats;
  try {
    stats = fs.statSync(resolution.absolute);
  } catch {
    return {ok: false, reason: 'The directory does not exist.'};
  }
  if (!stats.isDirectory()) {
    return {ok: false, reason: 'That path is not a directory.'};
  }
  let names: string[];
  try {
    names = fs.readdirSync(resolution.absolute);
  } catch (error) {
    return {ok: false, reason: `The directory could not be read: ${(error as Error).message}`};
  }
  const maxEntries = options.maxEntries ?? 200;
  const entries: ListEntry[] = [];
  for (const name of names.sort()) {
    if (entries.length >= maxEntries) break;
    if (SKIP_DIRECTORIES.has(name)) continue;
    if (isSensitivePath(name)) continue;
    let child: fs.Stats | null = null;
    try {
      child = fs.lstatSync(path.join(resolution.absolute, name));
    } catch {
      continue;
    }
    if (child.isSymbolicLink()) continue;
    entries.push({
      name,
      type: child.isDirectory() ? 'directory' : 'file',
      size: child.isFile() ? child.size : undefined,
    });
  }
  return {ok: true, entries};
}
