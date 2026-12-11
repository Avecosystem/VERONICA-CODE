import React from 'react';
import {Box, Text} from 'ink';
import {MODES, theme, type UiMode} from '../theme.js';

export interface PromptCardProps {
  value: string;
  cursor: number;
  busy: boolean;
  mode: UiMode;
  provider: string;
  model: string;
  apiStyle: string;
  placeholder: string;
  /** Set while the masked API key prompt is open. */
  secret?: {label: string; value: string};
}

/**
 * The input card. It carries the caret, the current mode, the provider and the
 * model, so the state of the next request is always visible without asking
 * for it.
 */
export function PromptCard({
  value,
  cursor,
  busy,
  mode,
  provider,
  model,
  apiStyle,
  placeholder,
  secret,
}: PromptCardProps): React.ReactElement {
  const position = Math.max(0, Math.min(cursor, value.length));
  const before = value.slice(0, position);
  const current = value.slice(position, position + 1) || ' ';
  const after = value.slice(position + 1);
  const modeLabel = MODES.find((entry) => entry.id === mode)?.label ?? mode;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.orange} paddingX={1}>
      {secret ? (
        <Box>
          <Text color={theme.orangeBright}>▌ </Text>
          <Text color={theme.muted}>{secret.label}</Text>
          <Text color={theme.text}>{'•'.repeat(secret.value.length) || '(type it here)'}</Text>
        </Box>
      ) : (
        <Box>
          <Text bold color={theme.orangeBright}>
            {busy ? '⋯' : '▌ '}
          </Text>
          {value.length === 0 ? <Text color={theme.faint}>{placeholder}</Text> : null}
          {value.length > 0 ? <Text>{before}</Text> : null}
          <Text inverse>{current}</Text>
          {value.length > 0 ? <Text>{after}</Text> : null}
        </Box>
      )}
      <Box>
        <Text bold color={theme.info}>
          {modeLabel}
        </Text>
        <Text color={theme.faint}> · </Text>
        <Text color={theme.text}>{provider}</Text>
        <Text color={theme.faint}> · </Text>
        <Text color={theme.text}>{model || 'no model set'}</Text>
        <Text color={theme.faint}> · </Text>
        <Text color={theme.warn}>{apiStyle}</Text>
      </Box>
    </Box>
  );
}
