import React from 'react';
import {Box, Text} from 'ink';
import {LOGO_GRADIENT, gradientColors, renderLogo} from '../logo.js';

export interface LogoProps {
  text: string;
  /** Terminal width, used when the wordmark is centred. */
  width?: number;
  /** First colour of the ramp. */
  from?: string;
  /** Last colour of the ramp. */
  to?: string;
  align?: 'left' | 'center';
}

/**
 * The wordmark.
 *
 * Every character of the block art gets its own colour, taken from a ramp
 * between the two brand colours, so the name fades from orange to rose across
 * the word — the same trick the big banners of other coding CLIs use.
 */
export function Logo({
  text,
  width,
  from = LOGO_GRADIENT[0],
  to = LOGO_GRADIENT[1],
  align = 'left',
}: LogoProps): React.ReactElement {
  const rows = renderLogo(text);
  const longest = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const colors = gradientColors(Math.max(1, longest), from, to);

  return (
    <Box
      flexDirection="column"
      width={width}
      alignItems={align === 'center' ? 'center' : 'flex-start'}
    >
      {rows.map((row, rowIndex) => (
        <Text key={rowIndex}>
          {[...row].map((character, index) => (
            <Text key={index} color={colors[index] ?? colors[colors.length - 1]}>
              {character}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}
