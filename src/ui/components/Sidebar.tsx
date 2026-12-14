import React from 'react';
import path from 'node:path';
import {Box, Text} from 'ink';
import type {AgentRow} from '../types.js';
import type {FileChange, PlanDocument} from '../../agents/types.js';
import type {PreviewState} from '../../tools/preview.js';
import {fitText} from '../fit.js';
import {theme} from '../theme.js';

export interface SidebarProps {
  rows: AgentRow[];
  task: string;
  mode: string;
  provider: string;
  model: string;
  endpoint: string;
  transcriptChars: number;
  approvals: number;
  /** The files the last run created or updated. */
  files: readonly FileChange[];
  /** The plan of the current run, shown as a checklist. */
  plan?: PlanDocument | null;
  /** The local preview that is running, if there is one. */
  preview?: PreviewState | null;
  /** Rows reserved for the sidebar (the same band as the transcript). */
  height?: number;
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
 * even while the approval dialog is open. Every line is cut to the width of
 * the column instead of wrapping, because a wrapped line would push the
 * rows below it out of view.
 */
export function Sidebar({
  rows,
  task,
  mode,
  provider,
  model,
  endpoint,
  transcriptChars,
  approvals,
  files,
  plan,
  preview,
  height,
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
    blocks.push(
      <Text key="server-head" color={theme.faint}>
        SERVER
      </Text>,
      <Text key="server" color={theme.success}>
        {fitText(preview.url || preview.command, SIDEBAR_CONTENT)}
      </Text>,
      <Text key="server-hint" color={theme.faint}>
        /stop ends it
      </Text>,
    );
  }

  blocks.push(
    <Text key="provider-head" color={theme.faint}>
      PROVIDER
    </Text>,
    <Text key="provider" color={theme.text}>
      {fitText(`${provider} · ${model || 'no model'}`, SIDEBAR_CONTENT)}
    </Text>,
    <Text key="endpoint" color={theme.faint}>
      {fitText(endpoint.replace(/^https?:\/\//, ''), SIDEBAR_CONTENT)}
    </Text>,
  );

  blocks.push(
    <Text key="session-head" color={theme.faint}>
      SESSION
    </Text>,
    <Text key="session" color={theme.text}>
      {fitText(`${mode} · ${task || 'no task yet'}`, SIDEBAR_CONTENT)}
    </Text>,
  );

  return (
    <Box
      flexDirection="column"
      alignSelf="flex-start"
      borderStyle="round"
      borderColor={theme.borderDim}
      paddingX={1}
      width={SIDEBAR_CONTENT}
      flexShrink={0}
      {...(height ? {height, overflow: 'hidden' as const} : {})}
    >
      {blocks.slice(0, contentRows)}
    </Box>
  );
}
