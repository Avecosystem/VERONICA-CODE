import React from 'react';
import {Box, Text} from 'ink';
import type {ApprovalRequest} from '../../agents/types.js';
import {theme} from '../theme.js';

export interface ApprovalModalProps {
  request: ApprovalRequest;
}

/**
 * The human gate. Nothing is written to disk and no command is started before
 * this dialog is answered.
 *
 * The dialog is purely presentational on purpose: the application shell owns
 * the single keyboard listener and routes y/n to this request, so the keys
 * cannot be lost in a race between two input subscriptions.
 */
export function ApprovalModal({request}: ApprovalModalProps): React.ReactElement {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.warn} paddingX={1}>
      <Text bold color={theme.warn}>
        APPROVAL REQUIRED · {request.kind === 'file' ? 'FILE CHANGE' : 'COMMAND'}
      </Text>
      <Text bold color={theme.text}>
        {request.title}
      </Text>
      {request.detail ? <Text color={theme.muted}>{request.detail}</Text> : null}
      {request.path ? <Text color={theme.info}>path: {request.path}</Text> : null}
      {request.command ? <Text color={theme.info}>command: {request.command}</Text> : null}
      {request.preview?.length ? (
        <Box flexDirection="column" marginTop={1}>
          {request.preview.map((line, index) => (
            <Text key={index} color={theme.muted}>
              │ {line}
            </Text>
          ))}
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
      </Box>
    </Box>
  );
}
