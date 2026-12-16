import React from 'react';
import {Box, Text} from 'ink';
import {CLOUD_COLORS, cloudRows} from '../cloud.js';

export interface CloudMarkProps {
  /** How many columns of the mark to draw. */
  width?: number;
  /** How many rows of the mark to draw. */
  height?: number;
}

/**
 * The cloud at the top of the welcome screen.
 *
 * The art is rendered one row per `<Text>`, each with its own colour, so the
 * mark fades from sky blue to violet without a gradient library. The rows are
 * already cut to the requested width, so the mark can never wrap.
 */
export function CloudMark({width, height}: CloudMarkProps): React.ReactElement {
  const rows = cloudRows(width, height);
  return (
    <Box flexDirection="column">
      {rows.map((row, index) => (
        <Text key={index} color={CLOUD_COLORS[index] ?? CLOUD_COLORS[0]}>
          {row.replace(/#/g, '█')}
        </Text>
      ))}
    </Box>
  );
}
