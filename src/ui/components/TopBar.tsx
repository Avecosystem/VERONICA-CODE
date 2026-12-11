import React from 'react';
import {Box, Text} from 'ink';
import {APP_NAME, theme} from '../theme.js';

export interface TopBarProps {
  version: string;
  mode: string;
  status: 'idle' | 'working' | 'error';
  phase?: string;
  workspace: string;
}

function shortPath(value: string, max = 42): string {
  if (value.length <= max) return value;
  return `…${value.slice(value.length - max + 1)}`;
}

export function TopBar({version, mode, status, phase, workspace}: TopBarProps): React.ReactElement {
  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Box>
          <Text bold color={theme.orangeBright}>
            {APP_NAME}
          </Text>
          <Text color={theme.faint}> v{version}</Text>
          <Text color={theme.border}> │ </Text>
          <Text color={theme.muted}>{mode}</Text>
        </Box>
        <Box>
          {status === 'working' ? (
            <>
              <Text color={theme.warn}>● </Text>
              <Text color={theme.warn}>{phase ? `${phase} working…` : 'working…'}</Text>
            </>
          ) : status === 'error' ? (
            <>
              <Text color={theme.error}>● </Text>
              <Text color={theme.error}>error</Text>
            </>
          ) : (
            <>
              <Text color={theme.success}>● </Text>
              <Text color={theme.muted}>idle</Text>
            </>
          )}
        </Box>
      </Box>
      <Box justifyContent="space-between">
        <Text color={theme.faint}>{shortPath(workspace)}</Text>
        <Text color={theme.faint}>{shortPath(process.platform === 'win32' ? 'windows' : process.platform, 20)}</Text>
      </Box>
    </Box>
  );
}
