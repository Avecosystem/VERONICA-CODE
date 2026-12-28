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
import {checkCommandChain} from '../safety/commands.js';
import {folderToCreate, listWorkspace, resolveWorkspacePath} from '../safety/paths.js';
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
  type AgentOption,
  type ApprovalGate,
  type ApprovalRequest,
  type ChoiceGate,
  type ChoiceRequest,
  type CommandRun,
  type FileChange,
  type OrchestratorEvent,
  type PlanDocument,
  type QuestionGate,
  type QuestionRequest,
  type TaskIntent,
  formatPlan,
  parseAgentTurn,
  parsePlan,
} from './types.js';
import {buildRepoMap} from '../context/repoMap.js';
import {checkTargetFiles, collectPlanTargets, targetFileNotice} from './targetFiles.js';
import {loadMcpServers} from '../mcp/config.js';
import {callMcpTool} from '../mcp/registry.js';
import {
  createPlanFile,
  initialProgress,
  rewritePlanFile,
  type PlanProgress,
  type PlanStage,
  type StageStatus,
} from './planFile.js';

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
  /**
   * How long a working turn may take before the provider is given up on.
   *
   * A working turn is a different animal from the intent gate: the Coder
   * writes whole files, so its reply is long and a slow provider can take
   * minutes to produce it. A fuse that is too short does not make a slow
   * provider faster — it only turns a working run into "did not answer within
   * 120s". The value is generous on purpose and shared by Coder, Reviewer and
   * Executor; the gate keeps its own short fuse above.
   */
  agentTimeoutMs?: number;
  /** How many times a working turn is retried after a transient failure. */
  agentRetries?: number;
  commandTimeoutMs?: number;
  /**
   * The gate that asks the user which of several paths to take.
   *
   * When it is missing, the Planner's options are only printed — the run
   * continues with the first option instead of stopping.
   */
  choiceGate?: ChoiceGate;
  /**
   * The gate that asks the user a question before the work starts.
   *
   * The user asked for this explicitly: when a task is going to build
   * something, the Planner asks one question and waits for the answer. When the
   * gate is missing, the question is only printed.
   */
  questionGate?: QuestionGate;
  /** Turn off the repository map in the Planner prompt. */
  repoMap?: boolean;
  /**
   * What was said earlier in this session.
   *
   * The Planner reads it before the new task, so each tab of the UI is its
   * own conversation: the model remembers what the user asked before in this
   * tab and does not carry anything over from another tab.
   */
  history?: ChatMessage[];
}

const MAX_TOOL_OUTPUT_CHARS = 24_000;
const MAX_WRITE_BYTES = 2_000_000;
/** The plan is read by three other agents, so it may be long — but not endless. */
const MAX_PLAN_CHARS = 4_000;
/** How many options the picker may show. */
const MAX_OPTIONS = 8;
/** How many times the user may be asked to choose in one run. */
const MAX_CHOICE_ROUNDS = 2;
/**
 * How many questions the Planner may ask in one run.
 *
 * The user wants to be asked before the work starts — but a Planner that keeps
 * asking is worse than one that asks once, so the budget is small.
 */
const MAX_QUESTION_ROUNDS = 2;
/**
 * How many times the Executor may repair a failing command.
 *
 * The repair loop is the self-healing part: the agent sees the failure, fixes
 * the cause and runs the command again. The budget keeps a model that cannot
 * fix the problem from looping forever.
 */
const MAX_REPAIR_ROUNDS = 3;
/** How often a malformed JSON reply is sent back before the stage gives up. */
const MAX_PROTOCOL_RETRIES = 2;
/** Project instruction files the agents read before their first turn. */
const INSTRUCTION_FILES = ['AGENTS.md', 'VERONICA.md', path.join('.veronica', 'instructions.md')];
const MAX_INSTRUCTIONS_CHARS = 12_000;
const MAX_MENTION_FILES = 5;
const MAX_MENTION_CHARS = 12_000;

/**
 * Merge two user messages that follow each other.
 *
 * Some APIs (Anthropic, Gemini) want the roles to alternate. The repair loop
 * adds a second note from the user side right after the result of a failed
 * command, so the two notes are merged into one before the next call.
 */
function mergeUserMessages(messages: ChatMessage[]): void {
  const last = messages.at(-1);
  const before = messages.at(-2);
  if (!last || !before || last.role !== 'user' || before.role !== 'user') return;
  messages[messages.length - 2] = {role: 'user', content: `${before.content}\n\n${last.content}`};
  messages.pop();
}

/**
 * Whether a message reads like a question or a greeting rather than a task.
 *
 * This is only a safety net for a Planner that answers in prose instead of
 * the JSON protocol. It keeps a normal question from being turned into a
 * made-up plan that starts the Coder and the Executor.
 */
function looksLikeQuestion(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (value.endsWith('?')) return true;
  return /^(hi|hello|hey|thanks|thank you|what|why|how|when|where|who|which|can|could|would|should|is|are|do|does|did|explain|tell me|help me understand)\b/i.test(
    value,
  );
}

/** What a stage produced. */
interface StageResult {
  summary: string;
  intent: TaskIntent;
  answer?: string;
  plan?: PlanDocument;
}

/** The saved plan file and the state needed to rewrite it as stages finish. */
interface SavedPlanFile {
  /** Workspace-relative path, forward slashes. */
  relative: string;
  absolute: string;
  task: string;
  plan: PlanDocument;
  createdAt: Date;
  progress: PlanProgress;
  note: string;
}

/**
 * The plan document that goes into the plan file.
 *
 * A structured plan is used as-is. A prose answer from the Planner still
 * becomes a readable document, and a completely empty answer falls back to
 * the task itself, so every build request produces a plan file.
 */
function planDocument(plan: PlanDocument | undefined, fallback: string, task: string): PlanDocument {
  if (plan && (plan.goal.trim() || plan.steps.length > 0)) return plan;
  const prose = parsePlan(fallback);
  if (prose && (prose.goal.trim() || prose.steps.length > 0)) return prose;
  return {goal: task.trim() || 'The requested work', steps: []};
}

/**
 * What one action produced.
 *
 * `failed` marks the actions the self-healing loop reacts to — a command that
 * exited with an error or an MCP tool that reported a problem.
 */
interface ActionOutcome {
  text: string;
  failed?: boolean;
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
  private readonly agentTimeoutMs: number;
  private readonly agentRetries: number;
  private readonly commandTimeoutMs: number;
  private readonly choiceGate?: ChoiceGate;
  private readonly questionGate?: QuestionGate;
  private readonly useRepoMap: boolean;
  private readonly history: ChatMessage[];
  /** The Planner's last reply, used to remember the turn in the session. */
  private lastReply = '';

  private phaseIndex = -1;
  private currentAgent: AgentName | null = null;
  private approvalCounter = 0;
  private choiceCounter = 0;
  private questionCounter = 0;
  private plan = '';
  /** The Markdown plan file of the current run, when a build plan was made. */
  private planFile: SavedPlanFile | null = null;
  private review = '';
  private answer = '';
  private repoMapText = '';
  private readonly changes: FileChange[] = [];
  private readonly commands: CommandRun[] = [];
  private instructions: string | null = null;
  /**
   * What the user said no to in this run.
   *
   * The map counts how often the agent asked again: the first repeat is
   * refused silently (no second dialog for the same file), and a second
   * repeat stops the stage, because a model that ignores a "no" must not be
   * allowed to keep the approval dialog open forever.
   */
  private readonly deniedPaths = new Map<string, number>();
  private readonly deniedCommands = new Map<string, number>();
  /** Set when the agent keeps asking for something the user declined. */
  private stopReason = '';
  /**
   * Set while the Executor repairs a failed command.
   *
   * Only in this pass may the Executor write files — that is what makes the
   * self-healing loop possible without giving every stage the right to write.
   */
  private repairMode = false;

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
    this.agentTimeoutMs = options.agentTimeoutMs ?? 300_000;
    this.agentRetries = options.agentRetries ?? 1;
    this.commandTimeoutMs = options.commandTimeoutMs ?? 120_000;
    this.choiceGate = options.choiceGate;
    this.questionGate = options.questionGate;
    this.useRepoMap = options.repoMap ?? true;
    this.history = (options.history ?? []).slice(-16);
    // The repository map is built once per run: it is the same for every stage
    // and it is what tells the Planner which stack this project uses.
    this.repoMapText = this.useRepoMap ? buildRepoMap(this.workspace).text : '';
  }

  get phase(): AgentName | null {
    return this.currentAgent;
  }

  /** The Planner's last reply for the run that just finished. */
  get conversationReply(): string {
    return this.lastReply;
  }

  /** The workspace-relative path of the run's Markdown plan file, if any. */
  get planFilePath(): string | null {
    return this.planFile?.relative ?? null;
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
    this.planFile = null;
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
      if (this.planFile && agent !== 'planner') this.updatePlanStage(agent, 'active');
      try {
        const result = await this.runAgent(agent, expandedTask);
        if (this.planFile && agent !== 'planner') {
          this.updatePlanStage(agent, 'done', agent === 'executor' ? result.summary : undefined);
        }
        this.emitEvent({type: 'phase', agent, status: 'completed', detail: result.summary});

        if (agent === 'planner' && result.intent !== 'build') {
          // A question, a greeting or a request that needs one more detail:
          // the Planner answers it and the Coder never starts.
          this.answer = result.answer ?? result.summary;
          skipRest = true;
        }
      } catch (error) {
        if (error instanceof UserAbortError) {
          if (this.planFile) this.updatePlanStage(agent, 'failed', 'cancelled');
          this.emitEvent({type: 'phase', agent, status: 'failed', detail: 'cancelled'});
          this.emitEvent({type: 'error', message: 'The run was cancelled.'});
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        if (this.planFile) this.updatePlanStage(agent, 'failed', message);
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
    if (agent === 'planner') this.planFile = null;
    this.emitEvent({type: 'phase', agent, status: 'started'});
    if (this.planFile && agent !== 'planner') this.updatePlanStage(agent, 'active');
    try {
      const result = await this.runAgent(agent, this.expandMentions(task));
      if (this.planFile && agent !== 'planner') {
        this.updatePlanStage(agent, 'done', agent === 'executor' ? result.summary : undefined);
      }
      this.emitEvent({type: 'phase', agent, status: 'completed', detail: result.summary});
    } catch (error) {
      if (error instanceof UserAbortError) {
        if (this.planFile) this.updatePlanStage(agent, 'failed', 'cancelled');
        this.emitEvent({type: 'phase', agent, status: 'failed', detail: 'cancelled'});
        this.emitEvent({type: 'error', message: 'The stage was cancelled.'});
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (this.planFile) this.updatePlanStage(agent, 'failed', message);
      logger.error(`agent ${agent} failed`, message);
      this.emitEvent({type: 'phase', agent, status: 'failed', detail: message});
      this.emitEvent({type: 'error', message});
    }
  }

  private buildSummary(): string {
    const files = this.changes.map((change) => change.path).join(', ') || 'none';
    const commands = this.commands.length;
    const plan = this.planFile ? ` Plan file: ${this.planFile.relative}.` : '';
    return `Pipeline finished. Files changed: ${files}. Verification commands run: ${commands}.${plan}`;
  }

  /**
   * Save the Planner's plan as a Markdown file under `.veronica/plans/`.
   *
   * This is an app-generated artifact: it never goes through the approval
   * gate and it is not listed as a model file change. It is still written
   * through the workspace guard, so it can only land inside the workspace. A
   * failure to write the file does not stop the pipeline — the plan text is
   * still passed to the other agents inline.
   */
  private savePlanFile(task: string, plan: PlanDocument): void {
    const createdAt = new Date();
    const progress = initialProgress();
    progress.planner = 'done';
    const created = createPlanFile(this.workspace, {
      task,
      plan,
      createdAt,
      progress,
      completedFiles: this.changes.map((change) => change.path),
    });
    if (!created.ok || !created.relative || !created.absolute || !created.markdown) {
      this.emitEvent({type: 'log', text: `Could not save the plan file: ${created.reason ?? 'unknown error'}`});
      return;
    }
    this.planFile = {relative: created.relative, absolute: created.absolute, task, plan, createdAt, progress, note: ''};
    this.emitEvent({type: 'plan-file', path: created.relative, markdown: created.markdown, status: 'created'});
    this.emitEvent({type: 'log', text: `Plan saved to ${created.absolute} (${created.bytes ?? 0} bytes)`});
    // Say which files will be worked on before the Coder starts, and whether
    // each one already exists (so it is checked first) or will be created.
    const targets = collectPlanTargets(plan, task, this.workspace);
    for (const check of checkTargetFiles(this.workspace, targets)) {
      this.emitEvent({type: 'log', text: targetFileNotice(check)});
    }
  }

  /** Rewrite the plan file with a new stage status, tasks and note. */
  private updatePlanStage(stage: PlanStage, status: StageStatus, note?: string): void {
    const current = this.planFile;
    if (!current) return;
    current.progress = {...current.progress, [stage]: status};
    if (note !== undefined) current.note = note.trim().slice(0, 1200);
    const written = rewritePlanFile(this.workspace, current.relative, {
      task: current.task,
      plan: current.plan,
      createdAt: current.createdAt,
      progress: current.progress,
      completedFiles: this.changes.map((change) => change.path),
      note: current.note,
    });
    if (!written.ok || !written.markdown) {
      this.emitEvent({type: 'log', text: `Could not update the plan file: ${written.reason ?? 'unknown error'}`});
      return;
    }
    this.emitEvent({type: 'plan-file', path: current.relative, markdown: written.markdown, status: 'updated'});
  }

  /** True when a Coder read targets the run's plan file. */
  private readsPlanFile(target: string | undefined): boolean {
    if (!this.planFile || !target) return false;
    const resolution = resolveWorkspacePath(this.workspace, target);
    if (resolution.ok && resolution.absolute && resolution.absolute === this.planFile.absolute) return true;
    const normalised = target.replace(/\\/g, '/').replace(/^\.\//, '');
    return normalised === this.planFile.relative;
  }

  private async runAgent(agent: AgentName, task: string): Promise<StageResult> {
    // Every stage starts without the repair right: the flag only belongs to the
    // Executor while it is fixing a failed command.
    this.repairMode = false;
    const maxTurns = agent === 'planner' ? this.plannerTurns : this.maxAgentTurns;
    // The Planner is the voice of the session, so it reads the conversation
    // of this tab first. The other stages only see the task and the plan.
    if (agent === 'planner') this.lastReply = '';
    const earlier: ChatMessage[] = agent === 'planner' ? this.history : [];
    const messages: ChatMessage[] = [
      {role: 'system', content: SYSTEM_PROMPTS[agent]},
      ...earlier.map((message) => ({...message})),
      {role: 'user', content: this.buildUserPrompt(agent, task)},
    ];

    let summary = '';
    let lastText = '';
    let intent: TaskIntent = 'build';
    let answer: string | undefined;
    let plan: PlanDocument | undefined;
    /** Set once the Coder has read the Planner's Markdown plan file. */
    let planFileRead = false;
    // A choice round (the user picks a path) gets its own turn, so the Planner
    // does not run out of budget between "here are the options" and "here is
    // the plan for the option you picked".
    let turnBudget = maxTurns;
    let choiceRounds = 0;
    // The Planner asks one question before it plans; the answer comes back into
    // the same conversation, so the plan is built around what the user wanted.
    let questionRounds = 0;
    // How often the Executor repaired a failing command in this stage.
    let repairAttempts = 0;
    // How often a reply that was not valid JSON was sent back to the model.
    let protocolRetries = 0;
    /** The last failure the Executor saw — the input of the repair loop. */
    let lastFailure = '';

    for (let turn = 0; turn < turnBudget; turn += 1) {
      if (this.signal?.aborted) throw new UserAbortError();
      // The first Planner turn is the intent gate, so it gets a shorter fuse.
      // Every other turn does real work — the Coder writes files — so it gets
      // the long one.
      const isGate = agent === 'planner' && turn === 0;
      const raw = await this.client.chat(messages, {
        signal: this.signal,
        timeoutMs: isGate ? this.plannerTimeoutMs : this.agentTimeoutMs,
        retries: isGate ? this.plannerRetries : this.agentRetries,
        onRetry: (info) => {
          this.emitEvent({
            type: 'log',
            text: `Provider error (attempt ${info.attempt}) — retrying in ${Math.round(info.delayMs / 100) / 10}s: ${info.reason}`,
          });
        },
      });

      const parsed = parseAgentTurn(raw);
      // A reply that looked like the JSON protocol but could not be read is
      // sent back instead of being treated as a final answer. Without this a
      // Coder turn with a broken write_file looked like "coder finished" and
      // the pipeline went on with no files on disk.
      if (parsed.malformed && parsed.actions.length === 0) {
        if (protocolRetries < MAX_PROTOCOL_RETRIES) {
          protocolRetries += 1;
          const why = parsed.truncated
            ? 'Your last reply was cut off before the JSON was complete'
            : 'Your last reply was not valid JSON';
          this.emitEvent({
            type: 'log',
            text: `${agent}: ${why} — asking it to send a valid reply (${protocolRetries}/${MAX_PROTOCOL_RETRIES}).`,
          });
          messages.push({role: 'assistant', content: raw});
          messages.push({
            role: 'user',
            content: `${why}. Reply again with ONE valid JSON object and nothing else. Escape every quote and newline inside strings; send one complete write_file action per reply if the content is large.`,
          });
          mergeUserMessages(messages);
          turnBudget += 1;
          continue;
        }
        this.emitEvent({
          type: 'log',
          text: `${agent}: the reply was still not valid JSON after ${MAX_PROTOCOL_RETRIES} retries — no action was taken.`,
        });
        summary = 'invalid JSON reply — no action was taken';
        if (agent === 'planner') this.lastReply = 'The reply was not valid JSON, so no action was taken.';
        return {summary, intent, answer, plan};
      }
      // Keep the last thing the model said: if the turn budget runs out, the
      // stage still reports what it found instead of "no result".
      lastText = (parsed.summary ?? parsed.final ?? parsed.thought ?? raw).trim();
      if (parsed.thought) this.emitEvent({type: 'message', agent, text: parsed.thought});
      if (parsed.intent) intent = parsed.intent;
      if (parsed.answer) answer = parsed.answer;
      if (parsed.plan) plan = parsed.plan;

      // The agent offers several paths and the user has to choose one.
      if (
        agent === 'planner' &&
        parsed.options &&
        parsed.options.length > 0 &&
        parsed.actions.length === 0 &&
        this.choiceGate &&
        choiceRounds < MAX_CHOICE_ROUNDS
      ) {
        choiceRounds += 1;
        const request: ChoiceRequest = {
          id: `choice-${++this.choiceCounter}`,
          title: parsed.summary?.trim() || 'Choose how to continue',
          ...(parsed.answer?.trim() ? {detail: parsed.answer.trim()} : {}),
          options: parsed.options.slice(0, MAX_OPTIONS),
        };
        this.emitEvent({type: 'choice', request});
        const picked = await this.choiceGate.request(request);
        this.emitEvent({type: 'choice-resolved', request, option: picked});
        if (!picked) {
          summary = 'cancelled — no option was chosen';
          this.emitEvent({type: 'message', agent, text: 'No option was chosen — the run was cancelled.'});
          if (agent === 'planner') this.lastReply = 'No option was chosen — the run was cancelled.';
          return {summary, intent: 'answer', answer: 'No option was chosen — the run was cancelled.', plan};
        }
        // The choice becomes part of the conversation: the Planner continues with
        // exactly the path the user picked.
        messages.push({role: 'assistant', content: raw});
        messages.push({
          role: 'user',
          content: `The user chose "${picked.label}"${picked.detail ? ` — ${picked.detail}` : ''}. Continue with exactly that path and return the final result (the plan or the answer) in the same JSON shape.`,
        });
        turnBudget += 1;
        continue;
      }

      if (parsed.actions.length === 0) {
        // The Planner asks one question before it plans anything. The user
        // wanted to be asked first, so the question goes to the terminal and
        // the pipeline waits for the answer.
        if (agent === 'planner' && intent === 'confirm' && answer?.trim()) {
          const question = answer.trim();
          if (!this.questionGate) {
            // Without the gate the question is only printed.
            summary = 'needs an answer before it can plan';
            this.emitEvent({type: 'message', agent, text: question});
            if (agent === 'planner') this.lastReply = question;
            return {summary, intent: 'confirm', answer: question, plan};
          }
          if (questionRounds >= MAX_QUESTION_ROUNDS) {
            summary = 'answered — no code change needed';
            this.emitEvent({type: 'message', agent, text: question});
            if (agent === 'planner') this.lastReply = question;
            return {summary, intent: 'answer', answer: question, plan};
          }
          questionRounds += 1;
          const request: QuestionRequest = {
            id: `question-${++this.questionCounter}`,
            question,
          };
          this.emitEvent({type: 'question', request});
          const given = await this.questionGate.request(request);
          this.emitEvent({type: 'question-resolved', request, answer: given});
          if (given === null) {
            summary = 'cancelled — the question was not answered';
            this.emitEvent({type: 'message', agent, text: 'No answer was given — the run was cancelled.'});
            if (agent === 'planner') this.lastReply = 'No answer was given — the run was cancelled.';
            return {summary, intent: 'answer', answer: 'No answer was given — the run was cancelled.', plan};
          }
          // The answer becomes part of the conversation: the Planner continues
          // with exactly what the user asked for.
          messages.push({role: 'assistant', content: raw});
          messages.push({
            role: 'user',
            content: `The user answered: "${given}". Now plan the work (intent "build") and return the plan in the same JSON shape. Do not ask another question.`,
          });
          turnBudget += 1;
          continue;
        }

        // The Planner either answers the request or hands over a plan.
        if (agent === 'planner' && intent !== 'build') {
          const reply = (parsed.answer ?? parsed.summary ?? parsed.final ?? raw).trim();
          summary = intent === 'clarify' ? 'needs one detail before it can plan' : 'answered — no code change needed';
          this.emitEvent({type: 'message', agent, text: reply});
          if (agent === 'planner') this.lastReply = reply;
          return {summary, intent, answer: reply, plan};
        }

        // A Planner that ignored the JSON protocol may answer a plain
        // question in prose. Without this, the missing intent falls back to
        // "build" and a greeting or an explanation would start the Coder.
        // Only a conversational message takes this path; a prose plan for a
        // real build request still becomes the plan file below.
        if (
          agent === 'planner' &&
          !plan &&
          parsed.actions.length === 0 &&
          !parsed.options &&
          (parsed.answer?.trim() || (!parsed.intent && looksLikeQuestion(task)))
        ) {
          const reply = (parsed.answer ?? parsed.summary ?? parsed.final ?? raw).trim();
          summary = 'answered — no code change needed';
          this.emitEvent({type: 'message', agent, text: reply});
          if (agent === 'planner') this.lastReply = reply;
          return {summary, intent: 'answer', answer: reply, plan};
        }

        const finalText = (parsed.final ?? parsed.summary ?? raw).trim();
        summary = finalText.length > 600 ? `${finalText.slice(0, 600)}…` : finalText;
        if (repairAttempts > 0) {
          summary = `${summary} (repaired ${repairAttempts} time(s) after a failed command)`;
        }
        this.emitEvent({type: 'message', agent, text: finalText});
        if (agent === 'planner') {
          this.lastReply = finalText;
          const document = planDocument(plan, finalText, task);
          this.plan = this.planText(document, finalText);
          this.emitEvent({type: 'plan', plan: document});
          this.savePlanFile(task, document);
        }
        if (agent === 'reviewer') this.review = finalText;
        return {summary, intent, answer, plan};
      }

      for (const action of parsed.actions) {
        // The Coder must read the Planner's Markdown plan before its first
        // write. A write that comes first is refused without opening the
        // approval dialog, and the model is told to read the file.
        if (agent === 'coder' && this.planFile && !planFileRead) {
          if (action.type === 'read_file' && this.readsPlanFile(action.path)) {
            planFileRead = true;
          } else if (action.type === 'write_file') {
            const text = `BLOCKED: read the plan file ${this.planFile.relative} with read_file before writing any file.`;
            this.emitEvent({type: 'log', text});
            messages.push({role: 'assistant', content: JSON.stringify({thought: parsed.thought, actions: [action]})});
            messages.push({role: 'user', content: text});
            continue;
          }
        }
        const outcome = await this.performAction(agent, action);
        messages.push({role: 'assistant', content: JSON.stringify({thought: parsed.thought, actions: [action]})});
        messages.push({role: 'user', content: outcome.text});
        // The agent asked for something the user already refused: the stage
        // stops here instead of nagging with the same dialog again.
        if (this.stopReason) break;

        // The self-healing loop.
        //
        // A failed command is not the end of the run: the Executor repairs the
        // cause and runs the command again, until it passes or the repair
        // budget is used up. The loop lives inside the stage, so the pipeline
        // itself stays linear.
        if (outcome.failed && agent === 'executor') {
          lastFailure = outcome.text;
          if (repairAttempts >= MAX_REPAIR_ROUNDS) {
            this.emitEvent({
              type: 'log',
              text: `The repair budget (${MAX_REPAIR_ROUNDS}) is used up — the failure above was not fixed.`,
            });
            break;
          }
          repairAttempts += 1;
          this.repairMode = true;
          this.emitEvent({
            type: 'repair',
            agent,
            attempt: repairAttempts,
            detail: `repairing the failed command (${repairAttempts}/${MAX_REPAIR_ROUNDS})`,
          });
          messages.push({
            role: 'user',
            content: `The verification command FAILED:\n${outcome.text}\n\nRepair it now: write the files that fix the cause (the user approves every write) and then run the command again. Do not stop at the failure and do not claim success.`,
          });
          mergeUserMessages(messages);
          turnBudget += 1;
          break;
        }
      }
      if (this.stopReason) {
        const reason = this.stopReason;
        this.emitEvent({type: 'message', agent, text: `Stopped — ${reason}.`});
        summary = `stopped — ${reason}`;
        if (agent === 'planner') this.lastReply = `Stopped — ${reason}.`;
        return {summary, intent, answer, plan};
      }
    }

    this.emitEvent({
      type: 'message',
      agent,
      text: `Turn budget reached for this stage (${maxTurns} turn(s)); stopping here.`,
    });
    const fallback = lastText.length > 600 ? `${lastText.slice(0, 600)}…` : lastText;
    summary = fallback || 'no result';
    if (repairAttempts > 0) {
      summary = `${summary} (repaired ${repairAttempts} time(s) after a failed command)`;
      if (lastFailure) {
        this.emitEvent({type: 'log', text: 'The last failure was not fixed within the repair budget.'});
      }
    }
    if (agent === 'planner') {
      this.lastReply = summary;
      const document = planDocument(plan, summary, task);
      this.plan = this.planText(document, summary);
      if (intent === 'build') {
        this.emitEvent({type: 'plan', plan: document});
        this.savePlanFile(task, document);
      }
    }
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
    const planFile = this.planFile?.relative;
    switch (agent) {
      case 'planner':
        return `${context}${plannerUserPrompt(task, this.workspace, this.repoMapText)}`;
      case 'coder':
        return `${context}${coderUserPrompt(task, this.plan, planFile)}`;
      case 'reviewer':
        return `${context}${reviewerUserPrompt(task, this.plan, this.changes.map((change) => change.path), planFile)}`;
      case 'executor':
        return `${context}${executorUserPrompt(task, this.plan, this.changes.map((change) => change.path), this.review, planFile)}`;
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

  private async performAction(agent: AgentName, action: AgentAction): Promise<ActionOutcome> {
    switch (action.type) {
      case 'read_file':
        return {text: this.readFile(action)};
      case 'list_dir':
        return {text: this.listDirectory(action)};
      case 'write_file':
        if (!this.mayWrite(agent)) {
          const reason =
            'only the Coder agent may write files. The Executor may only write while it repairs a failed command.';
          // The user has to see why nothing happened — a silent refusal looks
          // like a broken agent.
          this.emitEvent({type: 'log', text: `BLOCKED: ${reason}`});
          return {text: `BLOCKED: ${reason}`};
        }
        return {text: await this.writeFile(action)};
      case 'run_command':
        if (agent !== 'executor') return {text: 'BLOCKED: only the Executor agent may run commands.'};
        return this.runShellCommand(action);
      case 'mcp_call':
        return this.callMcpTool(action);
    }
  }

  /**
   * Who may write a file.
   *
   * The Coder writes the work. The Executor writes too — but only inside its
   * repair pass, when a verification command failed and the cause has to be
   * fixed before the command is run again. Every write still goes through the
   * approval gate.
   */
  private mayWrite(agent: AgentName): boolean {
    return agent === 'coder' || (agent === 'executor' && this.repairMode);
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
    const denials = this.deniedPaths.get(resolution.relative) ?? 0;
    if (denials > 0) {
      // The user already declined this file. There is no second dialog for
      // the same path: the write is refused and the agent is told to move on.
      this.deniedPaths.set(resolution.relative, denials + 1);
      this.stopReason = `the agent asked again for ${resolution.relative}, which you declined`;
      this.emitEvent({
        type: 'log',
        text: `Skipped ${resolution.relative} — you already declined this file.`,
      });
      return `DENIED: you already declined the write to ${resolution.relative}. Do not ask again — finish the task without it.`;
    }
    const request: ApprovalRequest = {
      id: `file-${++this.approvalCounter}`,
      kind: 'file',
      title: exists ? `Update ${resolution.relative}` : `Create ${resolution.relative}`,
      detail: action.reason ?? 'The Coder agent proposes this change.',
      path: resolution.relative,
      preview: content.split(/\r?\n/).slice(0, 10),
    };
    // A new folder appears on the disk together with the file. Say so, so the
    // dialog shows every change the approval is really about.
    const newFolder = folderToCreate(this.workspace, resolution.absolute);
    if (newFolder) {
      request.detail = `${request.detail} This will also create the folder "${newFolder}".`;
    }
    this.emitEvent({type: 'approval', request});
    const approved = await this.gate.request(request);
    this.emitEvent({type: 'approval-resolved', request, approved});
    if (!approved) {
      this.deniedPaths.set(resolution.relative, 1);
      return 'DENIED: the user declined this change. Continue without it.';
    }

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

  private async runShellCommand(action: AgentAction): Promise<ActionOutcome> {
    const command = (action.command ?? '').trim();
    if (!command) return {text: 'FAILED: the command is empty.'};

    const policy = checkCommandChain(command, this.workspace);
    if (!policy.allowed || !policy.commands || policy.commands.length === 0) {
      const reason = policy.reason ?? 'the command is not allowed';
      this.emitEvent({type: 'log', text: `Command blocked by policy: ${command} (${reason})`});
      return {
        text: `BLOCKED: ${reason}. Choose a verification command such as "npm test", "node --check <file>" or "test -f <file>".`,
      };
    }

    const denials = this.deniedCommands.get(command) ?? 0;
    if (denials > 0) {
      // Same rule as for a file: one "no" is enough, the command is not asked
      // for a second time.
      this.deniedCommands.set(command, denials + 1);
      this.stopReason = `the agent asked again to run "${command}", which you declined`;
      this.emitEvent({
        type: 'log',
        text: `Skipped "${command}" — you already declined this command.`,
      });
      return {text: `DENIED: you already declined the command "${command}". Do not ask again — finish the task without it.`};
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
    if (!approved) {
      this.deniedCommands.set(command, 1);
      return {text: 'DENIED: the user declined this command. Continue without it.'};
    }

    // A chain joined with && runs one allowed command at a time, without a
    // shell. The next part starts only when the previous one exited cleanly.
    let stdout = '';
    let stderr = '';
    let code: number | null = 0;
    let durationMs = 0;
    let timedOut = false;
    let aborted = false;
    for (const piece of policy.commands) {
      const result = await runCommand(piece.program, piece.args, {
        cwd: this.workspace,
        timeoutMs: this.commandTimeoutMs,
        signal: this.signal,
        onOutput: (chunk) => {
          this.emitEvent({type: 'log', text: chunk.replace(/\s+$/, '')});
        },
      });
      stdout += result.stdout;
      stderr += result.stderr;
      code = result.code;
      durationMs += result.durationMs;
      timedOut = result.timedOut;
      aborted = result.aborted;
      if (timedOut || aborted || code !== 0) break;
    }

    this.commands.push({
      command,
      code,
      durationMs,
      stdout,
      stderr,
    });

    const output = [stdout, stderr].filter(Boolean).join('\n');
    const trimmed = output.length > MAX_TOOL_OUTPUT_CHARS ? `${output.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n[truncated]` : output;
    const status = timedOut ? 'TIMED OUT' : aborted ? 'CANCELLED' : `exit code ${code ?? 'unknown'}`;
    const text = `COMMAND ${command} → ${status} (${durationMs}ms)\n${trimmed || '(no output)'}`;
    // A command that exited with an error is what the repair loop works on.
    const failed = !timedOut && !aborted && code !== 0;
    return {text, ...(failed ? {failed: true} : {})};
  }

  /**
   * Run one tool of an MCP server — the browser, for example.
   *
   * The call is shown to the user first: the agent may not drive a browser
   * (or anything else) behind the user's back.
   */
  private async callMcpTool(action: AgentAction): Promise<ActionOutcome> {
    const server = (action.server ?? '').trim();
    const tool = (action.tool ?? '').trim();
    if (!server || !tool) {
      return {text: 'BLOCKED: an mcp_call needs a "server" and a "tool".'};
    }

    const servers = loadMcpServers();
    if (!servers[server]) {
      const known = Object.keys(servers);
      return {
        text: `BLOCKED: there is no MCP server called "${server}".${
          known.length > 0 ? ` Configured servers: ${known.join(', ')}.` : ''
        } The user can add one with /mcp add ${server} <command> [args…].`,
      };
    }

    const args = action.arguments ?? {};
    const preview = Object.entries(args)
      .slice(0, 8)
      .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
    const request: ApprovalRequest = {
      id: `mcp-${++this.approvalCounter}`,
      kind: 'mcp',
      title: `MCP ${server} · ${tool}`,
      detail:
        action.reason ??
        `The agent wants to use "${tool}" on the MCP server "${server}". The server runs on this machine with the rights of this user.`,
      preview: preview.length > 0 ? preview : ['(no arguments)'],
    };
    this.emitEvent({type: 'approval', request});
    const approved = await this.gate.request(request);
    this.emitEvent({type: 'approval-resolved', request, approved});
    if (!approved) return {text: 'DENIED: the user declined the MCP call. Continue without it.'};

    try {
      const result = await callMcpTool(server, tool, args);
      const text = result.text || '(the tool returned nothing)';
      return {text: `MCP ${server}.${tool} →\n${text}`, ...(result.isError ? {failed: true} : {})};
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {text: `MCP ${server}.${tool} FAILED: ${message}`, failed: true};
    }
  }
}
