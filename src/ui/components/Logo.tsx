import React from 'react';
import {Box, Text} from 'ink';
import {LOGO_GRADIENT, gradientColors, rainbowColors, renderLogo} from '../logo.js';
import {theme} from '../theme.js';

export interface LogoProps {
  text: string;
  /** Terminal width, used when the wordmark is centred. */
  width?: number;
  /** First colour of the brand ramp. */
  from?: string;
  /** Last colour of the brand ramp. */
  to?: string;
  /**
   * Which ramp the wordmark uses.
   *
   * `rainbow` walks through the whole spectrum — one hue per column of the
   * block art — and is what the startup banner shows. `brand` fades from the
   * orange of the header to a warm rose.
   */
  palette?: 'rainbow' | 'brand';
  align?: 'left' | 'center';
}

/**
 * The wordmark.
 *
 * Every character of the block art gets its own colour, taken from a ramp, so
 * the name changes colour across the word — the same trick the big banners of
 * other coding CLIs use.
 */
export function Logo({
  text,
  width,
  from = LOGO_GRADIENT[0],
  to = LOGO_GRADIENT[1],
  palette = 'rainbow',
  align = 'left',
}: LogoProps): React.ReactElement {
  const rows = renderLogo(text);
  // Every row of the block art has the same number of columns, so the ramp is
  // built once and every character of every row picks its colour from it.
  const totalCharacters = rows[0]?.length ?? 0;
  const colors =
    palette === 'rainbow'
      ? rainbowColors(Math.max(1, totalCharacters))
      : gradientColors(totalCharacters, from, to);

  return (
    <Box
      flexDirection="column"
      width={width}
      alignItems={align === 'center' ? 'center' : 'flex-start'}
    >
      {rows.map((row, rowIndex) => (
        <Text key={rowIndex}>
          {[...row].map((character, index) => (
            <Text key={index} color={colors[index] ?? colors[colors.length - 1] ?? theme.text}>
              {character}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}
