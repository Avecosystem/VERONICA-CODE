/**
 * The MCP server list.
 *
 * The user decides which MCP servers exist — that is the trust boundary. The
 * file lives next to the API configuration, is written with owner-only
 * permissions and never contains a secret of this tool.
 *
 * The shape is the one every MCP client uses:
 *
 *   {
 *     "version": 1,
 *     "servers": {
 *       "browser": {"command": "npx", "args": ["-y", "@playwright/mcp@latest"]}
 *     }
 *   }
 */
import fs from 'node:fs';
import path from 'node:path';
import {configDir} from '../config.js';
import {logger} from '../util/logger.js';
import type {McpServerConfig} from './client.js';

export interface McpFile {
  version: 1;
  servers: Record<string, McpServerConfig>;
}

export function mcpConfigPath(): string {
  return path.join(configDir(), 'mcp.json');
}

/** Read the configured servers. A broken file is never fatal. */
export function loadMcpServers(): Record<string, McpServerConfig> {
  try {
    const raw = fs.readFileSync(mcpConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<McpFile>;
    if (!parsed || typeof parsed !== 'object') return {};
    const servers = parsed.servers;
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return {};
    const result: Record<string, McpServerConfig> = {};
    for (const [name, value] of Object.entries(servers)) {
      const entry = value as Partial<McpServerConfig> | undefined;
      if (!entry || typeof entry !== 'object') continue;
      const command = typeof entry.command === 'string' ? entry.command.trim() : '';
      if (!command) continue;
      result[name] = {
        name,
        command,
        args: Array.isArray(entry.args)
          ? entry.args.filter((argument): argument is string => typeof argument === 'string')
          : [],
        ...(entry.env && typeof entry.env === 'object'
          ? {
              env: Object.fromEntries(
                Object.entries(entry.env).filter((pair): pair is [string, string] => typeof pair[1] === 'string'),
              ),
            }
          : {}),
        ...(typeof entry.cwd === 'string' && entry.cwd.trim() ? {cwd: entry.cwd.trim()} : {}),
      };
    }
    return result;
  } catch (error) {
    logger.warn('could not read the MCP server list', error);
    return {};
  }
}

/** Write the server list back to disk (owner-only). */
export function saveMcpServers(servers: Record<string, McpServerConfig>): void {
  const dir = configDir();
  fs.mkdirSync(dir, {recursive: true});
  const file = mcpConfigPath();
  const tmp = path.join(dir, `.mcp.${process.pid}.tmp`);
  const record: McpFile = {version: 1, servers};
  fs.writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, {mode: 0o600});
  if (process.platform !== 'win32') fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
  if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
}

/** Add or replace one server. */
export function upsertMcpServer(config: McpServerConfig): void {
  const servers = loadMcpServers();
  servers[config.name] = config;
  saveMcpServers(servers);
}

/** Remove one server. Returns whether it existed. */
export function removeMcpServer(name: string): boolean {
  const servers = loadMcpServers();
  if (!(name in servers)) return false;
  delete servers[name];
  saveMcpServers(servers);
  return true;
}
