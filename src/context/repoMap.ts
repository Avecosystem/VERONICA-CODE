/**
 * The repository map.
 *
 * Idea taken from the DeepSeek-Coder research repository: before a model
 * writes code it should know the shape of the project it is working in. A
 * compact tree of the workspace costs a few hundred tokens and saves the
 * model from guessing where things live — or from asking the user for a
 * layout it could have looked at.
 *
 * The map is deliberately bounded: a huge repository must not flood the
 * context window, so the walk stops at a depth and at a number of entries and
 * says so when it did.
 */
import fs from 'node:fs';
import path from 'node:path';
import {isSensitivePath} from '../safety/paths.js';
import {languageForPath} from '../languages/registry.js';

export interface RepoMapOptions {
  /** How many entries the map may contain. */
  maxEntries?: number;
  /** How deep the walk may go. */
  maxDepth?: number;
}

export interface RepoMap {
  /** The tree, ready to be put into a prompt. */
  text: string;
  /** How many files were found. */
  files: number;
  /** How many directories were found. */
  directories: number;
  /** File count per language id. */
  languages: Record<string, number>;
  /** True when the walk hit a limit. */
  truncated: boolean;
}

/** Directories that never help the model understand the project. */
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
  '.turbo',
  '.veronica',
]);

/** Files that describe the stack and are therefore always worth showing. */
const KEY_FILES = new Set([
  'package.json',
  'package-lock.json',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'requirements.txt',
  'pom.xml',
  'build.gradle',
  'Makefile',
  'README.md',
  'AGENTS.md',
]);

const DEFAULT_MAX_ENTRIES = 160;
const DEFAULT_MAX_DEPTH = 3;

export function buildRepoMap(workspace: string, options: RepoMapOptions = {}): RepoMap {
  const root = path.resolve(workspace);
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;

  const lines: string[] = [];
  const languages: Record<string, number> = {};
  let files = 0;
  let directories = 0;
  let entries = 0;
  let truncated = false;

  const walk = (dir: string, prefix: string, depth: number): void => {
    if (depth > maxDepth) {
      truncated = true;
      return;
    }
    let names: string[];
    try {
      names = fs
        .readdirSync(dir, {withFileTypes: true})
        .filter((entry) => !entry.name.startsWith('.') || entry.name === '.github')
        .map((entry) => entry.name)
        .sort();
    } catch {
      return;
    }

    for (const name of names) {
      if (entries >= maxEntries) {
        truncated = true;
        return;
      }
      if (SKIP_DIRECTORIES.has(name)) continue;
      if (isSensitivePath(name)) continue;

      let child: fs.Stats | null = null;
      try {
        child = fs.lstatSync(path.join(dir, name));
      } catch {
        continue;
      }
      if (child.isSymbolicLink()) continue;

      entries += 1;
      if (child.isDirectory()) {
        directories += 1;
        lines.push(`${prefix}${name}/`);
        walk(path.join(dir, name), `${prefix}  `, depth + 1);
        continue;
      }
      if (!child.isFile()) continue;

      files += 1;
      lines.push(`${prefix}${name}`);
      const language = languageForPath(name);
      if (language) {
        languages[language.id] = (languages[language.id] ?? 0) + 1;
      }
    }
  };

  walk(root, '', 1);

  const summary = languageSummary(languages);
  const header = [
    `Workspace: ${root}`,
    `${files} file(s), ${directories} director(ies)${summary ? ` · ${summary}` : ''}`,
  ];
  const body = lines.length > 0 ? lines : ['(the workspace is empty)'];
  const footer = truncated ? ['(the map was cut short — ask for a directory to see more)'] : [];

  return {
    text: [...header, '', ...body, ...footer].join('\n'),
    files,
    directories,
    languages,
    truncated,
  };
}

/** "TypeScript 12 · Markdown 3" — the stack in one line. */
export function languageSummary(languages: Record<string, number>): string {
  const entries = Object.entries(languages).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return '';
  return entries.map(([id, count]) => `${id} ${count}`).join(' · ');
}

/**
 * The key files of a workspace — the manifests that say which stack is in use.
 *
 * The Planner reads these before it plans, so a TypeScript project is not
 * planned as a Python project.
 */
export function keyProjectFiles(workspace: string): string[] {
  const root = path.resolve(workspace);
  const found: string[] = [];
  for (const name of KEY_FILES) {
    try {
      if (fs.existsSync(path.join(root, name))) found.push(name);
    } catch {
      // A file that cannot be checked simply is not listed.
    }
  }
  return found;
}
