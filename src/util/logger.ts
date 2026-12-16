/**
 * Cross-platform local logging.
 *
 * The log file is created with owner-only permissions (0600) on POSIX systems
 * and credentials are redacted before anything is written, so the log can never
 * become an accidental secret store.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = {debug: 10, info: 20, warn: 30, error: 40};

let currentLevel: LogLevel = (process.env.VERONICA_LOG_LEVEL as LogLevel) || 'info';
let logFile: string | null = null;
let initialised = false;

export function logDir(): string {
  if (process.platform === 'win32') {
    const base = process.env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'veronica-code');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'veronica-code');
  }
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return path.join(xdg || path.join(os.homedir(), '.config'), 'veronica-code');
}

export function logPath(): string {
  return path.join(logDir(), 'veronica.log');
}

const SECRET_PATTERN =
  /\b(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{12,})/g;

/** Remove anything that looks like a credential from a string before it is logged. */
export function redact(value: string): string {
  return value.replace(SECRET_PATTERN, '[REDACTED]');
}

function init(): void {
  if (initialised) return;
  initialised = true;
  try {
    fs.mkdirSync(logDir(), {recursive: true});
    const file = logPath();
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, '', {mode: 0o600});
    }
    // `mode` only applies at creation time, so enforce it explicitly as well.
    if (process.platform !== 'win32') {
      fs.chmodSync(file, 0o600);
    }
    logFile = file;
  } catch {
    logFile = null; // Logging must never be the reason the CLI dies.
  }
}

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

export function log(level: LogLevel, message: string, extra?: unknown): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[currentLevel]) return;
  init();
  if (!logFile) return;
  const stamp = new Date().toISOString();
  let line = `${stamp} ${level.toUpperCase().padEnd(5)} ${redact(message)}`;
  if (extra !== undefined) {
    try {
      line += ` ${redact(safeStringify(extra))}`;
    } catch {
      line += ' [unserialisable]';
    }
  }
  try {
    fs.appendFileSync(logFile, `${line}\n`, {mode: 0o600});
  } catch {
    /* ignore */
  }
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, (_key, val) => {
    if (typeof val === 'string' && /key|token|secret|password|authorization/i.test(_key)) {
      return '[REDACTED]';
    }
    return val;
  });
}

export const logger = {
  debug: (message: string, extra?: unknown) => log('debug', message, extra),
  info: (message: string, extra?: unknown) => log('info', message, extra),
  warn: (message: string, extra?: unknown) => log('warn', message, extra),
  error: (message: string, extra?: unknown) => log('error', message, extra),
};
