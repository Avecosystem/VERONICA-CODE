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
  commandTimeoutMs?: number;
}

const MAX_TOOL_OUTPUT_CHARS = 24_000;
const MAX_WRITE_BYTES = 2_000_000;

export class Orchestrator {
  readonly workspace: string;
  private readonly client: LlmClient;
  private readonly gate: ApprovalGate;
  private readonly emitEvent: (event: OrchestratorEvent) => void;
  private readonly signal?: AbortSignal;
  private readonly maxAgentTurns: number;
  private readonly plannerTurns: number;
  private readonly commandTimeoutMs: number;

  private phaseIndex = -1;
  private currentAgent: AgentName | null = null;
  private approvalCounter = 0;
  private plan = '';
  private review = '';
  private readonly changes: FileChange[] = [];
  private readonly commands: CommandRun[] = [];

  constructor(options: OrchestratorOptions) {
    this.client = options.client;
    this.workspace = path.resolve(options.workspace);
    this.gate = options.gate;
    this.emitEvent = options.emit;
    this.signal = options.signal;
    this.maxAgentTurns = options.maxAgentTurns ?? 8;
    this.plannerTurns = options.plannerTurns ?? 3;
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

    for (const agent of PIPELINE) {
      if (!this.canTransitionTo(agent)) {
        throw new Error(`Illegal pipeline transition: ${String(this.currentAgent)} → ${agent}`);
      }
      this.phaseIndex += 1;
      this.currentAgent = agent;
      this.emitEvent({type: 'phase', agent, status: 'started'});
      try {
        const summary = await this.runAgent(agent, task);
        this.emitEvent({type: 'phase', agent, status: 'completed', detail: summary});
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

    const summary = this.buildSummary();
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
      const summary = await this.runAgent(agent, task);
      this.emitEvent({type: 'phase', agent, status: 'completed', detail: summary});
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

  private async runAgent(agent: AgentName, task: string): Promise<string> {
    const maxTurns = agent === 'planner' ? this.plannerTurns : this.maxAgentTurns;
    const messages: ChatMessage[] = [
      {role: 'system', content: SYSTEM_PROMPTS[agent]},
      {role: 'user', content: this.buildUserPrompt(agent, task)},
    ];

    let summary = '';
    let lastText = '';
    for (let turn = 0; turn < maxTurns; turn += 1) {
      if (this.signal?.aborted) throw new UserAbortError();
      const raw = await this.client.chat(messages, {
        signal: this.signal,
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

      if (parsed.actions.length === 0) {
        const finalText = (parsed.final ?? parsed.summary ?? raw).trim();
        summary = finalText.length > 600 ? `${finalText.slice(0, 600)}…` : finalText;
        this.emitEvent({type: 'message', agent, text: finalText});
        if (agent === 'planner') this.plan = finalText;
        if (agent === 'reviewer') this.review = finalText;
        return summary;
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
    if (agent === 'planner') this.plan = summary;
    if (agent === 'reviewer') this.review = summary;
    return summary;
  }

  private buildUserPrompt(agent: AgentName, task: string): string {
    switch (agent) {
      case 'planner':
        return plannerUserPrompt(task, this.workspace);
      case 'coder':
        return coderUserPrompt(task, this.plan);
      case 'reviewer':
        return reviewerUserPrompt(task, this.plan, this.changes.map((change) => change.path));
      case 'executor':
        return executorUserPrompt(task, this.plan, this.changes.map((change) => change.path), this.review);
    }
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
    this.emitEvent({type: 'log', text: `${exists ? 'Updated' : 'Created'} ${resolution.relative} (${result.bytes ?? 0} bytes)`});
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
