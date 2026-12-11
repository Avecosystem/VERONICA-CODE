import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';

export interface OutputPaneProps {
  lines: string[];
  offset: number;
  height: number;
}

export function OutputPane({lines, offset, height}: OutputPaneProps): React.ReactElement {
  const visible = Math.max(1, height);
  const end = Math.max(0, lines.length - offset);
  const start = Math.max(0, end - visible);
  const slice = lines.slice(start, end);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1} flexGrow={1}>
      <Text color={theme.muted}>CODE / LOG OUTPUT</Text>
      {slice.length === 0 ? (
        <Text color={theme.muted}>Waiting for output…</Text>
      ) : (
        slice.map((line, index) => (
          <Text key={`${start + index}-${line.slice(0, 12)}`} color={line.startsWith('ERROR') ? theme.error : theme.text}>
            {line}
          </Text>
        ))
      )}
      {offset > 0 ? <Text color={theme.warn}>— scrolled up ({offset} lines hidden) · PageDown to follow</Text> : null}
    </Box>
  );
}
