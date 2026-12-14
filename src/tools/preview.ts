/**
 * The local preview.
 *
 * "Run the project" is the one thing an assistant cannot answer with text:
 * a website has to answer on a real address. This module starts the project
 * of the current workspace locally and reports the address.
 *
 * Two kinds of preview are supported:
 *
 * - a **static site** is served by a small built-in HTTP server (no install,
 *   no dependency, works everywhere Node runs);
 * - a **project with a start script** (`npm run dev`, `cargo run`, `go run`,
 *   a Django server) is started as a child process and its output is streamed
 *   into the transcript.
 *
 * Everything the preview does is deliberate: the command comes from the
 * project itself, not from a model, and it only runs after the user approved
 * it in the normal approval dialog.
 */
import {spawn, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type {Socket} from 'node:net';
import path from 'node:path';
import {buildChildEnv} from '../safety/env.js';
import {isSensitivePath} from '../safety/paths.js';
import {logger} from '../util/logger.js';
import {resolveInvocation} from './exec.js';

export type PreviewKind = 'static' | 'command';

export type ProjectKind = 'node' | 'static' | 'python' | 'django' | 'rust' | 'go' | 'php';

/** What the `/run` skill found in the workspace. */
export interface RunTarget {
  kind: PreviewKind;
  /** The command line that will run — shown in the approval dialog. */
  command: string;
  /** The program and its arguments. */
  program: string;
  args: string[];
  /** The kind of project that was detected. */
  project: ProjectKind;
  /** One line that explains the choice to the user. */
  detail: string;
}

/** The preview that is running right now. */
export interface PreviewState {
  kind: PreviewKind;
  /** The address of the preview, when it is known. */
  url: string;
  /** The command that was started (for the static server: the built-in one). */
  command: string;
  /** What kind of project this is. */
  project: ProjectKind;
  /** When it was started. */
  startedAt: number;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
};

/** The port the built-in server tries first. */
export const DEFAULT_PREVIEW_PORT = 4173;

function exists(workspace: string, relative: string): boolean {
  try {
    return fs.existsSync(path.join(workspace, relative));
  } catch {
    return false;
  }
}

function isDirectory(workspace: string, relative: string): boolean {
  try {
    return fs.statSync(path.join(workspace, relative)).isDirectory();
  } catch {
    return false;
  }
}

function readPackageScripts(workspace: string): Record<string, string> {
  try {
    const raw = fs.readFileSync(path.join(workspace, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as {scripts?: Record<string, string>};
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

/**
 * Find out what can be started in this workspace.
 *
 * The order matters: a project with a start script is started with that
 * script, and only a plain website falls back to the built-in static server.
 */
export function detectRunTarget(workspace: string): RunTarget | null {
  const scripts = readPackageScripts(workspace);
  for (const name of ['dev', 'start', 'serve', 'preview', 'watch']) {
    const script = scripts[name];
    if (!script) continue;
    return {
      kind: 'command',
      command: `npm run ${name}`,
      program: 'npm',
      args: ['run', name],
      project: 'node',
      detail: `package.json has a "${name}" script: ${script}`,
    };
  }

  if (exists(workspace, 'Cargo.toml')) {
    return {
      kind: 'command',
      command: 'cargo run',
      program: 'cargo',
      args: ['run'],
      project: 'rust',
      detail: 'Cargo.toml found — the Rust binary is started and its output is streamed.',
    };
  }

  if (exists(workspace, 'go.mod')) {
    return {
      kind: 'command',
      command: 'go run .',
      program: 'go',
      args: ['run', '.'],
      project: 'go',
      detail: 'go.mod found — the Go program is started and its output is streamed.',
    };
  }

  if (exists(workspace, 'manage.py')) {
    const python = process.platform === 'win32' ? 'python' : 'python3';
    return {
      kind: 'command',
      command: `${python} manage.py runserver ${DEFAULT_PREVIEW_PORT}`,
      program: python,
      args: ['manage.py', 'runserver', String(DEFAULT_PREVIEW_PORT)],
      project: 'django',
      detail: 'manage.py found — the Django development server is started.',
    };
  }

  if (exists(workspace, 'index.html')) {
    return {
      kind: 'static',
      command: `built-in static server on port ${DEFAULT_PREVIEW_PORT}`,
      program: '',
      args: [],
      project: 'static',
      detail: 'index.html found — the site is served by the built-in preview server.',
    };
  }

  if (exists(workspace, 'index.php')) {
    return {
      kind: 'command',
      command: `php -S 127.0.0.1:${DEFAULT_PREVIEW_PORT}`,
      program: 'php',
      args: ['-S', `127.0.0.1:${DEFAULT_PREVIEW_PORT}`],
      project: 'php',
      detail: 'index.php found — the PHP development server is started.',
    };
  }

  if (exists(workspace, 'requirements.txt') || exists(workspace, 'pyproject.toml')) {
    const python = process.platform === 'win32' ? 'python' : 'python3';
    return {
      kind: 'command',
      command: `${python} -m http.server ${DEFAULT_PREVIEW_PORT}`,
      program: python,
      args: ['-m', 'http.server', String(DEFAULT_PREVIEW_PORT)],
      project: 'python',
      detail: 'A Python project was found — a local file server is started for it.',
    };
  }

  return null;
}

/** The preview that is running right now, if there is one. */
let active:
  | {
      state: PreviewState;
      close: () => void;
    }
  | null = null;

export function previewState(): PreviewState | null {
  return active?.state ?? null;
}

/** Stop the running preview, if there is one. */
export function stopPreview(): {ok: boolean; reason?: string} {
  if (!active) return {ok: false, reason: 'Nothing is running.'};
  const label = active.state.command;
  try {
    active.close();
  } catch (error) {
    logger.warn('the preview could not be stopped cleanly', error);
  }
  active = null;
  return {ok: true, reason: `stopped ${label}`};
}

/**
 * Resolve a request path to a file inside the workspace.
 *
 * The path may not leave the workspace and may not point at a credential
 * file — the preview server serves the project, not the secrets of the
 * machine.
 */
function resolveRequestPath(root: string, requestUrl: string): string | null {
  let pathname = requestUrl.split('?')[0] ?? '/';
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0')) return null;
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const absolute = path.resolve(root, relative);
  const inside = path.relative(root, absolute);
  if (inside.startsWith('..') || path.isAbsolute(inside)) return null;
  if (isSensitivePath(inside)) return null;
  return absolute;
}

/** Start the built-in static server on the first free port. */
async function startStaticServer(
  root: string,
  preferredPort: number,
): Promise<{url: string; close: () => void}> {
  const sockets = new Set<Socket>();
  const server = http.createServer((request, response) => {
    /**
     * Every answer closes its connection.
     *
     * The preview is a local file server: a fresh connection per request costs
     * nothing on the loopback interface, and it keeps a client from holding a
     * half-closed socket in its pool — which would make the next preview that
     * takes the same port fail with a connection reset.
     */
    const send = (status: number, body: string | Buffer, type: string) => {
      response.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        connection: 'close',
      });
      response.end(body);
    };

    const target = resolveRequestPath(root, request.url ?? '/');
    if (!target) {
      send(403, 'Forbidden', 'text/plain; charset=utf-8');
      return;
    }
    let file = target;
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    } catch {
      send(404, 'Not found', 'text/plain; charset=utf-8');
      return;
    }
    if (!fs.existsSync(file)) {
      send(404, 'Not found', 'text/plain; charset=utf-8');
      return;
    }
    try {
      const body = fs.readFileSync(file);
      const type = MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      send(200, body, type);
    } catch {
      send(500, 'Could not read the file', 'text/plain; charset=utf-8');
    }
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  let port = preferredPort;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const listening = await new Promise<boolean>((resolve) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.removeListener('listening', onListening);
        if (error.code === 'EADDRINUSE') {
          resolve(false);
          return;
        }
        resolve(false);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve(true);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
    if (listening) {
      return {
        url: `http://127.0.0.1:${port}/`,
        close: () => {
          server.close();
          // A client that keeps the connection in its pool must see a clean
          // end of stream — a hard reset would make its next request fail with
          // ECONNRESET. So the sockets are ended first and only destroyed a
          // moment later, which also lets the process exit.
          for (const socket of sockets) socket.end();
          const timer = setTimeout(() => {
            for (const socket of sockets) socket.destroy();
          }, 250);
          timer.unref?.();
        },
      };
    }
    port += 1;
  }
  throw new Error(`No free port between ${preferredPort} and ${port - 1}.`);
}

const URL_PATTERN = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?[^\s'"`)]*/i;

/**
 * Start the preview.
 *
 * `onOutput` receives the output of a started project; the built-in server
 * stays quiet.
 */
export async function startPreview(
  workspace: string,
  target: RunTarget,
  onOutput?: (chunk: string) => void,
): Promise<{ok: boolean; url?: string; reason?: string}> {
  if (active) {
    return {ok: false, reason: 'A preview is already running — stop it with /stop first.'};
  }

  if (target.kind === 'static') {
    try {
      const server = await startStaticServer(workspace, DEFAULT_PREVIEW_PORT);
      active = {
        state: {
          kind: 'static',
          url: server.url,
          command: target.command,
          project: target.project,
          startedAt: Date.now(),
        },
        close: server.close,
      };
      return {ok: true, url: server.url};
    } catch (error) {
      return {ok: false, reason: error instanceof Error ? error.message : String(error)};
    }
  }

  const invocation = resolveInvocation(target.program, target.args);
  let child: ChildProcess;
  try {
    child = spawn(invocation.file, invocation.args, {
      cwd: workspace,
      env: buildChildEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return {ok: false, reason: error instanceof Error ? error.message : String(error)};
  }

  let url = '';
  const remember = (chunk: string) => {
    if (!url) {
      const found = URL_PATTERN.exec(chunk);
      if (found) url = found[0];
    }
    onOutput?.(chunk);
  };

  child.stdout?.on('data', (chunk: Buffer) => remember(chunk.toString('utf8')));
  child.stderr?.on('data', (chunk: Buffer) => remember(chunk.toString('utf8')));

  let exited = false;
  child.on('error', (error) => {
    exited = true;
    onOutput?.(`${error.message}\n`);
  });
  child.on('close', (code) => {
    exited = true;
    onOutput?.(`\n[the project stopped with exit code ${code ?? 'unknown'}]\n`);
    if (active && active.state.command === target.command) {
      active = null;
    }
  });

  active = {
    state: {
      kind: 'command',
      url,
      command: target.command,
      project: target.project,
      startedAt: Date.now(),
    },
    close: () => {
      if (exited) return;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref?.();
    },
  };

  // The URL is often only known after the first lines of output.
  setTimeout(() => {
    if (active && active.state.command === target.command && url) {
      active.state.url = url;
    }
  }, 500);

  return {ok: true, ...(url ? {url} : {})};
}
