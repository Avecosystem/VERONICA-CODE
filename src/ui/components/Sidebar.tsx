import React from 'react';
import path from 'node:path';
import {Box, Text} from 'ink';
import type {AgentRow} from '../types.js';
import type {FileChange} from '../../agents/types.js';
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
  /** Rows reserved for the sidebar (the same band as the transcript). */
  height?: number;
}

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
 * even while the approval dialog is open.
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
  height,
}: SidebarProps): React.ReactElement {
  const estimatedTokens = Math.round(transcriptChars / 4);
  return (
    <Box
      flexDirection="column"
      alignSelf="flex-start"
      borderStyle="round"
      borderColor={theme.borderDim}
      paddingX={1}
      width={28}
      flexShrink={0}
      {...(height ? {height, overflow: 'hidden' as const} : {})}
    >
      <Text color={theme.faint}>SESSION</Text>
      <Text color={theme.text}>
        {mode}
        <Text color={theme.faint}> · {task ? task.slice(0, 18) : 'no task yet'}</Text>
      </Text>

      <Text color={theme.faint}>PIPELINE</Text>
      {rows.map((entry) => {
        const {glyph, colour} = row(entry.status);
        return (
          <Box key={entry.name}>
            <Text color={colour}>{glyph} </Text>
            <Text color={entry.status === 'active' ? theme.text : theme.faint}>{entry.name.padEnd(9, ' ')}</Text>
            <Text color={theme.faint}>{entry.elapsedMs > 0 ? `${(entry.elapsedMs / 1000).toFixed(1)}s` : ''}</Text>
          </Box>
        );
      })}

      <Text color={theme.faint}>CONTEXT</Text>
      <Text color={theme.text}>
        {estimatedTokens.toLocaleString()} est. tokens
        <Text color={theme.faint}> · {approvals > 0 ? `${approvals} approval(s)` : 'none'}</Text>
      </Text>

      <Text color={theme.faint}>FILES</Text>
      {files.length === 0 ? (
        <Text color={theme.faint}>none yet</Text>
      ) : (
        files.slice(-3).map((file) => (
          <Box key={`${file.status}-${file.path}`}>
            <Text color={file.status === 'created' ? theme.success : theme.info}>
              {file.status === 'created' ? '+' : '~'}{' '}
            </Text>
            <Text color={theme.text}>{path.basename(file.path).slice(0, 22)}</Text>
          </Box>
        ))
      )}

      <Text color={theme.faint}>PROVIDER</Text>
      <Text color={theme.text}>
        {provider}
        <Text color={theme.faint}> · {model || 'no model'}</Text>
      </Text>
      <Text color={theme.faint}>{endpoint.replace(/^https?:\/\//, '').slice(0, 24)}</Text>
    </Box>
  );
}
