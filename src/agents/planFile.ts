/**
 * The Planner's Markdown plan file.
 *
 * When the Planner returns a build plan, the app writes it to
 * `.veronica/plans/<timestamp>-<slug>.md` inside the workspace. The file is a
 * normal Markdown document — headings, a task checklist, a verify command and
 * a progress list — and it is written without the approval gate because it is
 * an app-generated artifact, not a model edit. Every code write still waits
 * for the user's `y`.
 *
 * The file is meant to be read by people and by the Coder, Reviewer and
 * Executor. It has no rigid schema and is never parsed back: the wording can
 * change without breaking a reader, and a model that returns a plan without
 * steps still produces a useful document.
 */
import fs from 'node:fs';
import {resolveWorkspacePath} from '../safety/paths.js';
import {writeTextFileAtomic} from '../tools/fsTools.js';
import type {PlanDocument, PlanStep} from './types.js';
import {collectPlanTargets} from './targetFiles.js';

/** Where the plan files live, relative to the workspace root. */
export const PLAN_DIRECTORY = '.veronica/plans';

/** How one stage of the pipeline stands in the plan file. */
export type StageStatus = 'pending' | 'active' | 'done' | 'failed' | 'skipped';

/** The stages shown in the progress list, in pipeline order. */
export const PLAN_STAGES = ['planner', 'coder', 'reviewer', 'executor'] as const;
export type PlanStage = (typeof PLAN_STAGES)[number];

export type PlanProgress = Record<PlanStage, StageStatus>;

export interface PlanFileInput {
  /** The user's request, shown under the title. */
  task: string;
  /** The structured plan from the Planner. */
  plan: PlanDocument;
  /** When the file was created (deterministic in tests). */
  createdAt: Date;
  /** Optional stage progress; omitted on the very first render. */
  progress?: PlanProgress;
  /** Files the agents have written so far — ticks their tasks. */
  completedFiles?: readonly string[];
  /** Optional free-form note shown at the bottom. */
  note?: string;
  /** Workspace root, so absolute target paths can be shown relative to it. */
  workspace?: string;
}

export interface PlanFileWrite {
  ok: boolean;
  reason?: string;
  /** Path relative to the workspace, always with forward slashes. */
  relative?: string;
  absolute?: string;
  /** The Markdown that was written. */
  markdown?: string;
  bytes?: number;
}

const MAX_SLUG = 48;

/** Flatten a value to one short line. */
function oneLine(value: string, limit = 400): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1)}…`;
}

/** Make a value safe inside an inline code span. */
function inlineCode(value: string): string {
  return oneLine(value, 200).replace(/`/g, "'");
}

/** Make a value safe inside a fenced code block. */
function fenced(value: string): string {
  return value.replace(/```/g, "'''").trim();
}

/**
 * Turn the request into a file-name slug.
 *
 * Only lowercase ASCII letters, digits and single dashes survive. Path
 * separators, dots and unicode are dropped, so a request can never steer the
 * file outside `.veronica/plans/`; a request with no usable ASCII falls back
 * to `plan`.
 */
export function slugifyTask(task: string, maxLength = MAX_SLUG): string {
  const ascii = task
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!ascii) return 'plan';
  const cut = ascii.slice(0, maxLength).replace(/-+$/g, '');
  return cut || 'plan';
}

/** The timestamp prefix: UTC, sortable, safe on every filesystem. */
export function planStamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '-',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}

/** The title line of the document. */
export function planTitle(plan: PlanDocument, task: string): string {
  return oneLine(plan.goal || task || 'Plan', 110);
}

/** True when a task's file was created or updated. */
function fileDone(step: PlanStep, completed: readonly string[]): boolean {
  if (!step.file) return false;
  const wanted = step.file.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  return completed.some((file) => {
    const done = file.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    return done === wanted || done.endsWith(`/${wanted}`);
  });
}

/** The one-line status of the whole document. */
export function planStatus(progress: PlanProgress | undefined): string {
  if (!progress) return 'draft';
  if (PLAN_STAGES.some((stage) => progress[stage] === 'failed')) return 'needs attention';
  if (progress.executor === 'done') return 'complete';
  if (progress.coder === 'done' && progress.reviewer === 'done') return 'verified';
  if (progress.planner === 'done') return 'in progress';
  return 'draft';
}

/**
 * Render the Markdown plan.
 *
 * The layout is deliberately plain: a title, status, request, checklist of
 * tasks, optional verify command and a progress list. Readers do not have to
 * match a template — the same facts can be told with headings, bullets or
 * checkboxes.
 */
export function renderPlanMarkdown(input: PlanFileInput): string {
  const {plan, task, progress} = input;
  const completed = input.completedFiles ?? [];
  const lines: string[] = [];

  lines.push(`# Plan: ${planTitle(plan, task)}`, '');
  lines.push(`**Status:** ${planStatus(progress)}  `);
  lines.push(`**Created:** ${input.createdAt.toISOString()}  `);
  const request = oneLine(task, 500);
  if (request) lines.push(`**Request:** ${request}  `);
  lines.push('');

  if (plan.goal && plan.goal.trim()) {
    lines.push('## Goal', '', oneLine(plan.goal, 2000), '');
  }

  const targets = collectPlanTargets(plan, task, input.workspace);
  if (targets.length > 0) {
    lines.push('## Target files', '');
    for (const target of targets) lines.push(`- \`${inlineCode(target)}\``);
    lines.push('');
  }

  lines.push('## Tasks', '');
  if (plan.steps.length > 0) {
    plan.steps.forEach((step, index) => {
      const done = step.file
        ? fileDone(step, completed)
        : progress?.executor === 'done';
      const file = step.file ? ` \`${inlineCode(step.file)}\` ` : ' ';
      const action = oneLine(step.action || 'do', 40).replace(/\*/g, '');
      lines.push(`- [${done ? 'x' : ' '}] ${index + 1}. **${action}**${file}— ${oneLine(step.detail, 600) || 'no detail'}`);
    });
  } else {
    const done = progress?.executor === 'done';
    lines.push(`- [${done ? 'x' : ' '}] 1. **do** — ${oneLine(plan.goal || task || 'Complete the request', 600)}`);
  }
  lines.push('');

  lines.push('## Verify', '');
  if (plan.verify && plan.verify.trim()) {
    lines.push('```bash', fenced(plan.verify), '```', '');
  } else {
    lines.push('No verification command was proposed; the Executor chooses an equivalent check.', '');
  }

  if (progress) {
    lines.push('## Progress', '');
    for (const stage of PLAN_STAGES) {
      const status = progress[stage];
      const label = stage.charAt(0).toUpperCase() + stage.slice(1);
      const tick = status === 'done' ? 'x' : ' ';
      lines.push(`- [${tick}] ${label} — ${status}`);
    }
    lines.push('');
  }

  if (input.note && input.note.trim()) {
    lines.push('## Notes', '', input.note.trim(), '');
  }

  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/**
 * Create the plan file for a build request.
 *
 * The file lands in `.veronica/plans/` with a unique timestamped name. The
 * path goes through the same workspace guard as every other path, so a
 * crafted request cannot escape the workspace.
 */
export function createPlanFile(workspace: string, input: PlanFileInput): PlanFileWrite {
  const stamp = planStamp(input.createdAt);
  const slug = slugifyTask(input.task);
  for (let attempt = 1; attempt <= 999; attempt += 1) {
    const suffix = attempt === 1 ? '' : `-${attempt}`;
    const relative = `${PLAN_DIRECTORY}/${stamp}-${slug}${suffix}.md`;
    const resolution = resolveWorkspacePath(workspace, relative);
    if (!resolution.ok || !resolution.absolute || !resolution.relative) {
      return {ok: false, reason: resolution.reason ?? 'the plan path could not be resolved'};
    }
    if (fs.existsSync(resolution.absolute)) continue;
    const markdown = renderPlanMarkdown({...input, workspace});
    const written = writeTextFileAtomic(resolution.absolute, markdown);
    if (!written.ok) return {ok: false, reason: written.reason ?? 'the plan file could not be written'};
    return {
      ok: true,
      relative: resolution.relative.replace(/\\/g, '/'),
      absolute: resolution.absolute,
      markdown,
      bytes: written.bytes ?? Buffer.byteLength(markdown, 'utf8'),
    };
  }
  return {ok: false, reason: 'no free plan file name was found'};
}

/** Rewrite an existing plan file with new progress, tasks or notes. */
export function rewritePlanFile(workspace: string, relative: string, input: PlanFileInput): PlanFileWrite {
  const resolution = resolveWorkspacePath(workspace, relative);
  if (!resolution.ok || !resolution.absolute || !resolution.relative) {
    return {ok: false, reason: resolution.reason ?? 'the plan path could not be resolved'};
  }
  const markdown = renderPlanMarkdown({...input, workspace});
  const written = writeTextFileAtomic(resolution.absolute, markdown);
  if (!written.ok) return {ok: false, reason: written.reason ?? 'the plan file could not be written'};
  return {
    ok: true,
    relative: resolution.relative.replace(/\\/g, '/'),
    absolute: resolution.absolute,
    markdown,
    bytes: written.bytes ?? Buffer.byteLength(markdown, 'utf8'),
  };
}

/** A blank progress map. */
export function initialProgress(): PlanProgress {
  return {planner: 'pending', coder: 'pending', reviewer: 'pending', executor: 'pending'};
}
