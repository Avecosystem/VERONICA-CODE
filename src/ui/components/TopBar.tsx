import React from 'react';
import {Box, Text} from 'ink';
import {APP_NAME, theme} from '../theme.js';
import {fitText} from '../fit.js';

export interface TopBarProps {
  version: string;
  mode: string;
  status: 'idle' | 'working' | 'error';
  phase?: string;
  workspace: string;
  /** The real name of the API in use, e.g. "OpenRouter". */
  providerName: string;
  model: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** Render one line when the terminal is short. */
  compact?: boolean;
}

function shortPath(value: string, max = 42): string {
  if (value.length <= max) return value;
  return `…${value.slice(value.length - max + 1)}`;
}

/**
 * The header: the name of the tool, the mode, the live status and what the
 * session is pointed at. Everything else lives further down, so the header
 * stays one glance away from the top of the screen.
 *
 * Both lines are cut to the width of the terminal, so the header never grows
 * a third row and pushes the rest of the layout down.
 */
export function TopBar({
  version,
  mode,
  status,
  phase,
  workspace,
  providerName,
  model,
  width,
  compact = false,
}: TopBarProps): React.ReactElement {
  const statusText =
    status === 'working'
      ? `${phase ? `${phase} working…` : 'working…'}`
      : status === 'error'
        ? 'error'
        : 'idle';

  const title = `▌ ${APP_NAME.toUpperCase()} │ ${mode}`;
  const titleBudget = Math.max(8, width - statusText.length - 4);
  const pathBudget = Math.min(42, Math.max(8, Math.floor(width * 0.4)));
  const path = shortPath(workspace, pathBudget);
  const detail = `${providerName} · ${model || 'no model set'}`;
  const detailBudget = Math.max(8, width - path.length - 3);

  return (
    <Box flexDirection="column" width="100%">
      <Box justifyContent="space-between" width="100%">
        <Box>
          <Text bold color={theme.orange}>
            {fitText(title, titleBudget)}
          </Text>
        </Box>
        <Box flexShrink={0}>
          {status === 'working' ? (
            <>
              <Text color={theme.warn}>● </Text>
              <Text color={theme.warn}>{statusText}</Text>
            </>
          ) : status === 'error' ? (
            <>
              <Text color={theme.error}>● </Text>
              <Text color={theme.error}>{statusText}</Text>
            </>
          ) : (
            <>
              <Text color={theme.success}>● </Text>
              <Text color={theme.muted}>{statusText}</Text>
            </>
          )}
        </Box>
      </Box>
      {compact ? null : (
        <Box justifyContent="space-between" width="100%">
          <Text color={theme.faint}>{fitText(detail, detailBudget)}</Text>
          <Text color={theme.faint}>{path}</Text>
        </Box>
      )}
    </Box>
  );
}
