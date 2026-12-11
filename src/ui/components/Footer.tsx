import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';

export interface FooterProps {
  hints: string;
  right: string;
}

export function Footer({hints, right}: FooterProps): React.ReactElement {
  return (
    <Box justifyContent="space-between">
      <Text color={theme.faint}>{hints}</Text>
      <Text color={theme.faint}>{right}</Text>
    </Box>
  );
}
