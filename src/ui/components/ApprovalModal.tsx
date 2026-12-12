import React from 'react';
import {Box, Text} from 'ink';
import type {ApprovalRequest} from '../../agents/types.js';
import {theme} from '../theme.js';

export interface ApprovalModalProps {
  request: ApprovalRequest;
  /** How many preview lines to show. The shell lowers it on short terminals. */
  maxPreview?: number;
}

/** How many preview lines the dialog shows before it truncates. */
export const APPROVAL_PREVIEW_LIMIT = 5;

/**
 * The exact number of terminal rows the dialog needs.
 *
 * The application shell uses this to reserve space for the gate, so the
 * transcript is shortened instead of pushing the dialog off the screen. A
 * safety prompt that the user cannot see is a broken safety prompt.
 */
export function approvalModalRows(request: ApprovalRequest, maxPreview = APPROVAL_PREVIEW_LIMIT): number {
  let rows = 2; // the round border, top and bottom
  rows += 1; // the header line
  rows += 1; // the title
  if (request.detail) rows += 1;
  if (request.path) rows += 1;
  if (request.command) rows += 1;
  const preview = Math.min(request.preview?.length ?? 0, Math.max(0, maxPreview));
  if (preview > 0) rows += 1 + preview; // the blank line plus the preview
  rows += 2; // the blank line plus the key hints
  return rows;
}

/**
 * The human gate. Nothing is written to disk and no command is started before
 * this dialog is answered.
 *
 * The dialog is purely presentational on purpose: the application shell owns
 * the single keyboard listener and routes y/n to this request, so the keys
 * cannot be lost in a race between two input subscriptions.
 */
export function ApprovalModal({request, maxPreview = APPROVAL_PREVIEW_LIMIT}: ApprovalModalProps): React.ReactElement {
  const preview = (request.preview ?? []).slice(0, Math.max(0, maxPreview));
  const hidden = (request.preview?.length ?? 0) - preview.length;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.warn} paddingX={1} flexShrink={0}>
      <Box>
        <Text color={theme.warn}>▲ </Text>
        <Text bold color={theme.warn}>
          APPROVAL REQUIRED · {request.kind === 'file' ? 'FILE CHANGE' : 'COMMAND'}
        </Text>
      </Box>
      <Text bold color={theme.text}>
        {request.title}
      </Text>
      {request.detail ? <Text color={theme.muted}>{request.detail}</Text> : null}
      {request.path ? <Text color={theme.info}>path: {request.path}</Text> : null}
      {request.command ? <Text color={theme.info}>command: {request.command}</Text> : null}
      {preview.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          {preview.map((line, index) => (
            <Text key={index} color={theme.faint}>
              │ {line}
            </Text>
          ))}
          {hidden > 0 ? <Text color={theme.faint}>│ … {hidden} more line(s)</Text> : null}
        </Box>
      ) : null}
      <Box marginTop={1}>
        <Text color={theme.success} bold>
          [y]
        </Text>
        <Text color={theme.text}> approve </Text>
        <Text color={theme.error} bold>
          [n]
        </Text>
        <Text color={theme.text}> deny</Text>
        <Text color={theme.faint}> · Esc denies</Text>
      </Box>
    </Box>
  );
}
