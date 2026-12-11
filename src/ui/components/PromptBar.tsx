import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';

export interface PromptBarProps {
  value: string;
  cursor: number;
  busy: boolean;
  hint: string;
}

/** A single-line text field with a visible caret. */
export function PromptBar({value, cursor, busy, hint}: PromptBarProps): React.ReactElement {
  const position = Math.max(0, Math.min(cursor, value.length));
  const before = value.slice(0, position);
  const current = value.slice(position, position + 1) || ' ';
  const after = value.slice(position + 1);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.orange} paddingX={1}>
      <Box>
        <Text bold color={theme.orangeBright}>
          {busy ? '⋯' : '›'}
        </Text>
        <Text>{before}</Text>
        <Text inverse>{current}</Text>
        <Text>{after}</Text>
      </Box>
      <Text color={theme.muted}>{hint}</Text>
    </Box>
  );
}
