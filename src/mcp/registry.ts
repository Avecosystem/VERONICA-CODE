/**
 * The running MCP servers.
 *
 * The registry starts a server the first time it is needed, keeps it alive for
 * the session and stops it when the session ends. Nothing here asks the user
 * anything — the approval happens in the orchestrator, right before a tool is
 * called, so the user sees what the agent wants to do.
 */
import {McpClient, type McpCallResult, type McpServerConfig, type McpTool} from './client.js';
import {loadMcpServers} from './config.js';
import {logger} from '../util/logger.js';

const running = new Map<string, McpClient>();

/** Start a server (or return the one that is already running). */
export async function ensureMcpServer(config: McpServerConfig): Promise<McpClient> {
  const existing = running.get(config.name);
  if (existing?.running) return existing;
  const client = new McpClient(config);
  await client.start();
  running.set(config.name, client);
  return client;
}

/** The client of a running server, if there is one. */
export function mcpClient(name: string): McpClient | undefined {
  return running.get(name);
}

/** The state of every configured server. */
export function mcpStatus(): Array<{name: string; running: boolean; tools: McpTool[]; error: string}> {
  const servers = loadMcpServers();
  return Object.keys(servers).map((name) => {
    const client = running.get(name);
    return {
      name,
      running: Boolean(client?.running),
      tools: client?.availableTools ?? [],
      error: client?.error ?? '',
    };
  });
}

/**
 * Run one tool on one server.
 *
 * The server is started on demand, so the user does not have to warm it up
 * before the agent wants to use it.
 */
export async function callMcpTool(
  serverName: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<McpCallResult> {
  const servers = loadMcpServers();
  const config = servers[serverName];
  if (!config) {
    throw new Error(
      `there is no MCP server called "${serverName}". Add one with /mcp add ${serverName} <command> [args…].`,
    );
  }
  const client = await ensureMcpServer(config);
  return client.callTool(toolName, args);
}

/** Stop one server. */
export async function stopMcpServer(name: string): Promise<void> {
  const client = running.get(name);
  if (!client) return;
  running.delete(name);
  await client.stop();
}

/** Stop every server — called when the session ends. */
export async function stopAllMcpServers(): Promise<void> {
  const clients = [...running.values()];
  running.clear();
  for (const client of clients) {
    try {
      await client.stop();
    } catch (error) {
      logger.debug('could not stop an MCP server', error);
    }
  }
}
