/**
 * User skills — reusable instructions the user writes or downloads.
 *
 * A skill file is Markdown with a front-matter block:
 *
 * ```markdown
 * ---
 * name: deploy
 * description: Deploy the app to production
 * ---
 * Run the deployment checklist, then report what changed.
 * ```
 *
 * A JSON file (`.json`) with `{"name": "...", "description": "...",
 * "instructions": "..."}` is accepted as well.
 *
 * Skills are looked up in two places:
 * - the global directory (`<config>/skills`), shared by every workspace,
 * - the project directory (`<workspace>/.veronica/skills`), scoped to one
 *   repository. A project skill wins over a global skill with the same name.
 *
 * Security rules that this module enforces:
 * - names are slugs (`[a-z0-9][a-z0-9._-]{0,39}`) and every derived file name
 *   is sanitised, so a skill can never escape its skills directory,
 * - nothing inside a skill file is ever executed,
 * - downloads must use TLS (`https://`) and are limited to 256 KB,
 * - a skill is never written outside of the global/project skills directories.
 */
import fs from 'node:fs';
import path from 'node:path';
import {configDir} from '../config.js';

export interface UserSkillDefinition {
  /** Slug, e.g. "deploy" — used as the slash command name. */
  name: string;
  /** One-line summary shown in the command palette. */
  description: string;
  /** The body the model will receive. */
  instructions: string;
  /** Absolute path of the file the definition came from. */
  source: string;
}

export interface UserSkillOptions {
  /** Overwrite an existing skill file instead of refusing to touch it. */
  force?: boolean;
}

type SkillFormat = 'markdown' | 'json';

const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const MAX_SKILL_BYTES = 256 * 1024;
const SKILL_EXTENSIONS: readonly string[] = ['.md', '.json'];
const SIZE_ERROR = `The skill is larger than the ${MAX_SKILL_BYTES / 1024} KB limit.`;

/**
 * The global skills directory.
 *
 * `VERONICA_CONFIG_DIR` overrides the platform config directory. It exists so
 * tests (and sandboxes) can redirect the global skills away from the real user
 * configuration directory; when it is not set the platform-native location is
 * used.
 */
export function globalSkillsDir(): string {
  const override = process.env.VERONICA_CONFIG_DIR?.trim();
  return path.join(override || configDir(), 'skills');
}

/** The project-scoped skills directory of a workspace. */
export function projectSkillsDir(workspace: string): string {
  return path.join(path.resolve(workspace), '.veronica', 'skills');
}

/**
 * Parse the content of a skill file. Returns `null` when the file does not
 * contain a usable name (or cannot be understood at all).
 */
export function parseSkillFile(content: string, source: string): UserSkillDefinition | null {
  const parsed = parseSkillContent(content, source);
  return parsed ? parsed.definition : null;
}

/** The file name a skill is stored under, e.g. "deploy" -> "deploy.md". */
export function skillFileName(name: string): string {
  return `${skillFileBase(name)}.md`;
}

/**
 * Create a template skill in the global skills directory.
 *
 * `workspace` is accepted so callers can use one signature for both scopes;
 * the template itself is always written globally.
 */
export function createUserSkill(
  name: string,
  workspace: string,
  options: UserSkillOptions = {},
): UserSkillDefinition {
  void workspace;
  const normalized = normalizeName(name);
  if (!isValidSkillName(normalized)) {
    throw new Error(
      `"${name}" is not a valid skill name. Use lowercase letters, digits, ".", "_" or "-", starting with a letter or digit.`,
    );
  }
  const dir = globalSkillsDir();
  fs.mkdirSync(dir, {recursive: true});
  const target = path.join(dir, skillFileName(normalized));
  assertWritable(target, normalized, options.force);
  fs.writeFileSync(target, skillTemplate(normalized), 'utf8');
  const definition = parseSkillFile(fs.readFileSync(target, 'utf8'), target);
  if (!definition) throw new Error('The skill template could not be parsed.');
  return definition;
}

/**
 * Install a skill from a local path or an `https://` URL into the global
 * skills directory. The file is parsed before it is stored so the file name is
 * derived from the skill name inside the file.
 */
export async function installUserSkill(
  source: string,
  workspace: string,
  options: UserSkillOptions = {},
): Promise<UserSkillDefinition> {
  void workspace;
  const trimmed = typeof source === 'string' ? source.trim() : '';
  if (!trimmed) throw new Error('A skill source is required.');
  if (/^http:\/\//i.test(trimmed)) {
    throw new Error('Only https:// URLs are supported when installing a skill.');
  }
  if (/^https:\/\//i.test(trimmed)) {
    return installFromUrl(trimmed, options);
  }
  return installFromLocalPath(trimmed, options);
}

/**
 * Remove a skill file — the global one first, then the project one.
 */
export function removeUserSkill(
  name: string,
  workspace: string,
): {removed: boolean; reason?: string} {
  const normalized = normalizeName(name);
  if (!isValidSkillName(normalized)) {
    return {removed: false, reason: `"${name}" is not a valid skill name.`};
  }
  const base = skillFileBase(normalized);
  const directories = [globalSkillsDir(), projectSkillsDir(workspace)];
  for (const dir of directories) {
    for (const extension of SKILL_EXTENSIONS) {
      const target = path.join(dir, `${base}${extension}`);
      if (fs.existsSync(target)) {
        fs.rmSync(target, {force: true});
        return {removed: true};
      }
    }
  }
  return {removed: false, reason: `Skill "${normalized}" not found.`};
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

/**
 * Load every readable skill of the global and the project directory. Project
 * skills override global skills with the same name. Invalid files are skipped
 * silently and a missing directory is not an error.
 */
export function loadUserSkills(workspace: string): UserSkillDefinition[] {
  const global = collectSkills(listSkillFiles(globalSkillsDir()));
  const project = collectSkills(listSkillFiles(projectSkillsDir(workspace)));
  const byName = new Map<string, UserSkillDefinition>();
  for (const skill of global) byName.set(skill.name, skill);
  for (const skill of project) byName.set(skill.name, skill);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function listSkillFiles(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, {withFileTypes: true})
      .filter(entry => entry.isFile() || entry.isSymbolicLink())
      .map(entry => entry.name)
      .filter(name => SKILL_EXTENSIONS.includes(path.extname(name).toLowerCase()))
      .sort()
      .map(name => path.join(dir, name));
  } catch {
    return [];
  }
}

function collectSkills(files: string[]): UserSkillDefinition[] {
  const byName = new Map<string, UserSkillDefinition>();
  for (const file of files) {
    const skill = readSkillFile(file);
    if (!skill) continue;
    if (!byName.has(skill.name)) byName.set(skill.name, skill);
  }
  return [...byName.values()];
}

function readSkillFile(file: string): UserSkillDefinition | null {
  try {
    return parseSkillFile(fs.readFileSync(file, 'utf8'), file);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Installing                                                          */
/* ------------------------------------------------------------------ */

function installFromLocalPath(sourcePath: string, options: UserSkillOptions): UserSkillDefinition {
  const absolute = path.resolve(sourcePath);
  let size: number;
  try {
    const stats = fs.statSync(absolute);
    if (!stats.isFile()) throw new Error('The skill source is not a file.');
    size = stats.size;
  } catch (error) {
    throw new Error(`The skill file could not be read: ${(error as Error).message}`);
  }
  if (size > MAX_SKILL_BYTES) throw new Error(SIZE_ERROR);
  const bytes = fs.readFileSync(absolute);
  if (bytes.byteLength > MAX_SKILL_BYTES) throw new Error(SIZE_ERROR);
  return installBytes(bytes, absolute, options);
}

async function installFromUrl(url: string, options: UserSkillOptions): Promise<UserSkillDefinition> {
  const response = await fetch(url);
  if (!response.ok) {
    const status = response.statusText ? `${response.status} ${response.statusText}` : `${response.status}`;
    throw new Error(`The skill could not be downloaded (HTTP ${status}).`);
  }
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_SKILL_BYTES) throw new Error(SIZE_ERROR);
  const bytes = await readLimitedBody(response);
  return installBytes(bytes, 'download.md', options);
}

async function readLimitedBody(response: Response): Promise<Buffer> {
  const body = response.body;
  if (!body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_SKILL_BYTES) throw new Error(SIZE_ERROR);
    return buffer;
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_SKILL_BYTES) {
        await reader.cancel();
        throw new Error(SIZE_ERROR);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function installBytes(bytes: Buffer, formatSource: string, options: UserSkillOptions): UserSkillDefinition {
  const parsed = parseSkillContent(bytes.toString('utf8'), formatSource);
  if (!parsed) {
    throw new Error('The skill file does not contain a valid name.');
  }
  const dir = globalSkillsDir();
  const target = path.join(dir, `${skillFileBase(parsed.definition.name)}${parsed.format === 'json' ? '.json' : '.md'}`);
  assertWritable(target, parsed.definition.name, options.force);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(target, bytes);
  return {...parsed.definition, source: target};
}

/** Refuse to replace an existing skill file unless the caller forces it. */
function assertWritable(target: string, name: string, force: boolean | undefined): void {
  if (force) return;
  const dir = path.dirname(target);
  const base = path.basename(target, path.extname(target));
  for (const extension of SKILL_EXTENSIONS) {
    if (fs.existsSync(path.join(dir, `${base}${extension}`))) {
      throw new Error(`A skill named "${name}" already exists. Use force to overwrite it.`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

function parseSkillContent(
  content: string,
  source: string,
): {definition: UserSkillDefinition; format: SkillFormat} | null {
  if (typeof content !== 'string') return null;
  const text = content.replace(/^\uFEFF/, '');
  if (source.toLowerCase().endsWith('.json')) {
    const definition = parseJsonSkill(text, source);
    return definition ? {definition, format: 'json'} : null;
  }
  const markdown = parseMarkdownSkill(text, source);
  if (markdown) return {definition: markdown, format: 'markdown'};
  const json = parseJsonSkill(text, source);
  return json ? {definition: json, format: 'json'} : null;
}

function parseMarkdownSkill(content: string, source: string): UserSkillDefinition | null {
  const frontMatter = parseFrontMatter(content);
  if (!frontMatter) return null;
  const name = normalizeName(frontMatter.fields.name ?? '');
  if (!isValidSkillName(name)) return null;
  const description = (frontMatter.fields.description ?? '').trim();
  return {
    name,
    description,
    instructions: frontMatter.body,
    source: resolveSource(source),
  };
}

function parseJsonSkill(content: string, source: string): UserSkillDefinition | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const name = normalizeName(typeof record.name === 'string' ? record.name : '');
  if (!isValidSkillName(name)) return null;
  const description = typeof record.description === 'string' ? record.description.trim() : '';
  const instructions = typeof record.instructions === 'string' ? record.instructions.trim() : '';
  return {name, description, instructions, source: resolveSource(source)};
}

function parseFrontMatter(content: string): {fields: Record<string, string>; body: string} | null {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines[0]?.trim() !== '---') return null;
  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]?.trim() === '---') {
      end = index;
      break;
    }
  }
  if (end === -1) return null;
  const fields: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf(':');
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim().toLowerCase();
    if (!key) continue;
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    fields[key] = value;
  }
  return {fields, body: lines.slice(end + 1).join('\n').trim()};
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function normalizeName(raw: string): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidSkillName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

/** Reduce any string to a safe file base name: no separators, no "..". */
function skillFileBase(raw: string): string {
  const cleaned = normalizeName(raw)
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.]+/, '')
    .replace(/[.]+$/, '')
    .slice(0, 40);
  return cleaned || 'skill';
}

function resolveSource(source: string): string {
  if (/^https?:\/\//i.test(source)) return source;
  return path.resolve(source);
}

function skillTemplate(name: string): string {
  return [
    '---',
    `name: ${name}`,
    'description: One-line summary shown in the / command palette',
    '---',
    '',
    `# ${name}`,
    '',
    '<!-- Replace the lines below with the instructions the model should receive. -->',
    '',
    '1. Explain what this skill does.',
    '2. List the steps to run, in order.',
    '3. Say what to report back to the user.',
    '',
    '<!-- Example:',
    '1. Build the project.',
    '2. Run the deployment checklist.',
    '3. Report what changed.',
    '-->',
    '',
  ].join('\n');
}
