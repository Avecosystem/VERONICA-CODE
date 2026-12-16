import React from 'react';
import {Box, Text} from 'ink';
import type {TranscriptLine} from '../transcript.js';
import {lineRowCount, prefixWidth, usableWidth, wrapLine} from '../transcript.js';
import {theme} from '../theme.js';

export interface OutputPaneProps {
  /** The flattened transcript. */
  lines: readonly TranscriptLine[];
  /** The index of the first line that is shown. */
  top: number;
  /** How many rows the pane may use. */
  height: number;
  /** Terminal width, used to measure how many rows a line needs. */
  width: number;
  /** True when the view is not following the newest line. */
  scrolled: boolean;
}

/**
 * The conversation transcript. Every line is tagged with its origin, so the
 * user can always tell an agent answer from a tool result or an error.
 *
 * The pane never grows past the height it was given: the rows are measured
 * from the window that starts at `top`, so the bottom of the conversation (the
 * part the user is looking at) always stays visible and the prompt card below
 * it is never pushed off the screen. A line that is wider than the pane shows
 * its end, because that is where the result of the work is.
 *
 * When the user has scrolled up, one row is reserved for the hint that says
 * how to get back to the newest line — without that reservation the hint is
 * the first thing the terminal clips.
 */
export function OutputPane({lines, top, height, width, scrolled}: OutputPaneProps): React.ReactElement {
  const visible = Math.max(1, height);
  const usable = usableWidth(width);
  // The hint needs a row of its own, otherwise it is clipped away.
  const budget = Math.max(1, visible - (scrolled ? 1 : 0));

  const chosen: TranscriptLine[] = [];
  let used = 0;
  for (let index = Math.max(0, top); index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) break;
    const rows = lineRowCount(line, usable);
    if (used + rows > budget) break;
    used += rows;
    chosen.push(line);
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
        chosen.map((line, index) =>
          wrapLine(line, usable).map((row, rowIndex) => (
            <Box key={`${index}-${rowIndex}-${line.text.slice(0, 12)}`}>
              {rowIndex === 0 ? (
                <>
                  <Text color={line.style.colour}>{line.style.bar} </Text>
                  {line.label ? (
                    <Text color={line.style.colour} bold>
                      {line.label.padEnd(9, ' ')}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text>{' '.repeat(prefixWidth(line))}</Text>
              )}
              <Text color={line.style.colour}>{row}</Text>
            </Box>
          )),
        )
      )}
      {scrolled ? (
        <Text color={theme.warn}>
          {top > 0
            ? `— scrolled up (${top} line(s) hidden) · ↓ or pagedown to follow`
            : '— at the top of the conversation · ↓ or pagedown to follow'}
        </Text>
      ) : null}
    </Box>
  );
}

export {prefixWidth};
