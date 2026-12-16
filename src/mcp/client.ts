/**
 * A small MCP (Model Context Protocol) client.
 *
 * The user asked for a browser MCP: the agent has to be able to open a page,
 * look at it and click things. MCP servers speak JSON-RPC 2.0 over stdio, with
 * one JSON message per line — that is the transport this client implements.
 *
 * Everything here is deliberately small and explicit:
 * - the server is started as a child process without a shell,
 * - the environment is filtered (no API keys of this tool leak into it),
 * - every request has a timeout, so a broken server cannot hang the terminal,
 * - the process is killed when the session ends.
 */
import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {buildChildEnv} from '../safety/env.js';
import {logger} from '../util/logger.js';
import {resolveInvocation} from '../tools/exec.js';

/** The protocol revision this client speaks. */
export const MCP_PROTOCOL_VERSION = '2024-11-05';

export interface McpTool {
  name: string;
  description?: string;
  /** The JSON schema of the arguments. */
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  /** The name the user gave the server. */
  name: string;
  /** The program that is started. */
  command: string;
  /** The arguments of the program. */
  args: string[];
  /** Extra environment variables for the server. */
  env?: Record<string, string>;
  /** The working directory of the server. */
  cwd?: string;
}

export interface McpCallResult {
  /** The text the tool returned. */
  text: string;
  /** Whether the tool reported an error itself. */
  isError: boolean;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const DEFAULT_START_TIMEOUT_MS = 30_000;
const DEFAULT_CALL_TIMEOUT_MS = 120_000;

/**
 * One MCP server.
 *
 * The class owns the child process, the request table and the buffer of the
 * half-read lines. It is written as a class because the state belongs
 * together: a server that is running and the requests that are waiting for it.
 */
export class McpClient {
  readonly config: McpServerConfig;
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private tools: McpTool[] = [];
  private failure = '';

  constructor(config: McpServerConfig) {
    this.config = config;
  }

  /** Whether the server process is alive. */
  get running(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  /** The tools the server announced. */
  get availableTools(): McpTool[] {
    return [...this.tools];
  }

  /** The reason the server is not usable, if there is one. */
  get error(): string {
    return this.failure;
  }

  /**
   * Start the server and shake hands with it.
   *
   * The handshake is the `initialize` request plus the `initialized`
   * notification. A server that does not answer within the timeout is killed
   * again, so a wrong command cannot leave a process behind.
   */
  async start(): Promise<void> {
    if (this.running) return;
    this.failure = '';

    const invocation = resolveInvocation(this.config.command, this.config.args);
    const child = spawn(invocation.file, invocation.args, {
      cwd: this.config.cwd ?? process.cwd(),
      env: buildChildEnv(this.config.env ?? {}),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.consume(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      logger.debug('mcp server stderr', {server: this.config.name, text: chunk.slice(0, 400)});
    });
    child.on('error', (error) => {
      this.failure = error.message;
      this.failAll(new Error(`the MCP server "${this.config.name}" could not be started: ${error.message}`));
    });
    child.on('close', () => {
      this.child = null;
      this.failAll(new Error(`the MCP server "${this.config.name}" stopped.`));
    });

    try {
      await this.request(
        'initialize',
        {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {tools: {}},
          clientInfo: {name: 'veronica-code', version: '0.1.0'},
        },
        DEFAULT_START_TIMEOUT_MS,
      );
      this.notify('notifications/initialized', {});
      const listed = await this.request('tools/list', {}, DEFAULT_START_TIMEOUT_MS);
      this.tools = parseTools(listed);
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  /** Ask the server which tools it has. */
  async listTools(): Promise<McpTool[]> {
    if (!this.running) await this.start();
    const listed = await this.request('tools/list', {}, DEFAULT_START_TIMEOUT_MS);
    this.tools = parseTools(listed);
    return this.availableTools;
  }

  /**
   * Run one tool.
   *
   * The result is flattened into text: MCP tools return content blocks, and
   * the agent only ever needs to read them.
   */
  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    if (!this.running) await this.start();
    const result = await this.request(
      'tools/call',
      {name, arguments: args},
      DEFAULT_CALL_TIMEOUT_MS,
    );
    return {text: flattenContent(result), isError: Boolean((result as {isError?: boolean} | null)?.isError)};
  }

  /** Stop the server and release everything. */
  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.failAll(new Error('the MCP server was stopped.'));
    if (!child || child.exitCode !== null) return;
    try {
      child.stdin.end();
    } catch {
      // The pipe may already be closed — nothing to do.
    }
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 2000);
      timer.unref?.();
      child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** Send a JSON-RPC request and wait for its answer. */
  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const child = this.child;
    if (!child) return Promise.reject(new Error(`the MCP server "${this.config.name}" is not running.`));
    const id = this.nextId;
    this.nextId += 1;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`the MCP server "${this.config.name}" did not answer "${method}" in time.`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {resolve, reject, timer});
      try {
        child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, method, params})}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Send a notification (a request without an id). */
  private notify(method: string, params: unknown): void {
    const child = this.child;
    if (!child) return;
    try {
      child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', method, params})}\n`);
    } catch {
      // A closed pipe means the server is gone; the close handler deals with it.
    }
  }

  /**
   * Read whatever the server wrote.
   *
   * MCP uses newline-delimited JSON, so the buffer only has to be cut at the
   * line breaks. A message that is not valid JSON is ignored — the server may
   * print a banner before the protocol starts.
   */
  private consume(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) this.handleMessage(line);
      newline = this.buffer.indexOf('\n');
    }
  }

  private handleMessage(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;
    const record = message as Record<string, unknown>;

    // The server may ask the client something (sampling, roots). Veronica Code
    // does not implement those, so it answers with an error instead of leaving
    // the server waiting forever.
    if (typeof record.method === 'string' && record.id !== undefined) {
      this.notifyError(record.id, -32601, `the method "${record.method}" is not supported.`);
      return;
    }

    const id = typeof record.id === 'number' ? record.id : undefined;
    if (id === undefined) return;
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);

    if (record.error) {
      const error = record.error as {message?: string; code?: number};
      pending.reject(new Error(error.message ?? `the MCP server returned the error ${error.code ?? 'unknown'}.`));
      return;
    }
    pending.resolve(record.result ?? {});
  }

  private notifyError(id: unknown, code: number, message: string): void {
    const child = this.child;
    if (!child) return;
    try {
      child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, error: {code, message}})}\n`);
    } catch {
      // The server is gone — nothing to answer.
    }
  }

  /** Reject every request that is still waiting. */
  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}

/** Read the tool list out of a `tools/list` answer. */
export function parseTools(result: unknown): McpTool[] {
  const record = (result ?? {}) as {tools?: unknown};
  if (!Array.isArray(record.tools)) return [];
  const tools: McpTool[] = [];
  for (const item of record.tools) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name) continue;
    tools.push({
      name,
      ...(typeof entry.description === 'string' ? {description: entry.description} : {}),
      ...(entry.inputSchema && typeof entry.inputSchema === 'object'
        ? {inputSchema: entry.inputSchema as Record<string, unknown>}
        : {}),
    });
  }
  return tools;
}

/** Turn the content blocks of a tool result into plain text. */
export function flattenContent(result: unknown): string {
  if (result === null || result === undefined) return '';
  if (typeof result === 'string') return result;
  const record = result as {content?: unknown; text?: unknown};
  if (typeof record.text === 'string') return record.text;
  if (!Array.isArray(record.content)) return JSON.stringify(result);
  const parts: string[] = [];
  for (const item of record.content) {
    if (!item || typeof item !== 'object') {
      parts.push(String(item));
      continue;
    }
    const block = item as {type?: string; text?: string};
    if (typeof block.text === 'string') parts.push(block.text);
    else parts.push(JSON.stringify(item));
  }
  return parts.join('\n').trim();
}
