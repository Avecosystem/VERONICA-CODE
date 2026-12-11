export const AGENT_NAMES = ['planner', 'coder', 'reviewer', 'executor'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export type AgentStatus = 'idle' | 'active' | 'done' | 'failed' | 'blocked' | 'skipped';

export const ACTION_TYPES = ['read_file', 'list_dir', 'write_file', 'run_command'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export interface AgentAction {
  type: ActionType;
  path?: string;
  content?: string;
  command?: string;
  reason?: string;
}

export interface AgentTurn {
  thought: string;
  summary?: string;
  final?: string;
  actions: AgentAction[];
}

export interface ApprovalRequest {
  id: string;
  kind: 'file' | 'command';
  title: string;
  detail: string;
  path?: string;
  command?: string;
  preview?: string[];
}

export interface ApprovalGate {
  request(request: ApprovalRequest): Promise<boolean>;
}

export type OrchestratorEvent =
  | {type: 'phase'; agent: AgentName; status: 'started' | 'completed' | 'failed' | 'skipped'; detail?: string}
  | {type: 'message'; agent: AgentName | 'system'; text: string}
  | {type: 'approval'; request: ApprovalRequest}
  | {type: 'approval-resolved'; request: ApprovalRequest; approved: boolean}
  | {type: 'log'; text: string}
  | {type: 'done'; summary: string}
  | {type: 'error'; message: string};

export interface FileChange {
  path: string;
  bytes: number;
  status: 'created' | 'updated';
}

export interface CommandRun {
  command: string;
  code: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
}

/**
 * Extract the first balanced JSON object from a model response.
 *
 * Models like to wrap JSON in prose or in a ```json fence, so the parser is
 * deliberately forgiving. If no JSON object can be found the raw text is
 * returned as the thought and the turn is treated as "no actions".
 */
export function parseAgentTurn(raw: string): AgentTurn {
  const text = raw.trim();
  const candidate = extractJsonObject(text);
  if (!candidate) {
    return {thought: text, actions: []};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {thought: text, actions: []};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {thought: text, actions: []};
  }
  const record = parsed as Record<string, unknown>;
  const thought = typeof record.thought === 'string' ? record.thought : '';
  const summary = typeof record.summary === 'string' ? record.summary : undefined;
  const final = typeof record.final === 'string' ? record.final : undefined;
  const actions: AgentAction[] = [];
  if (Array.isArray(record.actions)) {
    for (const item of record.actions) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const action = item as Record<string, unknown>;
      const type = typeof action.type === 'string' ? action.type : '';
      if (!(ACTION_TYPES as readonly string[]).includes(type)) continue;
      const normalised: AgentAction = {type: type as ActionType};
      if (typeof action.path === 'string') normalised.path = action.path;
      if (typeof action.content === 'string') normalised.content = action.content;
      if (typeof action.command === 'string') normalised.command = action.command;
      if (typeof action.reason === 'string') normalised.reason = action.reason;
      actions.push(normalised);
    }
  }
  return {thought, summary, final, actions};
}

function extractJsonObject(text: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return null;
}
