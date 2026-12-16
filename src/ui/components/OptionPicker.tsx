import React from 'react';
import {Box, Text} from 'ink';
import type {ChoiceRequest} from '../../agents/types.js';
import {theme} from '../theme.js';
import {fitText} from '../fit.js';

export interface OptionPickerProps {
  request: ChoiceRequest;
  /** Index of the selected option — the first one is pre-selected. */
  selected: number;
  /** Terminal width, so nothing wraps. */
  width: number;
  /** How many rows the picker may use. */
  height: number;
}

/**
 * The exact number of terminal rows the option picker needs.
 *
 * Every option takes two rows (the label and what it means), so the picker
 * keeps the same height while the user moves through it — the screen does not
 * jump around under the cursor.
 */
export function optionPickerRows(request: ChoiceRequest, maxVisible: number): number {
  const visible = Math.max(1, Math.min(request.options.length, maxVisible));
  let rows = 2; // the round border, top and bottom
  rows += 1; // the header line
  rows += 1; // the title
  if (request.detail) rows += 1;
  rows += visible * 2; // label + explanation per option
  rows += 1; // the key hints
  return rows;
}

/** The rows the picker needs for everything except the options. */
function chromeRows(request: ChoiceRequest): number {
  return 2 + 1 + 1 + (request.detail ? 1 : 0) + 1;
}

/**
 * How many options fit into the rows the picker was given.
 *
 * The screen decides how much room is left, so the picker never overflows
 * and never covers the approval dialog.
 */
export function optionPickerVisible(request: ChoiceRequest, height: number): number {
  const room = Math.max(2, Math.floor(height) - chromeRows(request));
  return Math.max(1, Math.min(request.options.length, Math.floor(room / 2)));
}

/**
 * The path picker.
 *
 * When the agents find several sensible ways to do the job, they do not pick
 * one silently: they hand the options over and the user chooses. The first
 * option is pre-selected, so pressing enter accepts the recommended path, and
 * the arrow keys move to any other one.
 */
export function OptionPicker({
  request,
  selected,
  width,
  height,
}: OptionPickerProps): React.ReactElement {
  const inner = Math.max(20, width - 6);
  const options = request.options;
  const visible = optionPickerVisible(request, height);

  // Keep the selected option inside the visible window.
  let start = 0;
  if (selected >= visible) start = selected - visible + 1;
  if (start > options.length - visible) start = Math.max(0, options.length - visible);
  const shown = options.slice(start, start + visible);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.orange} paddingX={1} flexShrink={0}>
      <Box>
        <Text color={theme.orangeBright}>◆ </Text>
        <Text bold color={theme.orangeBright}>
          CHOOSE ONE
        </Text>
        <Text color={theme.faint}> · {options.length} option(s)</Text>
      </Box>
      <Text bold color={theme.text}>
        {fitText(request.title, inner)}
      </Text>
      {request.detail ? <Text color={theme.muted}>{fitText(request.detail, inner)}</Text> : null}
      {shown.map((option, index) => {
        const absolute = start + index;
        const isSelected = absolute === selected;
        const number = `${absolute + 1}.`;
        return (
          <Box key={`${absolute}-${option.label}`} flexDirection="column">
            <Box>
              <Text color={isSelected ? theme.orangeBright : theme.faint}>{isSelected ? '▸ ' : '  '}</Text>
              <Text color={isSelected ? theme.orangeBright : theme.faint}>{number.padEnd(3, ' ')}</Text>
              <Text bold={isSelected} color={isSelected ? theme.orangeBright : theme.text}>
                {fitText(option.label, inner - 6)}
              </Text>
            </Box>
            <Text color={theme.faint}>{fitText(option.detail ?? '', inner - 6)}</Text>
          </Box>
        );
      })}
      <Box>
        <Text color={theme.info}>↑↓</Text>
        <Text color={theme.faint}> move · </Text>
        <Text color={theme.info}>enter</Text>
        <Text color={theme.faint}> choose · </Text>
        <Text color={theme.info}>1-9</Text>
        <Text color={theme.faint}> pick · </Text>
        <Text color={theme.info}>esc</Text>
        <Text color={theme.faint}> cancel</Text>
      </Box>
    </Box>
  );
}
