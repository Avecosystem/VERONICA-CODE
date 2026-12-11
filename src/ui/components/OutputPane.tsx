import React from 'react';
import {Box, Text} from 'ink';
import type {EntryKind, TranscriptEntry} from '../types.js';
import {theme} from '../theme.js';

export interface OutputPaneProps {
  entries: TranscriptEntry[];
  offset: number;
  height: number;
  /** Terminal width, used to estimate how many rows an entry needs. */
  width: number;
}

interface Style {
  bar: string;
  label: string;
  colour: string;
}

const STYLES: Record<EntryKind, Style> = {
  user: {bar: '▌', label: 'you', colour: theme.orangeBright},
  agent: {bar: '│', label: '', colour: theme.text},
  system: {bar: '·', label: '', colour: theme.faint},
  tool: {bar: '│', label: 'tool', colour: theme.faint},
  error: {bar: '✖', label: '', colour: theme.error},
  success: {bar: '✓', label: '', colour: theme.success},
  approval: {bar: '▲', label: '', colour: theme.warn},
  result: {bar: '✓', label: '', colour: theme.info},
};

/**
 * The conversation transcript. Every line is tagged with its origin, so the
 * user can always tell an agent answer from a tool result or an error.
 *
 * The pane never grows past the height it was given: the rows are measured
 * from the newest entry backwards, so the bottom of the conversation (the part
 * the user is looking at) always stays visible and the prompt card below it
 * is never pushed off the screen.
 */
export function OutputPane({entries, offset, height, width}: OutputPaneProps): React.ReactElement {
  const visible = Math.max(1, height);
  const usable = Math.max(24, width - 6);

  const rowsFor = (entry: TranscriptEntry): number => {
    const prefix = 2 + (entry.label ? entry.label.padEnd(9, ' ').length : 0);
    return Math.max(1, Math.ceil((prefix + entry.text.length) / usable));
  };

  // Walk backwards from the newest entry and keep what fits.
  const lastIndex = entries.length - 1 - offset;
  const chosen: TranscriptEntry[] = [];
  let used = 0;
  for (let index = lastIndex; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry) break;
    const rows = rowsFor(entry);
    if (used + rows > visible) break;
    used += rows;
    chosen.unshift(entry);
  }

  return (
    <Box flexDirection="column" height={visible} overflow="hidden" flexShrink={1}>
      {chosen.length === 0 ? (
        <Box flexDirection="column">
          <Text color={theme.text}>Veronica Code is ready.</Text>
          <Text color={theme.faint}>Planner → Coder → Reviewer → Executor. Every file and command waits for your approval.</Text>
          <Box flexDirection="column" marginTop={1}>
            <Text>
              <Text color={theme.info}>Build</Text>
              <Text color={theme.faint}>  full pipeline — plan, code, review, run the tests</Text>
            </Text>
            <Text>
              <Text color={theme.info}>Ask</Text>
              <Text color={theme.faint}>    answer only — nothing is written or run</Text>
            </Text>
            <Text>
              <Text color={theme.info}>Plan</Text>
              <Text color={theme.faint}>   a plan only — nothing is written or run</Text>
            </Text>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text color={theme.faint}>Try: “add a test for the config loader”</Text>
            <Text color={theme.faint}>/ for the command palette · shift+tab switches the mode</Text>
          </Box>
        </Box>
      ) : (
        chosen.map((entry) => {
          const style = STYLES[entry.kind];
          return (
            <Box key={entry.id}>
              <Text color={style.colour}>{style.bar} </Text>
              {entry.label ? (
                <Text color={style.colour} bold>
                  {entry.label.padEnd(9, ' ')}
                </Text>
              ) : null}
              <Text color={style.colour}>{entry.text}</Text>
            </Box>
          );
        })
      )}
      {offset > 0 ? <Text color={theme.warn}>— scrolled up ({offset} lines hidden) · PageDown to follow</Text> : null}
    </Box>
  );
}
