import React from 'react';
import path from 'node:path';
import {Box, Text} from 'ink';
import type {AgentRow} from '../types.js';
import type {FileChange, PlanDocument} from '../../agents/types.js';
import type {PreviewState} from '../../tools/preview.js';
import {fitText} from '../fit.js';
import {theme} from '../theme.js';

/** The blocks of the sidebar the user can open. */
export type SidebarItem = 'server' | 'provider' | 'model';

export interface SidebarProps {
  rows: AgentRow[];
  task: string;
  mode: string;
  provider: string;
  model: string;
  /** What the provider publishes about the model — empty when it says nothing. */
  modelNote?: string;
  endpoint: string;
  transcriptChars: number;
  approvals: number;
  /** The files the last run created or updated. */
  files: readonly FileChange[];
  /** The plan of the current run, shown as a checklist. */
  plan?: PlanDocument | null;
  /** The path of the Markdown plan file behind that plan, shown under it. */
  planPath?: string;
  /** The local preview that is running, if there is one. */
  preview?: PreviewState | null;
  /** Rows reserved for the sidebar (the same band as the transcript). */
  height?: number;
  /** True while the sidebar owns the keyboard. */
  focused?: boolean;
  /** The block that is selected while the sidebar is focused. */
  selected?: SidebarItem;
}

/**
 * The width of the sidebar column, in total.
 *
 * The transcript gets the rest of the terminal, and both sides have to agree
 * on the split — otherwise the conversation is clipped on the right.
 */
export const SIDEBAR_WIDTH = 30;
/** The content width inside the border and the padding. */
const SIDEBAR_CONTENT = SIDEBAR_WIDTH - 4;

function row(status: AgentRow['status']): {glyph: string; colour: string} {
  switch (status) {
    case 'active':
      return {glyph: '◐', colour: theme.orangeBright};
    case 'done':
      return {glyph: '✓', colour: theme.success};
    case 'failed':
      return {glyph: '✖', colour: theme.error};
    case 'blocked':
      return {glyph: '▲', colour: theme.warn};
    default:
      return {glyph: '○', colour: theme.faint};
  }
}

/**
 * A narrow telemetry column. It is only rendered on wide terminals so the
 * conversation keeps the full width on small ones.
 *
 * The column is deliberately compact: it has to fit next to the transcript
 * even while the approval dialog is open. Every line is cut to the width of the
 * column instead of wrapping, because a wrapped line would push the rows
 * below it out of view.
 *
 * The column can also be focused (ctrl+g): the provider and the model become
 * selectable there, so the API can be changed without knowing a command.
 */
export function Sidebar({
  rows,
  task,
  mode,
  provider,
  model,
  modelNote,
  endpoint,
  transcriptChars,
  approvals,
  files,
  plan,
  planPath,
  preview,
  height,
  focused = false,
  selected = 'provider',
}: SidebarProps): React.ReactElement {
  const estimatedTokens = Math.round(transcriptChars / 4);
  const contentRows = Math.max(1, (height ?? 24) - 2);

  // The rows are collected in the order they matter and cut to the height
  // that is left, so the pipeline is always visible and the provider block
  // is the first thing that disappears on a short screen.
  const blocks: React.ReactElement[] = [];

  blocks.push(
    <Text key="pipeline-head" color={theme.faint}>
      PIPELINE
    </Text>,
  );
  for (const entry of rows) {
    const {glyph, colour} = row(entry.status);
    blocks.push(
      <Box key={`agent-${entry.name}`}>
        <Text color={colour}>{glyph} </Text>
        <Text color={entry.status === 'active' ? theme.text : theme.faint}>
          {entry.name.padEnd(9, ' ')}
        </Text>
        <Text color={theme.faint}>
          {entry.elapsedMs > 0 ? `${(entry.elapsedMs / 1000).toFixed(1)}s` : ''}
        </Text>
      </Box>,
    );
  }

  if (plan && plan.steps.length > 0) {
    blocks.push(
      <Text key="plan-head" color={theme.faint}>
        PLAN
      </Text>,
    );
    // The Markdown file behind the plan stays on screen for the whole run —
    // the user asked for the path to "come forward" in build mode.
    if (planPath) {
      blocks.push(
        <Text key="plan-path" color={theme.faint}>
          {fitText(planPath, SIDEBAR_CONTENT)}
        </Text>,
      );
    }
    for (const [index, step] of plan.steps.slice(0, 4).entries()) {
      const stepFile = step.file ?? '';
      const done = stepFile
        ? files.some(
            (file) =>
              file.path === stepFile ||
              file.path.endsWith(`/${stepFile}`) ||
              path.basename(file.path) === path.basename(stepFile),
          )
        : false;
      const label = stepFile ? path.basename(stepFile) : step.detail;
      blocks.push(
        <Box key={`plan-${index}`}>
          <Text color={done ? theme.success : theme.faint}>{done ? '✓ ' : '▸ '}</Text>
          <Text color={done ? theme.faint : theme.text}>{fitText(label, SIDEBAR_CONTENT - 2)}</Text>
        </Box>,
      );
    }
  }

  blocks.push(
    <Text key="files-head" color={theme.faint}>
      FILES
    </Text>,
  );
  if (files.length === 0) {
    blocks.push(
      <Text key="files-empty" color={theme.faint}>
        none yet
      </Text>,
    );
  } else {
    for (const file of files.slice(-3)) {
      blocks.push(
        <Box key={`${file.status}-${file.path}`}>
          <Text color={file.status === 'created' ? theme.success : theme.info}>
            {file.status === 'created' ? '+' : '~'}{' '}
          </Text>
          <Text color={theme.text}>{fitText(path.basename(file.path), SIDEBAR_CONTENT - 2)}</Text>
        </Box>,
      );
    }
  }

  blocks.push(
    <Text key="context-head" color={theme.faint}>
      CONTEXT
    </Text>,
    <Text key="context" color={theme.text}>
      {fitText(
        `${estimatedTokens.toLocaleString()} est. tokens · ${approvals > 0 ? `${approvals} approval(s)` : 'none'}`,
        SIDEBAR_CONTENT,
      )}
    </Text>,
  );

  if (preview) {
    const serverActive = focused && selected === 'server';
    blocks.push(
      <Text key="server-head" color={theme.faint}>
        SERVER
      </Text>,
      <Box key="server">
        <Text color={serverActive ? theme.orangeBright : theme.faint}>{serverActive ? '▸ ' : '  '}</Text>
        <Text color={serverActive ? theme.orangeBright : theme.success}>
          {fitText(preview.url || preview.command, SIDEBAR_CONTENT - 2)}
        </Text>
      </Box>,
      <Text key="server-hint" color={theme.faint}>
        /stop ends it
      </Text>,
    );
  }

  const providerActive = focused && selected === 'provider';
  blocks.push(
    <Text key="provider-head" color={theme.faint}>
      PROVIDER
    </Text>,
    <Box key="provider">
      <Text color={providerActive ? theme.orangeBright : theme.faint}>{providerActive ? '▸ ' : '  '}</Text>
      <Text color={providerActive ? theme.orangeBright : theme.text}>
        {fitText(provider || 'no provider', SIDEBAR_CONTENT - 2)}
      </Text>
    </Box>,
    <Text key="endpoint" color={theme.faint}>
      {fitText(`  ${endpoint.replace(/^https?:\/\//, '')}`, SIDEBAR_CONTENT)}
    </Text>,
  );

  const modelActive = focused && selected === 'model';
  blocks.push(
    <Text key="model-head" color={theme.faint}>
      MODEL
    </Text>,
    <Box key="model">
      <Text color={modelActive ? theme.orangeBright : theme.faint}>{modelActive ? '▸ ' : '  '}</Text>
      <Text color={modelActive ? theme.orangeBright : theme.text}>
        {fitText(model || 'no model', SIDEBAR_CONTENT - 2)}
      </Text>
    </Box>,
  );
  // What the provider publishes about the model — nothing when it publishes
  // nothing.
  if (modelNote) {
    blocks.push(
      <Text key="model-note" color={theme.faint}>
        {fitText(`  ${modelNote}`, SIDEBAR_CONTENT)}
      </Text>,
    );
  }

  blocks.push(
    <Text key="session-head" color={theme.faint}>
      SESSION
    </Text>,
    <Text key="session" color={theme.text}>
      {fitText(`${mode} · ${task || 'no task yet'}`, SIDEBAR_CONTENT)}
    </Text>,
  );

  if (focused) {
    blocks.push(
      <Text key="focus-hint" color={theme.info}>
        ctrl+g back · ↑↓ move · enter open
      </Text>,
    );
  }

  return (
    <Box
      flexDirection="column"
      alignSelf="flex-start"
      borderStyle="round"
      borderColor={focused ? theme.orange : theme.borderDim}
      paddingX={1}
      width={SIDEBAR_CONTENT}
      flexShrink={0}
      {...(height ? {height, overflow: 'hidden' as const} : {})}
    >
      {blocks.slice(0, contentRows)}
    </Box>
  );
}
