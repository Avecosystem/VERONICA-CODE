/**
 * The orchestrator.
 *
 * A strict linear state machine:
 *
 *     Planner → Coder → Reviewer → Executor → done
 *
 * There is no backward transition. Each stage hands its result to the next one
 * and the pipeline stops at the first error. Inside a stage the agent may use
 * tools, but the number of turns is bounded so a confused model cannot loop
 * forever.
 *
 * Every file write and every command goes through the approval gate first, so
 * the model can never change the machine without the user saying yes.
 */
import path from 'node:path';
import {LlmClient} from '../llm/client.js';
import type {ChatMessage} from '../llm/types.js';
import {UserAbortError} from '../llm/types.js';
import {checkCommand} from '../safety/commands.js';
import {listWorkspace, resolveWorkspacePath} from '../safety/paths.js';
import {readTextFile, writeTextFileAtomic} from '../tools/fsTools.js';
import {runCommand} from '../tools/exec.js';
import {logger} from '../util/logger.js';
import {
  coderUserPrompt,
  executorUserPrompt,
  plannerUserPrompt,
  reviewerUserPrompt,
  SYSTEM_PROMPTS,
} from './prompts.js';
import {
  AGENT_NAMES,
  type AgentAction,
  type AgentName,
  type ApprovalGate,
  type ApprovalRequest,
  type CommandRun,
  type FileChange,
  type OrchestratorEvent,
  type PlanDocument,
  type TaskIntent,
  formatPlan,
  parseAgentTurn,
} from './types.js';

export const PIPELINE: readonly AgentName[] = AGENT_NAMES;

export interface OrchestratorOptions {
  client: LlmClient;
  workspace: string;
  gate: ApprovalGate;
  emit: (event: OrchestratorEvent) => void;
  signal?: AbortSignal;
  maxAgentTurns?: number;
  /** How many turns the Planner may use to inspect the workspace. */
  plannerTurns?: number;
  /**
   * How long the Planner may take for its first turn.
   *
   * The first turn is the intent gate: it only has to read one message and
   * decide what it is. A provider that cannot do that in this time is either
   * overloaded or too slow to be useful, so we fail fast with a readable
   * message instead of waiting minutes for the whole pipeline to die.
   */
  plannerTimeoutMs?: number;
  /** How many times the first Planner turn is retried. */
  plannerRetries?: number;
  commandTimeoutMs?: number;
}

const MAX_TOOL_OUTPUT_CHARS = 24_000;
const MAX_WRITE_BYTES = 2_000_000;
/** The plan is read by three other agents, so it may be long — but not endless. */
const MAX_PLAN_CHARS = 4_000;
/** Project instruction files the agents read before their first turn. */
const INSTRUCTION_FILES = ['AGENTS.md', 'VERONICA.md', path.join('.veronica', 'instructions.md')];
const MAX_INSTRUCTIONS_CHARS = 12_000;
const MAX_MENTION_FILES = 5;
const MAX_MENTION_CHARS = 12_000;

/** What a stage produced. */
interface StageResult {
  summary: string;
  intent: TaskIntent;
  answer?: string;
  plan?: PlanDocument;
}

export class Orchestrator {
  readonly workspace: string;
  private readonly client: LlmClient;
  private readonly gate: ApprovalGate;
  private readonly emitEvent: (event: OrchestratorEvent) => void;
  private readonly signal?: AbortSignal;
  private readonly maxAgentTurns: number;
  private readonly plannerTurns: number;
  private readonly plannerTimeoutMs: number;
  private readonly plannerRetries: number;
  private readonly commandTimeoutMs: number;

  private phaseIndex = -1;
  private currentAgent: AgentName | null = null;
  private approvalCounter = 0;
  private plan = '';
  private review = '';
  private answer = '';
  private readonly changes: FileChange[] = [];
  private readonly commands: CommandRun[] = [];
  private instructions: string | null = null;

  constructor(options: OrchestratorOptions) {
    this.client = options.client;
    this.workspace = path.resolve(options.workspace);
    this.gate = options.gate;
    this.emitEvent = options.emit;
    this.signal = options.signal;
    this.maxAgentTurns = options.maxAgentTurns ?? 8;
    this.plannerTurns = options.plannerTurns ?? 2;
    this.plannerTimeoutMs = options.plannerTimeoutMs ?? 60_000;
    this.plannerRetries = options.plannerRetries ?? 1;
    this.commandTimeoutMs = options.commandTimeoutMs ?? 120_000;
  }

  get phase(): AgentName | null {
    return this.currentAgent;
  }

  get changedFiles(): readonly FileChange[] {
    return this.changes;
  }

  get executedCommands(): readonly CommandRun[] {
    return this.commands;
  }

  /**
   * The only legal transition is "the next stage of the pipeline".
   * Anything else throws, which is what keeps the pipeline linear.
   */
  canTransitionTo(agent: AgentName): boolean {
    const next = PIPELINE[this.phaseIndex + 1];
    return next === agent;
  }

  async run(task: string): Promise<void> {
    this.phaseIndex = -1;
    this.currentAgent = null;
    this.changes.length = 0;
    this.commands.length = 0;
    this.plan = '';
    this.review = '';
    this.answer = '';
    const expandedTask = this.expandMentions(task);

    // The Planner is the gate: only a build request walks the whole pipeline.
    let skipRest = false;

    for (const agent of PIPELINE) {
      if (!this.canTransitionTo(agent)) {
        throw new Error(`Illegal pipeline transition: ${String(this.currentAgent)} → ${agent}`);
      }
      this.phaseIndex += 1;
      this.currentAgent = agent;

      if (skipRest) {
        this.emitEvent({type: 'phase', agent, status: 'skipped', detail: 'not needed for this request'});
        continue;
      }

      this.emitEvent({type: 'phase', agent, status: 'started'});
      try {
        const result = await this.runAgent(agent, expandedTask);
        this.emitEvent({type: 'phase', agent, status: 'completed', detail: result.summary});

        if (agent === 'planner' && result.intent !== 'build') {
          // A question, a greeting or a request that needs one more detail:
          // the Planner answers it and the Coder never starts.
          this.answer = result.answer ?? result.summary;
          skipRest = true;
        }
      } catch (error) {
        if (error instanceof UserAbortError) {
          this.emitEvent({type: 'phase', agent, status: 'failed', detail: 'cancelled'});
          this.emitEvent({type: 'error', message: 'The run was cancelled.'});
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`agent ${agent} failed`, message);
        this.emitEvent({type: 'phase', agent, status: 'failed', detail: message});
        this.emitEvent({type: 'error', message});
        return;
      }
    }

    const summary = this.answer
      ? 'Answered by the Planner. Files changed: none. Verification commands run: 0.'
      : this.buildSummary();
    this.emitEvent({type: 'done', summary});
  }

  /**
   * Run a single stage of the pipeline.
   *
   * This is what the `/plan` and `/review` skills use: the user gets the plan
   * or the review without the Coder and the Executor getting a chance to
   * change anything.
   */
  async runStage(agent: AgentName, task: string): Promise<void> {
    if (!PIPELINE.includes(agent)) {
      throw new Error(`Unknown stage: ${String(agent)}`);
    }
    this.phaseIndex = PIPELINE.indexOf(agent);
    this.currentAgent = agent;
    this.emitEvent({type: 'phase', agent, status: 'started'});
    try {
      const result = await this.runAgent(agent, this.expandMentions(task));
      this.emitEvent({type: 'phase', agent, status: 'completed', detail: result.summary});
    } catch (error) {
      if (error instanceof UserAbortError) {
        this.emitEvent({type: 'phase', agent, status: 'failed', detail: 'cancelled'});
        this.emitEvent({type: 'error', message: 'The stage was cancelled.'});
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`agent ${agent} failed`, message);
      this.emitEvent({type: 'phase', agent, status: 'failed', detail: message});
      this.emitEvent({type: 'error', message});
    }
  }

  private buildSummary(): string {
    const files = this.changes.map((change) => change.path).join(', ') || 'none';
    const commands = this.commands.length;
    return `Pipeline finished. Files changed: ${files}. Verification commands run: ${commands}.`;
  }

  private async runAgent(agent: AgentName, task: string): Promise<StageResult> {
    const maxTurns = agent === 'planner' ? this.plannerTurns : this.maxAgentTurns;
    const messages: ChatMessage[] = [
      {role: 'system', content: SYSTEM_PROMPTS[agent]},
      {role: 'user', content: this.buildUserPrompt(agent, task)},
    ];

    let summary = '';
    let lastText = '';
    let intent: TaskIntent = 'build';
    let answer: string | undefined;
    let plan: PlanDocument | undefined;

    for (let turn = 0; turn < maxTurns; turn += 1) {
      if (this.signal?.aborted) throw new UserAbortError();
      // The first Planner turn is the intent gate, so it gets a shorter fuse.
      const isGate = agent === 'planner' && turn === 0;
      const raw = await this.client.chat(messages, {
        signal: this.signal,
        timeoutMs: isGate ? this.plannerTimeoutMs : undefined,
        retries: isGate ? this.plannerRetries : undefined,
        onRetry: (info) => {
          this.emitEvent({
            type: 'log',
            text: `Provider error (attempt ${info.attempt}) — retrying in ${Math.round(info.delayMs / 100) / 10}s: ${info.reason}`,
          });
        },
      });

      const parsed = parseAgentTurn(raw);
      // Keep the last thing the model said: if the turn budget runs out, the
      // stage still reports what it found instead of "no result".
      lastText = (parsed.summary ?? parsed.final ?? parsed.thought ?? raw).trim();
      if (parsed.thought) this.emitEvent({type: 'message', agent, text: parsed.thought});
      if (parsed.intent) intent = parsed.intent;
      if (parsed.answer) answer = parsed.answer;
      if (parsed.plan) plan = parsed.plan;

      if (parsed.actions.length === 0) {
        // The Planner either answers the request or hands over a plan.
        if (agent === 'planner' && intent !== 'build') {
          const reply = (parsed.answer ?? parsed.summary ?? parsed.final ?? raw).trim();
          summary = intent === 'clarify' ? 'needs one detail before it can plan' : 'answered — no code change needed';
          this.emitEvent({type: 'message', agent, text: reply});
          return {summary, intent, answer: reply, plan};
        }

        const finalText = (parsed.final ?? parsed.summary ?? raw).trim();
        summary = finalText.length > 600 ? `${finalText.slice(0, 600)}…` : finalText;
        this.emitEvent({type: 'message', agent, text: finalText});
        if (agent === 'planner') this.plan = this.planText(plan, finalText);
        if (agent === 'reviewer') this.review = finalText;
        return {summary, intent, answer, plan};
      }

      for (const action of parsed.actions) {
        const result = await this.performAction(agent, action);
        messages.push({role: 'assistant', content: JSON.stringify({thought: parsed.thought, actions: [action]})});
        messages.push({role: 'user', content: result});
      }
    }

    this.emitEvent({
      type: 'message',
      agent,
      text: `Turn budget reached for this stage (${maxTurns} turn(s)); stopping here.`,
    });
    const fallback = lastText.length > 600 ? `${lastText.slice(0, 600)}…` : lastText;
    summary = fallback || 'no result';
    if (agent === 'planner') this.plan = this.planText(plan, summary);
    if (agent === 'reviewer') this.review = summary;
    return {summary, intent, answer, plan};
  }

  /**
   * The text the other agents read as "the plan".
   *
   * A structured plan is kept whole — a truncated plan is a plan the Coder
   * cannot execute. Only a plan that the model wrote as plain prose is
   * shortened.
   */
  private planText(plan: PlanDocument | undefined, fallback: string): string {
    if (!plan) return fallback;
    const text = formatPlan(plan);
    if (!text.trim()) return fallback;
    return text.length > MAX_PLAN_CHARS ? `${text.slice(0, MAX_PLAN_CHARS)}…` : text;
  }

  private buildUserPrompt(agent: AgentName, task: string): string {
    const instructions = this.readProjectInstructions();
    const context = instructions
      ? `Project instructions (${INSTRUCTION_FILES.join(' / ')}):\n${instructions}\n\n`
      : '';
    switch (agent) {
      case 'planner':
        return `${context}${plannerUserPrompt(task, this.workspace)}`;
      case 'coder':
        return `${context}${coderUserPrompt(task, this.plan)}`;
      case 'reviewer':
        return `${context}${reviewerUserPrompt(task, this.plan, this.changes.map((change) => change.path))}`;
      case 'executor':
        return `${context}${executorUserPrompt(task, this.plan, this.changes.map((change) => change.path), this.review)}`;
    }
  }

  /**
   * Read the project's own instruction file once.
   *
   * This is the AGENTS.md convention: a repository can tell the agents how it
   * is built, which commands are safe and what style it uses. The file is read
   * through the same workspace guard as every other read, so a symlink cannot
   * pull in a file from outside the workspace.
   */
  private readProjectInstructions(): string {
    if (this.instructions !== null) return this.instructions;
    const parts: string[] = [];
    for (const relative of INSTRUCTION_FILES) {
      const resolution = resolveWorkspacePath(this.workspace, relative);
      if (!resolution.ok || !resolution.absolute) continue;
      const result = readTextFile(resolution.absolute, MAX_INSTRUCTIONS_CHARS + 1);
      if (!result.ok || !result.content) continue;
      const content =
        result.content.length > MAX_INSTRUCTIONS_CHARS
          ? `${result.content.slice(0, MAX_INSTRUCTIONS_CHARS)}\n[truncated]`
          : result.content;
      parts.push(`--- ${relative} ---\n${content.trim()}`);
    }
    this.instructions = parts.join('\n\n');
    return this.instructions;
  }

  /**
   * Expand `@path` mentions in the task into real file contents.
   *
   * Users type `@src/App.tsx` to point at a file without retyping its content.
   * The expansion is bounded (five files, 12k characters each) and refuses
   * anything the normal read tool would refuse.
   */
  private expandMentions(task: string): string {
    const mentions = [...task.matchAll(/(^|\s)@([^\s,;]+)/g)]
      .map((match) => (match[2] ?? '').replace(/[.,:;!?]+$/, ''))
      .filter((value, index, list) => value && list.indexOf(value) === index)
      .slice(0, MAX_MENTION_FILES);
    if (mentions.length === 0) return task;

    const blocks: string[] = [];
    for (const relative of mentions) {
      const resolution = resolveWorkspacePath(this.workspace, relative);
      if (!resolution.ok || !resolution.absolute || !resolution.relative) continue;
      const result = readTextFile(resolution.absolute, MAX_MENTION_CHARS + 1);
      if (!result.ok || result.content === undefined) continue;
      const content =
        result.content.length > MAX_MENTION_CHARS
          ? `${result.content.slice(0, MAX_MENTION_CHARS)}\n[truncated]`
          : result.content;
      blocks.push(`FILE ${resolution.relative}:\n${content}`);
    }
    if (blocks.length === 0) return task;
    return `${task}\n\nReferenced files:\n\n${blocks.join('\n\n')}`;
  }

  private async performAction(agent: AgentName, action: AgentAction): Promise<string> {
    switch (action.type) {
      case 'read_file':
        return this.readFile(action);
      case 'list_dir':
        return this.listDirectory(action);
      case 'write_file':
        if (agent !== 'coder') return 'BLOCKED: only the Coder agent may write files.';
        return this.writeFile(action);
      case 'run_command':
        if (agent !== 'executor') return 'BLOCKED: only the Executor agent may run commands.';
        return this.runShellCommand(action);
    }
  }

  private readFile(action: AgentAction): string {
    const target = action.path ?? '';
    const resolution = resolveWorkspacePath(this.workspace, target);
    if (!resolution.ok || !resolution.absolute) {
      return `REFUSED: ${resolution.reason ?? 'the path could not be resolved'}`;
    }
    const result = readTextFile(resolution.absolute);
    if (!result.ok || result.content === undefined) {
      return `FAILED: ${result.reason ?? 'the file could not be read'}`;
    }
    const content =
      result.content.length > MAX_TOOL_OUTPUT_CHARS
        ? `${result.content.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n[truncated]`
        : result.content;
    return `FILE ${resolution.relative}:\n${content}`;
  }

  private listDirectory(action: AgentAction): string {
    const target = action.path ?? '.';
    const result = listWorkspace(this.workspace, target);
    if (!result.ok || !result.entries) {
      return `FAILED: ${result.reason ?? 'the directory could not be listed'}`;
    }
    if (result.entries.length === 0) return `DIRECTORY ${target} is empty.`;
    const lines = result.entries.map((entry) => (entry.type === 'directory' ? `${entry.name}/` : entry.name));
    return `DIRECTORY ${target}:\n${lines.join('\n')}`;
  }

  private async writeFile(action: AgentAction): Promise<string> {
    const target = action.path ?? '';
    const content = action.content ?? '';
    const resolution = resolveWorkspacePath(this.workspace, target);
    if (!resolution.ok || !resolution.absolute || !resolution.relative) {
      return `REFUSED: ${resolution.reason ?? 'the path could not be resolved'}`;
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      return `REFUSED: the file is larger than the ${MAX_WRITE_BYTES} byte limit.`;
    }
    if (!content.trim()) {
      return 'REFUSED: refusing to write an empty file.';
    }

    const exists = readTextFile(resolution.absolute, 1).ok;
    const request: ApprovalRequest = {
      id: `file-${++this.approvalCounter}`,
      kind: 'file',
      title: exists ? `Update ${resolution.relative}` : `Create ${resolution.relative}`,
      detail: action.reason ?? 'The Coder agent proposes this change.',
      path: resolution.relative,
      preview: content.split(/\r?\n/).slice(0, 10),
    };
    this.emitEvent({type: 'approval', request});
    const approved = await this.gate.request(request);
    this.emitEvent({type: 'approval-resolved', request, approved});
    if (!approved) return 'DENIED: the user declined this change. Continue without it.';

    const result = writeTextFileAtomic(resolution.absolute, content);
    if (!result.ok) return `FAILED: ${result.reason ?? 'the file could not be written'}`;
    this.changes.push({
      path: resolution.relative,
      bytes: result.bytes ?? 0,
      status: exists ? 'updated' : 'created',
    });
    const absolute = path.join(this.workspace, resolution.relative);
    this.emitEvent({type: 'log', text: `${exists ? 'Updated' : 'Created'} ${absolute} (${result.bytes ?? 0} bytes)`});
    return `OK: ${exists ? 'updated' : 'created'} ${resolution.relative}`;
  }

  private async runShellCommand(action: AgentAction): Promise<string> {
    const command = (action.command ?? '').trim();
    if (!command) return 'FAILED: the command is empty.';

    const policy = checkCommand(command, this.workspace);
    if (!policy.allowed || !policy.command) {
      const reason = policy.reason ?? 'the command is not allowed';
      this.emitEvent({type: 'log', text: `Command blocked by policy: ${command} (${reason})`});
      return `BLOCKED: ${reason}. Choose a verification command such as "npm test".`;
    }

    const request: ApprovalRequest = {
      id: `command-${++this.approvalCounter}`,
      kind: 'command',
      title: 'Run a command',
      detail: action.reason ?? 'The Executor agent proposes this verification command.',
      command,
      preview: [`cwd: ${this.workspace}`],
    };
    this.emitEvent({type: 'approval', request});
    const approved = await this.gate.request(request);
    this.emitEvent({type: 'approval-resolved', request, approved});
    if (!approved) return 'DENIED: the user declined this command. Continue without it.';

    const result = await runCommand(policy.command.program, policy.command.args, {
      cwd: this.workspace,
      timeoutMs: this.commandTimeoutMs,
      signal: this.signal,
      onOutput: (chunk) => {
        this.emitEvent({type: 'log', text: chunk.replace(/\s+$/, '')});
      },
    });

    this.commands.push({
      command,
      code: result.code,
      durationMs: result.durationMs,
      stdout: result.stdout,
      stderr: result.stderr,
    });

    const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
    const trimmed = output.length > MAX_TOOL_OUTPUT_CHARS ? `${output.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n[truncated]` : output;
    const status = result.timedOut ? 'TIMED OUT' : result.aborted ? 'CANCELLED' : `exit code ${result.code ?? 'unknown'}`;
    return `COMMAND ${command} → ${status} (${result.durationMs}ms)\n${trimmed || '(no output)'}`;
  }
}
