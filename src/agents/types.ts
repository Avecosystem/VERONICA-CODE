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
  const intent = parseIntent(record.intent);
  const answer = typeof record.answer === 'string' ? record.answer : undefined;
  const plan = parsePlan(record.plan);
  const options = parseOptions(record.options ?? record.choices);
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
      if (typeof action.server === 'string') normalised.server = action.server;
      if (typeof action.tool === 'string') normalised.tool = action.tool;
      if (action.arguments && typeof action.arguments === 'object' && !Array.isArray(action.arguments)) {
        normalised.arguments = action.arguments as Record<string, unknown>;
      }
      actions.push(normalised);
    }
  }
  return {thought, summary, final, intent, answer, plan, options, actions};
}

/**
 * Read the options the agent offers.
 *
 * The shape is forgiving on purpose: models write a list of strings, a list of
 * objects or an object with an "options" key. All of them become the same
 * list of labels with an optional explanation.
 */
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
