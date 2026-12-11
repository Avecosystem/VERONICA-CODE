import React from 'react';
import {Box, Text} from 'ink';
import spinners from 'cli-spinners';
import type {AgentRow} from '../types.js';
import {theme} from '../theme.js';

export interface PipelineBarProps {
  rows: AgentRow[];
  frame: number;
}

const SPINNER_FRAMES = spinners.dots.frames;

function glyph(status: AgentRow['status'], frame: number): React.ReactElement {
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
      return <Text color={theme.faint}>○</Text>;
    default:
      return <Text color={theme.faint}>○</Text>;
  }
}

/**
 * The pipeline as a single line: `Planner › Coder › Reviewer › Executor`.
 * The active stage spins, finished stages turn green and the rest stay dim.
 */
export function PipelineBar({rows, frame}: PipelineBarProps): React.ReactElement {
  return (
    <Box>
      {rows.map((row, index) => (
        <React.Fragment key={row.name}>
          {index > 0 ? <Text color={theme.border}> › </Text> : null}
          <Text>{glyph(row.status, frame)} </Text>
          <Text
            bold={row.status === 'active'}
            color={row.status === 'active' ? theme.orangeBright : row.status === 'done' ? theme.text : theme.faint}
          >
            {row.name}
          </Text>
          {row.elapsedMs > 0 ? (
            <Text color={theme.faint}> {(row.elapsedMs / 1000).toFixed(1)}s</Text>
          ) : null}
        </React.Fragment>
      ))}
    </Box>
  );
}
