/**
 * Command execution.
 *
 * Commands are spawned directly (no shell), with a filtered environment and a
 * hard timeout. On Windows the npm/yarn/pnpm wrappers are `.cmd` files, which
 * need `cmd.exe` to run — the arguments are re-quoted defensively and all
 * shell metacharacters have already been rejected by the policy.
 */
import {spawn} from 'node:child_process';
import {buildChildEnv} from '../safety/env.js';
import {logger} from '../util/logger.js';

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onOutput?: (chunk: string) => void;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
}

const WINDOWS_WRAPPERS = new Set(['npm', 'npm.cmd', 'npx', 'npx.cmd', 'yarn', 'yarn.cmd', 'pnpm', 'pnpm.cmd', 'bun', 'bun.exe']);

function quoteWindowsArgument(value: string): string {
  if (value === '') return '""';
  if (!/[\s"^&|<>()%]/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

/**
 * The program and arguments that are really spawned.
 *
 * On Windows the npm/yarn/pnpm wrappers are `.cmd` files, which need
 * `cmd.exe` to run, so the command line is re-quoted for the shell. Every
 * other program is spawned directly.
 */
export function resolveInvocation(program: string, args: string[]): {file: string; args: string[]} {
  if (process.platform !== 'win32') return {file: program, args};
  const base = program.replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
  if (!WINDOWS_WRAPPERS.has(base) && !WINDOWS_WRAPPERS.has(program.toLowerCase())) {
    return {file: program, args};
  }
  const exe = base === 'npm' ? 'npm.cmd' : base === 'npx' ? 'npx.cmd' : base === 'yarn' ? 'yarn.cmd' : base === 'pnpm' ? 'pnpm.cmd' : program;
  const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
  const line = [exe, ...args].map(quoteWindowsArgument).join(' ');
  return {file: comspec, args: ['/d', '/s', '/c', line]};
}

/** Run an already validated command. */
export function runCommand(program: string, args: string[], options: RunOptions): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const started = Date.now();
  const invocation = resolveInvocation(program, args);

  return new Promise<RunResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const child = spawn(invocation.file, invocation.args, {
      cwd: options.cwd,
      env: buildChildEnv(options.env),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve({
        code: child.exitCode,
        stdout: stdout.trimEnd(),
        stderr: stderr.trimEnd(),
        timedOut,
        aborted,
        durationMs: Date.now() - started,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    const onAbort = () => {
      aborted = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref?.();
    };
    options.signal?.addEventListener('abort', onAbort, {once: true});

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      options.onOutput?.(text);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr += text;
      options.onOutput?.(text);
    });
    child.on('error', (error) => {
      stderr += `${error.message}\n`;
      finish();
    });
    child.on('close', () => {
      logger.debug('command finished', {program, durationMs: Date.now() - started, code: child.exitCode});
      finish();
    });
  });
}
