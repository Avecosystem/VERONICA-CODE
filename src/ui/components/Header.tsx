import React from 'react';
import {Box, Text} from 'ink';
import {APP_NAME, APP_TAGLINE, theme} from '../theme.js';

export interface HeaderProps {
  provider: string;
  model: string;
  baseUrl: string;
  busy: boolean;
  phase: string;
}

export function Header({provider, model, baseUrl, busy, phase}: HeaderProps): React.ReactElement {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.orange} paddingX={1}>
      <Box>
        <Text bold color={theme.orangeBright}>
          {APP_NAME}
        </Text>
        <Text color={theme.orangeDim}> · {APP_TAGLINE}</Text>
      </Box>
      <Box>
        <Text color={theme.muted}>provider </Text>
        <Text color={theme.info}>{provider}</Text>
        <Text color={theme.muted}> · model </Text>
        <Text color={theme.info}>{model || 'not set'}</Text>
        <Text color={theme.muted}> · endpoint </Text>
        <Text color={theme.info}>{baseUrl || 'not set'}</Text>
      </Box>
      <Box>
        <Text color={theme.muted}>status </Text>
        {busy ? (
          <Text color={theme.warn}>
            {phase ? `${phase} working…` : 'working…'}
          </Text>
        ) : (
          <Text color={theme.success}>idle — describe a task below</Text>
        )}
      </Box>
    </Box>
  );
}
