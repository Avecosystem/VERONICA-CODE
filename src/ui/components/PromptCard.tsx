import React from 'react';
import os from 'node:os';
import path from 'node:path';
import {Box, Text} from 'ink';
import {MODES, theme, type UiMode} from '../theme.js';
import {fitText, windowAround} from '../fit.js';

export interface PromptCardProps {
  value: string;
  cursor: number;
  busy: boolean;
  mode: UiMode;
  /** The real name of the API in use, e.g. "OpenRouter". */
  providerName: string;
  /** The model that is actually sent to the API. */
  model: string;
  /** The folder the task will touch. */
  workspace: string;
  placeholder: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** Set while the masked API key prompt is open. */
  secret?: {label: string; value: string};
  /**
   * The question the Planner is waiting for.
   *
   * When it is set, the second row of the card shows the question instead of
   * the status line: the answer is typed into the input above it.
   */
  question?: string;
}

/**
 * The input card.
 *
 * It carries the caret, the current mode, the provider and the model, so the
 * state of the next request is always visible without asking for it. The
 * orange bar on the left marks the input as the only thing that is live.
 *
 * The input never wraps: a long text scrolls sideways and keeps the caret in
 * sight, so the card stays exactly two rows tall.
 */
export function PromptCard({
  value,
  cursor,
  busy,
  mode,
  providerName,
  model,
  workspace,
  placeholder,
  width,
  secret,
  question,
}: PromptCardProps): React.ReactElement {
  const position = Math.max(0, Math.min(cursor, value.length));
  const modeLabel = MODES.find((entry) => entry.id === mode)?.label ?? mode;

  // The accent bar, the padding and the prompt marker take four columns.
  const content = Math.max(8, width - 3);
  const textWidth = Math.max(4, content - 2);

  const windowed = windowAround(value, position, textWidth);
  const cursorInWindow = Math.min(position, windowed.length);
  const before = windowed.slice(0, cursorInWindow);
  const current = windowed.slice(cursorInWindow, cursorInWindow + 1) || ' ';
  const after = windowed.slice(cursorInWindow + 1);

  // The card shows the real API and the model that is actually sent to it —
  // not the wire format, which is an internal detail. The workspace is part of
  // the line, because the user must know which folder a task will touch.
  const folderWidth = Math.max(6, Math.floor(content / 3));
  const home = os.homedir();
  const displayWorkspace =
    workspace === home
      ? '~'
      : workspace.startsWith(`${home}${path.sep}`)
        ? `~${workspace.slice(home.length)}`
        : workspace;
  const folder =
    displayWorkspace.length <= folderWidth
      ? displayWorkspace
      : `…/${displayWorkspace.split(/[\\/]/).filter(Boolean).slice(-2).join('/')}`;

  return (
    <Box flexDirection="row" width="100%">
      <Box width={1} backgroundColor={theme.orange} flexShrink={0} />
      <Box flexDirection="column" flexGrow={1} backgroundColor={theme.surface} paddingX={1} overflow="hidden">
        {secret ? (
          <Box>
            <Text bold color={theme.orangeBright}>
              ❯{' '}
            </Text>
            <Text color={theme.muted}>{fitText(secret.label, Math.max(4, content - 2))}</Text>
            <Text color={theme.text}>{'•'.repeat(secret.value.length) || '(type it here)'}</Text>
          </Box>
        ) : (
          <Box>
            <Text bold color={theme.orangeBright}>
              {busy ? '⋯' : '❯'}{' '}
            </Text>
            {value.length === 0 ? <Text color={theme.faint}>{fitText(placeholder, textWidth)}</Text> : null}
            {value.length > 0 ? <Text>{before}</Text> : null}
            <Text inverse>{current}</Text>
            {value.length > 0 ? <Text>{after}</Text> : null}
          </Box>
        )}
        <Box>
          {question ? (
            <>
              <Text bold color={theme.orangeBright}>
                ?{' '}
              </Text>
              <Text color={theme.text}>{fitText(question, Math.max(8, content - 2))}</Text>
            </>
          ) : (
            <>
              <Text bold color={theme.info}>
                {modeLabel}
              </Text>
              <Text color={theme.faint}> · </Text>
              <Text color={theme.orangeBright}>{fitText(folder, folderWidth)}</Text>
              <Text color={theme.faint}> · </Text>
              <Text color={theme.text}>
                {fitText(
                  `${model || 'no model set'} · ${providerName}`,
                  Math.max(4, content - modeLabel.length - Math.min(folder.length, folderWidth) - 9),
                )}
              </Text>
            </>
          )}
        </Box>
      </Box>
    </Box>
  );
}
