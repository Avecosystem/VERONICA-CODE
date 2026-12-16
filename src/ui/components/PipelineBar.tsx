import React from 'react';
import {Box, Text} from 'ink';
import spinners from 'cli-spinners';
import type {AgentRow} from '../types.js';
import {theme} from '../theme.js';
import {fitText} from '../fit.js';

export interface PipelineBarProps {
  rows: AgentRow[];
  frame: number;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** Render only the stage line (no live activity line). */
  compact?: boolean;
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
 *
 * The second line is the live activity of the stage that is running: the last
 * thing the agent said or did. It is what makes the work of the agents
 * visible while the pipeline runs, without scrolling the transcript.
 *
 * On a narrow terminal the coloured line would not fit, so the stages are
 * listed as plain text instead — two rows either way.
 */
export function PipelineBar({rows, frame, width, compact = false}: PipelineBarProps): React.ReactElement {
  const plain = rows.map((row) => row.name).join(' › ');
  const decorated = rows.map((row) => row.name.length + 2).reduce((sum, size) => sum + size, 0) + 9;

  const active = rows.find((row) => row.status === 'active');
  const speaker = active ?? [...rows].reverse().find((row) => row.activity);
  const activity = speaker?.activity ?? '';
  const label = speaker?.name ?? '';

  const activityLine = (budget: number) => {
    if (!speaker || !activity) {
      return <Text color={theme.faint}>{fitText('idle — waiting for a task', budget)}</Text>;
    }
    return (
      <Box width="100%">
        <Text color={theme.orangeBright}>{label}</Text>
        <Text color={theme.border}> │ </Text>
        <Text color={theme.text}>{fitText(activity, Math.max(8, budget - label.length - 3))}</Text>
      </Box>
    );
  };

  if (width < decorated) {
    return (
      <Box flexDirection="column" width="100%">
        <Text color={theme.faint}>{fitText(plain, width)}</Text>
        {compact ? null : activityLine(width)}
      </Box>
    );
  }

  return (
    <Box flexDirection="column" width="100%">
      <Box width="100%">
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
      {compact ? null : activityLine(width)}
    </Box>
  );
}
