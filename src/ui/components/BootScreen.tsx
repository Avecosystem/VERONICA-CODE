import React from 'react';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {LOGO_HEIGHT, logoWidth} from '../logo.js';
import {fitText} from '../fit.js';
import {Logo} from './Logo.js';

export interface BootScreenProps {
  version: string;
  /** Terminal columns. */
  width: number;
  /** Terminal rows. */
  height: number;
  /** A short line under the wordmark, e.g. the API that is configured. */
  status?: string;
}

/** The width the one-line wordmark needs. */
const WIDE_WIDTH = 76;
/** The width the stacked wordmark needs — "VERONICA" is 47 columns wide. */
const MEDIUM_WIDTH = 48;

/**
 * The startup banner.
 *
 * The user asked for the big, colourful wordmark to come back when `veronica`
 * starts, so the very first thing on the screen is the rainbow "VERONICA
 * CODE" block art, centred in the terminal, with the tagline and the version
 * under it. It is replaced by the normal interface as soon as the application
 * is ready.
 *
 * The banner adapts to the terminal: one line on a wide screen, two stacked
 * words on a medium one and a coloured name on a narrow one.
 */
export function BootScreen({version, width, height, status}: BootScreenProps): React.ReactElement {
  const wide = width >= WIDE_WIDTH;
  const medium = width >= MEDIUM_WIDTH;
  const showStatus = Boolean(status) && height >= 8 && status!.length + 4 <= width;

  return (
    <Box
      flexDirection="column"
      width={width}
      height={height}
      alignItems="center"
      justifyContent="center"
      overflow="hidden"
    >
      {wide ? <Logo text="VERONICA CODE" align="center" /> : null}
      {medium && !wide ? (
        <Box flexDirection="column" alignItems="center">
          <Logo text="VERONICA" align="center" />
          <Box height={1} />
          <Logo text="CODE" align="center" />
        </Box>
      ) : null}
      {!medium ? (
        <Box>
          <Text bold color={theme.orangeBright}>
            VERONICA CODE
          </Text>
          <Text color={theme.faint}> v{version}</Text>
        </Box>
      ) : null}
      {height >= LOGO_HEIGHT + 2 ? (
        <Box marginTop={1}>
          <Text color={theme.faint}>{fitText(APP_CREDIT, Math.max(8, width - 4))}</Text>
        </Box>
      ) : null}
      {height >= LOGO_HEIGHT + 4 ? (
        <Box marginTop={1}>
          <Text color={theme.muted}>{fitText(APP_TAGLINE, Math.max(8, width - 4))}</Text>
        </Box>
      ) : null}
      {showStatus ? (
        <Box marginTop={1}>
          <Text color={theme.faint}>{fitText(status!, Math.max(8, width - 4))}</Text>
        </Box>
      ) : null}
      {height >= LOGO_HEIGHT + 6 ? (
        <Box marginTop={1}>
          <Text color={theme.faint}>v{version}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

/**
 * How many columns the wordmark needs on one line.
 *
 * The banner and the tests use it to know whether the art fits.
 */
export function bootLogoWidth(text = 'VERONICA CODE'): number {
  return logoWidth(text);
}
