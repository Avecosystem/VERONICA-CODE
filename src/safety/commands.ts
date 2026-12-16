/**
 * Command safety policy.
 *
 * Only verification commands are allowed (tests, type checks, linters, build
 * checks). Commands are tokenised and executed without a shell, and any shell
 * metacharacter is rejected outright, so a model cannot smuggle in
 * `rm`, `curl`, `sudo` or a chained command.
 */
import path from 'node:path';

export interface ParsedCommand {
  program: string;
  args: string[];
}

export interface CommandPolicyResult {
  allowed: boolean;
  reason?: string;
  command?: ParsedCommand;
}

/**
 * Shell metacharacters are rejected outright. Commands are executed without a
 * shell, but rejecting them keeps a proposal from looking like a shell
 * pipeline and leaves no room for ambiguity.
 */
const FORBIDDEN_CHARACTERS = [';', '&', '|', '>', '<', '`', '$', '(', ')', '{', '}', '\n', '\r'];
const FORBIDDEN_PROGRAMS = new Set([
  'rm',
  'rmdir',
  'del',
  'sudo',
  'su',
  'doas',
  'chmod',
  'chown',
  'chgrp',
  'kill',
  'killall',
  'pkill',
  'shutdown',
  'reboot',
  'halt',
  'poweroff',
  'curl',
  'wget',
  'nc',
  'netcat',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'dd',
  'mkfs',
  'fdisk',
  'diskutil',
  'launchctl',
  'systemctl',
  'service',
  'brew',
  'apt',
  'apt-get',
  'yum',
  'dnf',
  'apk',
  'pacman',
  'docker',
  'podman',
  'kubectl',
  'helm',
  'terraform',
  'aws',
  'gcloud',
  'az',
  'npm-publish',
  'pip',
  'pip3',
  'gem',
  'cargo-install',
  'rustup',
  'npx',
]);

/** Programs that may never run, even if another rule would allow them. */
const ALWAYS_DENIED_PROGRAMS = new Set(['rm', 'sudo', 'curl', 'wget', 'ssh', 'scp', 'dd', 'mkfs', 'shutdown', 'reboot']);

interface Rule {
  program: string;
  /** Allowed argument patterns. An empty list means "no arguments allowed". */
  args?: Array<RegExp | string>;
  /** Only these sub-commands are allowed when the first argument is a verb. */
  verbs?: string[];
}

const RULES: Rule[] = [
  {program: 'npm', verbs: ['test', 'run', 'run-script'], args: ['any']},
  {program: 'pnpm', verbs: ['test', 'lint', 'typecheck', 'build', 'run'], args: ['any']},
  {program: 'yarn', verbs: ['test', 'lint', 'typecheck', 'build', 'run'], args: ['any']},
  {program: 'bun', verbs: ['test'], args: ['any']},
  {program: 'cargo', verbs: ['test', 'check', 'build', 'clippy', 'fmt'], args: ['any']},
  {program: 'go', verbs: ['test', 'vet'], args: ['any']},
  {program: 'pytest', args: ['any']},
  {program: 'tox', args: ['any']},
  {program: 'ruff', verbs: ['check'], args: ['any']},
  {program: 'mypy', args: ['any']},
  {program: 'black', verbs: ['--check'], args: ['any']},
  {program: 'flake8', args: ['any']},
  {program: 'eslint', args: ['any']},
  {program: 'tsc', args: ['any']},
  {program: 'vitest', verbs: ['run'], args: ['any']},
  {program: 'jest', args: ['any']},
  {program: 'make', verbs: ['test', 'check', 'lint'], args: ['any']},
  {program: 'dotnet', verbs: ['test'], args: ['any']},
  {program: 'mvn', verbs: ['test'], args: ['any']},
  {program: 'gradle', verbs: ['test'], args: ['any']},
  {program: 'git', verbs: ['status', 'diff', 'log', 'show', 'ls-files', 'branch', 'rev-parse'], args: ['any']},
  {program: 'java', args: ['-version']},
  {program: 'ruby', args: ['-v']},
];

/** npm/pnpm/yarn scripts that are allowed to run. */
const ALLOWED_SCRIPT_PATTERN = /^(test|tests|lint|typecheck|type-check|check|build|ci)(:[\w.-]+)?$/;

/** Split a command line into argv, honouring simple quoting. */
export function parseCommand(command: string): ParsedCommand | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasContent = false;

  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index] as string;
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasContent = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (current || hasContent) {
        tokens.push(current);
        current = '';
        hasContent = false;
      }
      continue;
    }
    current += char;
    hasContent = true;
  }
  if (quote) return null;
  if (current || hasContent) tokens.push(current);
  if (tokens.length === 0) return null;

  const program = tokens[0] as string;
  return {program, args: tokens.slice(1)};
}

function programName(program: string): string {
  const base = path.basename(program).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();
  return base;
}

/**
 * Check a command against the policy.
 *
 * @param command The command line proposed by the model.
 * @param root Workspace root; used to reject arguments that escape it.
 */
export function checkCommand(command: string, root: string): CommandPolicyResult {
  const raw = command.trim();
  if (!raw) return {allowed: false, reason: 'The command is empty.'};

  for (const character of FORBIDDEN_CHARACTERS) {
    if (raw.includes(character)) {
      return {
        allowed: false,
        reason: `The command contains the forbidden character "${character}". Commands run without a shell, so chaining, redirection and substitution are not allowed.`,
      };
    }
  }

  const parsed = parseCommand(raw);
  if (!parsed) return {allowed: false, reason: 'The command could not be parsed.'};

  const program = programName(parsed.program);
  if (ALWAYS_DENIED_PROGRAMS.has(program)) {
    return {allowed: false, reason: `The program "${program}" is never allowed to run.`};
  }
  if (FORBIDDEN_PROGRAMS.has(program)) {
    return {allowed: false, reason: `The program "${program}" is not allowed to run.`};
  }

  for (const argument of parsed.args) {
    const segments = argument.split(/[\\/]/);
    if (segments.includes('..')) {
      return {allowed: false, reason: 'The command refers to a path outside the workspace and was refused.'};
    }
  }

  const rule = RULES.find((candidate) => candidate.program === program);
  if (!rule) {
    return {
      allowed: false,
      reason: `The program "${program}" is not on the allow-list. Only verification commands (tests, type checks, linters, build checks) may run.`,
    };
  }

  const verb = parsed.args[0];
  if (rule.verbs) {
    if (!verb || !rule.verbs.includes(verb)) {
      return {
        allowed: false,
        reason: `"${program} ${verb ?? ''}".trim() is not allowed. Allowed: ${rule.verbs.join(', ')}.`,
      };
    }
  }

  if (program === 'npm' || program === 'pnpm' || program === 'yarn' || program === 'bun') {
    if (verb === 'run' || verb === 'run-script') {
      const script = parsed.args[1];
      if (!script || !ALLOWED_SCRIPT_PATTERN.test(script)) {
        return {
          allowed: false,
          reason: `The npm script "${script ?? ''}" is not on the allow-list. Allowed scripts: test, lint, typecheck, check, build and their ":suffix" variants.`,
        };
      }
    }
    if (verb === 'test') {
      const extra = parsed.args.slice(1).filter((argument) => !argument.startsWith('-'));
      if (extra.length > 0) {
        return {allowed: false, reason: 'Extra arguments to the test command are not allowed.'};
      }
    }
  }

  if (program === 'cargo' && verb === 'fmt') {
    if (!parsed.args.includes('--check')) {
      return {allowed: false, reason: 'Only `cargo fmt --check` may run; `cargo fmt` would rewrite files.'};
    }
  }

  if (program === 'tsc') {
    if (!parsed.args.includes('--noEmit')) {
      return {allowed: false, reason: 'Only `tsc --noEmit` may run; writing compiler output is not allowed.'};
    }
  }

  if (program === 'black' && !parsed.args.includes('--check')) {
    return {allowed: false, reason: 'Only `black --check` may run; rewriting files is not allowed.'};
  }

  if (program === 'git') {
    const dangerous = parsed.args.some((argument) => ['push', 'commit', 'reset', 'clean', 'checkout', 'restore'].includes(argument));
    if (dangerous) {
      return {allowed: false, reason: 'Only read-only git commands (status, diff, log, show, ls-files) may run.'};
    }
  }

  return {allowed: true, command: parsed};
}
