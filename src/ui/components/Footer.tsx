import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';
import {fitText} from '../fit.js';

export interface FooterProps {
  /** Shown on the left, usually the workspace. */
  left: string;
  /** Shown on the right, usually the version. */
  right: string;
  /** The terminal width, so nothing wraps. */
  width: number;
}

/**
 * The bottom line: where the session is and which build is running.
 *
 * The path gives way when the terminal is narrow — the version is the part
 * that must always be readable.
 */
export function Footer({left, right, width}: FooterProps): React.ReactElement {
  const budget = Math.max(4, width - right.length - 2);
  return (
    <Box justifyContent="space-between" width="100%">
      <Text color={theme.faint}>{fitText(left, budget)}</Text>
      <Text color={theme.faint}>{right}</Text>
    </Box>
  );
}

export interface HintsProps {
  hints: string;
  /** The terminal width, so nothing wraps. */
  width: number;
}

/**
 * The keyboard hints under the input. They are right-aligned, so they sit
 * next to the prompt card and never steal the width of the conversation.
 */
export function Hints({hints, width}: HintsProps): React.ReactElement {
  return (
    <Box justifyContent="flex-end" width="100%">
      <Text color={theme.faint}>{fitText(hints, width)}</Text>
    </Box>
  );
}
