export const AGENT_NAMES = ['planner', 'coder', 'reviewer', 'executor'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export type AgentStatus = 'idle' | 'active' | 'done' | 'failed' | 'blocked' | 'skipped';

export const ACTION_TYPES = ['read_file', 'list_dir', 'write_file', 'run_command', 'mcp_call'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export interface AgentAction {
  type: ActionType;
  path?: string;
  content?: string;
  command?: string;
  reason?: string;
  /** The MCP server a `mcp_call` talks to. */
  server?: string;
  /** The MCP tool a `mcp_call` runs. */
  tool?: string;
  /** The arguments of an MCP tool call. */
  arguments?: Record<string, unknown>;
}

/**
 * What the user actually wants.
 *
 * - `answer`: a question, a greeting, an explanation — nothing has to be built.
 * - `clarify`: the request is too vague to plan, one question unblocks it.
 * - `confirm`: something has to be built, but the Planner asks one question
 *   first and only plans once the user has answered it.
 * - `build`: something has to be made, changed or fixed.
 *
 * The Planner decides this in its first turn. Everything else in the pipeline
 * only happens for `build`, so a normal chat message costs one model call
 * instead of four.
 */
export type TaskIntent = 'answer' | 'clarify' | 'confirm' | 'build';

export interface PlanStep {
  /** The file this step creates or changes. */
  file?: string;
  /** What happens: create, update, delete, check… */
  action: string;
  /** What the step contains, in one line. */
  detail: string;
}

export interface PlanDocument {
  goal: string;
  steps: PlanStep[];
  /** The command that proves the work is correct, e.g. `npm test`. */
  verify?: string;
}

/**
 * One path the user can choose from.
 *
 * The agents do not decide alone when a request has several sensible
 * directions: they hand the options to the user, who picks one with the arrow
 * keys. The first option is pre-selected, so pressing enter accepts the
 * recommended path.
 */
export interface AgentOption {
  /** The short label shown in the picker. */
  label: string;
  /** One line that explains what this path means. */
  detail?: string;
}

/** A request for the user to pick one of several paths. */
export interface ChoiceRequest {
  id: string;
  /** The question, e.g. "How should the site be built?" */
  title: string;
  /** Optional extra context. */
  detail?: string;
  options: AgentOption[];
}

/**
 * The human choice gate.
 *
 * It works like the approval gate, but it returns the option the user picked
 * instead of a yes/no. `null` means the user cancelled.
 */
export interface ChoiceGate {
  request(request: ChoiceRequest): Promise<AgentOption | null>;
}

/**
 * A question the Planner asks before it plans.
 *
 * The user asked for this explicitly: when a task is going to build something,
 * the agent asks one question first and waits for the answer. The answer goes
 * back into the Planner's conversation, so the plan is built around what the
 * user really wanted.
 */
export interface QuestionRequest {
  id: string;
  /** The question, e.g. "Which stack should the app use?". */
  question: string;
  /** Optional extra context. */
  detail?: string;
}

/**
 * The question gate.
 *
 * It returns the answer of the user, or `null` when the question was
 * cancelled.
 */
export interface QuestionGate {
  request(request: QuestionRequest): Promise<string | null>;
}

export interface AgentTurn {
  thought: string;
  summary?: string;
  final?: string;
  /** Set by the Planner: what kind of request this is. */
  intent?: TaskIntent;
  /** The reply for an `answer` or `clarify` request. */
  answer?: string;
  /** The plan for a `build` request. */
  plan?: PlanDocument;
  /**
   * The paths the user can choose from.
   *
   * When this is present the terminal shows a picker: the first option is
   * pre-selected and the user moves with the arrow keys.
   */
  options?: AgentOption[];
  actions: AgentAction[];
  /**
   * Set when the reply looked like the JSON protocol but could not be read
   * cleanly (a raw newline in a string, a bad escape or a cut-off answer).
   * The orchestrator asks the model to send the reply again instead of
   * treating the broken JSON as a final answer.
   */
  malformed?: boolean;
  /** True when the reply was cut off before the JSON ended. */
  truncated?: boolean;
}

export interface ApprovalRequest {
  id: string;
  kind: 'file' | 'command' | 'mcp';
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
  | {type: 'choice'; request: ChoiceRequest}
  | {type: 'choice-resolved'; request: ChoiceRequest; option: AgentOption | null}
  | {type: 'question'; request: QuestionRequest}
  | {type: 'question-resolved'; request: QuestionRequest; answer: string | null}
  | {type: 'repair'; agent: AgentName; attempt: number; detail: string}
  | {type: 'plan'; plan: PlanDocument}
  /** The app saved the plan file; `status` says whether it is new or an update. */
  | {type: 'plan-file'; path: string; markdown: string; status: 'created' | 'updated'}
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

/** Internal result of scanning one JSON object out of a model reply. */
interface ExtractedJson {
  text: string;
  closed: boolean;
  end: number;
}

const JSON_PROTOCOL_FIELDS = /"(?:thought|actions|intent|answer|plan|summary|final|options)"\s*:/;
const VALID_JSON_ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't']);

/**
 * Extract the first JSON object from a model response.
 *
 * Models like to wrap JSON in prose or in a ```json fence, so the parser is
 * deliberately forgiving. The scanner tracks strings and escapes. When the
 * reply was cut off the object is returned with `closed: false` so complete
 * actions can still be salvaged.
 */
function extractJsonObject(text: string): ExtractedJson | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)(?:```|$)/i.exec(text);
  const source = fenced?.[1] ?? text;
  const start = source.indexOf('{');
  if (start === -1) return null;
  return scanJsonObject(source, start);
}

function scanJsonObject(source: string, start: number): ExtractedJson | null {
  if (source[start] !== '{') return null;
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
      if (depth === 0) {
        return {text: source.slice(start, index + 1), closed: true, end: index + 1};
      }
    }
  }
  return {text: source.slice(start), closed: false, end: source.length};
}

/**
 * Repair the JSON slips models make most often.
 *
 * A raw newline or tab inside a string is invalid JSON, and so is an escape
 * such as \' or \x. Both happen in long HTML/CSS strings; fixing them keeps
 * a complete Coder reply from being thrown away.
 */
export function repairJsonText(input: string): string {
  let out = '';
  let inString = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] as string;
    if (!inString) {
      if (char === '"') inString = true;
      out += char;
      continue;
    }
    if (char === '"') {
      inString = false;
      out += char;
      continue;
    }
    if (char === '\\') {
      const next = input[index + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }
      if (next === 'u') {
        const hex = input.slice(index + 2, index + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += `\\u${hex}`;
          index += 5;
        } else {
          out += '\\\\u';
          index += 1;
        }
        continue;
      }
      if (VALID_JSON_ESCAPES.has(next)) {
        out += `\\${next}`;
        index += 1;
        continue;
      }
      if (next === "'") {
        out += "'";
        index += 1;
        continue;
      }
      if (next === '\n' || next === '\r') {
        // Backslash at the end of a line: drop it and let the newline be
        // escaped as an ordinary control character on the next pass.
        continue;
      }
      // An unknown escape such as \d or \x: keep the backslash as text.
      out += '\\\\';
      continue;
    }
    if (char === '\n') {
      out += '\\n';
      continue;
    }
    if (char === '\r') {
      out += '\\r';
      continue;
    }
    if (char === '\t') {
      out += '\\t';
      continue;
    }
    const code = char.charCodeAt(0);
    if (code < 0x20) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
      continue;
    }
    out += char;
  }
  return out;
}

function tryParseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    // try again after repairing control characters and invalid escapes
  }
  try {
    return JSON.parse(repairJsonText(candidate));
  } catch {
    return null;
  }
}

function toAction(record: Record<string, unknown>): AgentAction | null {
  const type = typeof record.type === 'string' ? record.type : '';
  if (!(ACTION_TYPES as readonly string[]).includes(type)) return null;
  const normalised: AgentAction = {type: type as ActionType};
  if (typeof record.path === 'string') normalised.path = record.path;
  if (typeof record.content === 'string') normalised.content = record.content;
  if (typeof record.command === 'string') normalised.command = record.command;
  if (typeof record.reason === 'string') normalised.reason = record.reason;
  if (typeof record.server === 'string') normalised.server = record.server;
  if (typeof record.tool === 'string') normalised.tool = record.tool;
  if (record.arguments && typeof record.arguments === 'object' && !Array.isArray(record.arguments)) {
    normalised.arguments = record.arguments as Record<string, unknown>;
  }
  return normalised;
}

function turnFromRecord(record: Record<string, unknown>): AgentTurn {
  const thought = typeof record.thought === 'string' ? record.thought : '';
  const summary = typeof record.summary === 'string' ? record.summary : undefined;
  const final = typeof record.final === 'string' ? record.final : undefined;
  const intent = parseIntent(record.intent);
  const answer = typeof record.answer === 'string' ? record.answer : undefined;
  const plan = parsePlan(record.plan);
  const options = parseOptions(record.options ?? record.choices);
  const actions: AgentAction[] = [];
  if (Array.isArray(record.actions)) {
    for (const item of record.actions) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const action = toAction(item as Record<string, unknown>);
      if (action) actions.push(action);
    }
  }
  return {thought, summary, final, intent, answer, plan, options, actions};
}

function readStringField(source: string, name: string): string | undefined {
  const match = new RegExp(`"${name}"\\s*:\\s*"`).exec(source);
  if (!match) return undefined;
  const start = match.index + match[0].length;
  let out = '';
  for (let index = start; index < source.length; index += 1) {
    const char = source[index] as string;
    if (char === '"') return out;
    if (char === '\\') {
      const next = source[index + 1];
      if (next === undefined) return out;
      if (next === 'u') {
        const hex = source.slice(index + 2, index + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          index += 5;
          continue;
        }
      }
      const map: Record<string, string> = {
        n: '\n',
        r: '\r',
        t: '\t',
        b: '\b',
        f: '\f',
        '"': '"',
        '\\': '\\',
        '/': '/',
        "'": "'",
      };
      out += map[next] ?? next;
      index += 1;
      continue;
    }
    out += char;
  }
  return out;
}

function readObjectField(source: string, name: string): Record<string, unknown> | undefined {
  const match = new RegExp(`"${name}"\\s*:\\s*\\{`).exec(source);
  if (!match) return undefined;
  const start = match.index + match[0].length - 1;
  const scanned = scanJsonObject(source, start);
  if (!scanned || !scanned.closed) return undefined;
  const parsed = tryParseJson(scanned.text);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

function decodeJsonFragment(encoded: string): string {
  try {
    const value = JSON.parse(`"${repairJsonText(encoded)}"`);
    if (typeof value === 'string') return value;
  } catch {
    // fall through to the simple unescape below
  }
  return encoded.replace(/\\(["\\/bfnrt])/g, (whole, char: string) => {
    const map: Record<string, string> = {'"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t'};
    return map[char] ?? whole;
  });
}

/**
 * Recover a write_file action whose object could not be parsed as JSON.
 *
 * This is the last resort for the commonest model slip: an unescaped quote
 * inside a long HTML string. The path and the full content are still there,
 * and the content ends at the quote right before the object's closing brace.
 */
function salvageWriteAction(itemText: string): AgentAction | null {
  if (!/"type"\s*:\s*"write_file"/.test(itemText)) return null;
  const pathMatch = /"path"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(itemText);
  const contentKey = /"content"\s*:\s*"/.exec(itemText);
  if (!pathMatch || !contentKey) return null;
  const start = contentKey.index + contentKey[0].length;
  const end = itemText.lastIndexOf('"');
  if (end <= start) return null;
  const path = decodeJsonFragment(pathMatch[1] ?? '');
  if (!path) return null;
  const content = decodeJsonFragment(itemText.slice(start, end));
  return {type: 'write_file', path, content};
}

function salvageActions(source: string): {actions: AgentAction[]; truncated: boolean} {
  const key = /"actions"\s*:\s*\[/.exec(source);
  if (!key) return {actions: [], truncated: false};
  const actions: AgentAction[] = [];
  let truncated = false;
  let index = key.index + key[0].length;
  while (index < source.length) {
    while (index < source.length && /[\s,]/.test(source[index] as string)) index += 1;
    if (index >= source.length) {
      truncated = true;
      break;
    }
    if (source[index] === ']') break;
    if (source[index] !== '{') {
      const next = source.indexOf('{', index);
      if (next === -1) {
        truncated = true;
        break;
      }
      index = next;
    }
    const scanned = scanJsonObject(source, index);
    if (!scanned) break;
    if (!scanned.closed) {
      truncated = true;
      break;
    }
    const parsed = tryParseJson(scanned.text);
    const record =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    const action = record ? toAction(record) : salvageWriteAction(scanned.text);
    if (action) actions.push(action);
    index = scanned.end;
  }
  return {actions, truncated};
}

function salvageAgentTurn(extracted: ExtractedJson): AgentTurn {
  const source = extracted.text;
  const actionScan = salvageActions(source);
  const thought = readStringField(source, 'thought') ?? '';
  const summary = readStringField(source, 'summary');
  const final = readStringField(source, 'final');
  const answer = readStringField(source, 'answer');
  const intent = parseIntent(readStringField(source, 'intent'));
  const planRecord = readObjectField(source, 'plan');
  const plan = planRecord ? parsePlan(planRecord) : undefined;
  const cut = !extracted.closed || actionScan.truncated;
  return {
    thought,
    ...(summary !== undefined ? {summary} : {}),
    ...(final !== undefined ? {final} : {}),
    ...(intent ? {intent} : {}),
    ...(answer !== undefined ? {answer} : {}),
    ...(plan ? {plan} : {}),
    actions: actionScan.actions,
    malformed: true,
    ...(cut ? {truncated: true} : {}),
  };
}

/**
 * Read one agent turn.
 *
 * Models like to wrap JSON in prose or in a ```json fence, so the parser is
 * forgiving: it finds the first object, repairs the usual JSON slips (raw
 * newlines, bad escapes) and, when the reply was cut off, keeps every action
 * that is complete. A reply that looked like the protocol but could not be
 * read is marked `malformed` so the orchestrator can ask for it again.
 */
export function parseAgentTurn(raw: string): AgentTurn {
  const text = raw.trim();
  const extracted = extractJsonObject(text);
  if (!extracted) {
    return {thought: text, actions: []};
  }
  const parsed = tryParseJson(extracted.text);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return turnFromRecord(parsed as Record<string, unknown>);
  }
  if (!JSON_PROTOCOL_FIELDS.test(extracted.text)) {
    return {thought: text, actions: []};
  }
  // The reply looked like JSON but did not parse (a raw newline, a bad escape
  // or a cut-off answer). Salvage whatever is complete so a Coder turn with a
  // complete write is not thrown away; an incomplete reply is retried by the
  // orchestrator instead of silently finishing the stage with no files.
  return salvageAgentTurn(extracted);
}

export function parseOptions(value: unknown): AgentOption[] | undefined {
  let source = value;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    const record = source as Record<string, unknown>;
    source = record.options ?? record.choices;
  }
  if (!Array.isArray(source)) return undefined;

  const options: AgentOption[] = [];
  for (const item of source) {
    if (typeof item === 'string') {
      const label = item.trim();
      if (label) options.push({label});
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const label =
      typeof record.label === 'string'
        ? record.label.trim()
        : typeof record.title === 'string'
          ? record.title.trim()
          : typeof record.name === 'string'
            ? record.name.trim()
            : '';
    if (!label) continue;
    const detail =
      typeof record.detail === 'string'
        ? record.detail.trim()
        : typeof record.description === 'string'
          ? record.description.trim()
          : '';
    options.push({label, ...(detail ? {detail} : {})});
  }
  return options.length > 0 ? options : undefined;
}

function parseIntent(value: unknown): TaskIntent | undefined {
  if (typeof value !== 'string') return undefined;
  const intent = value.trim().toLowerCase();
  if (intent === 'answer' || intent === 'clarify' || intent === 'confirm' || intent === 'build') return intent;
  // Models like to write "build_task" or "question"; accept the obvious ones.
  if (intent.startsWith('build') || intent.startsWith('code') || intent.startsWith('implement')) return 'build';
  if (intent.startsWith('clarif')) return 'clarify';
  // "confirm" is the gate the user asked for: the Planner asks one question
  // before it plans. The other spellings are the same gate with a different
  // word.
  if (
    intent.startsWith('confirm') ||
    intent.startsWith('question_before') ||
    intent.startsWith('question_first') ||
    intent.startsWith('ask_before')
  ) {
    return 'confirm';
  }
  // A plain question the user asked is a chat request, not the gate.
  if (intent.startsWith('answer') || intent.startsWith('question') || intent.startsWith('chat')) return 'answer';
  if (intent.startsWith('ask')) return 'answer';
  return undefined;
}

/**
 * Read the plan of a build request.
 *
 * The shape is forgiving on purpose: models write `plan` as an object with
 * steps, as an object with only a goal, or as a plain string. All three are
 * turned into the same structure so the Coder always gets something usable.
 */
export function parsePlan(value: unknown): PlanDocument | undefined {
  if (typeof value === 'string') {
    const goal = value.trim();
    return goal ? {goal, steps: []} : undefined;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const goal = typeof record.goal === 'string' ? record.goal.trim() : '';
  const verify = typeof record.verify === 'string' && record.verify.trim() ? record.verify.trim() : undefined;
  const steps: PlanStep[] = [];
  if (Array.isArray(record.steps)) {
    for (const item of record.steps) {
      if (typeof item === 'string') {
        const detail = item.trim();
        if (detail) steps.push({action: 'do', detail});
        continue;
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const step = item as Record<string, unknown>;
      const detail =
        typeof step.detail === 'string'
          ? step.detail.trim()
          : typeof step.description === 'string'
            ? step.description.trim()
            : typeof step.action === 'string'
              ? step.action.trim()
              : '';
      if (!detail) continue;
      const file = typeof step.file === 'string' && step.file.trim() ? step.file.trim() : undefined;
      const action = typeof step.action === 'string' && step.action.trim() ? step.action.trim() : 'do';
      steps.push({file, action, detail});
    }
  }
  if (!goal && steps.length === 0) return undefined;
  return {goal: goal || (steps[0]?.detail ?? ''), steps, verify};
}

/**
 * Render a plan as the text the other agents read.
 *
 * One step is one line and every line names the file it touches, so the Coder
 * can turn the plan into concrete writes instead of re-planning it.
 */
export function formatPlan(plan: PlanDocument): string {
  const lines: string[] = [];
  if (plan.goal) lines.push(`Goal: ${plan.goal}`);
  plan.steps.forEach((step, index) => {
    const file = step.file ? `${step.file} — ` : '';
    lines.push(`${index + 1}. [${step.action}] ${file}${step.detail}`);
  });
  if (plan.verify) lines.push(`Verify with: ${plan.verify}`);
  return lines.join('\n');
}
