import React from 'react';
import {Box, Text} from 'ink';
import spinners from 'cli-spinners';
import type {AgentName, AgentStatus} from '../../agents/types.js';
import {theme} from '../theme.js';

export interface AgentRow {
  name: AgentName;
  status: AgentStatus;
  detail: string;
  elapsedMs: number;
}

export interface AgentStreamProps {
  rows: AgentRow[];
  frame: number;
  latest?: string;
}

const SPINNER_FRAMES = spinners.dots.frames;
function glyph(status: AgentStatus, frame: number): React.ReactElement {
  switch (status) {
    case 'active':
      return <Text color={theme.orangeBright}>{SPINNER_FRAMES[frame % SPINNER_FRAMES.length]}</Text>;
    case 'done':
      return <Text color={theme.success}>●</Text>;
    case 'failed':
      return <Text color={theme.error}>✖</Text>;
    case 'blocked':
      return <Text color={theme.warn}>▲</Text>;
    case 'skipped':
      return <Text color={theme.muted}>○</Text>;
    default:
      return <Text color={theme.muted}>○</Text>;
  }
}

function statusText(status: AgentStatus): string {
  switch (status) {
    case 'active':
      return 'active';
    case 'done':
      return 'done';
    case 'failed':
      return 'failed';
    case 'blocked':
      return 'needs approval';
    case 'skipped':
      return 'skipped';
    default:
      return 'waiting';
  }
}

export function AgentStream({rows, frame, latest}: AgentStreamProps): React.ReactElement {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1}>
      <Text color={theme.muted}>LIVE AGENT ACTIVITY</Text>
      {rows.map((row) => (
        <Box key={row.name}>
          <Text>{glyph(row.status, frame)} </Text>
          <Text bold color={row.status === 'active' ? theme.orangeBright : theme.text}>
            {row.name.padEnd(9, ' ')}
          </Text>
          <Text color={statusColour(row.status)}>{statusText(row.status).padEnd(14, ' ')}</Text>
          <Text color={theme.muted}>
            {row.elapsedMs > 0 ? `${(row.elapsedMs / 1000).toFixed(1)}s ` : ''}
            {row.detail}
          </Text>
        </Box>
      ))}
      {latest ? (
        <Box>
          <Text color={theme.orangeDim}>│ </Text>
          <Text color={theme.muted}>{latest.length > 120 ? `${latest.slice(0, 120)}…` : latest}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

function statusColour(status: AgentStatus): string {
  switch (status) {
    case 'active':
      return theme.orangeBright;
    case 'done':
      return theme.success;
    case 'failed':
      return theme.error;
    case 'blocked':
      return theme.warn;
    default:
      return theme.muted;
  }
}
