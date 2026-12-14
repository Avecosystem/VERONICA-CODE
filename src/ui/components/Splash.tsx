import React from 'react';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {LOGO_HEIGHT} from '../logo.js';
import {fitText} from '../fit.js';
import {Logo} from './Logo.js';

export interface SplashProps {
  version: string;
  /** Terminal columns available for the splash. */
  width: number;
  /** Terminal rows available for the splash. */
  height: number;
  /** A short status shown next to the tagline. */
  status?: string;
}

const TIPS = [
  'Describe a task — the pipeline plans, codes, reviews and runs it.',
  'Nothing is written or executed without your approval.',
  'Press / for the command palette, shift+tab to switch mode.',
  'Type /api to add an API key — /setup opens the full wizard.',
];

/** The width the one-line wordmark needs. */
const WIDE_WIDTH = 76;
/** The width the stacked wordmark needs — "VERONICA" is 47 columns wide. */
const MEDIUM_WIDTH = 48;

/**
 * How many rows the wordmark occupies at this width.
 *
 * Wide terminals get the single line, medium ones the two stacked words and
 * narrow ones a single line of text.
 */
export function logoRows(width: number): number {
  if (width >= WIDE_WIDTH) return LOGO_HEIGHT;
  if (width >= MEDIUM_WIDTH) return LOGO_HEIGHT * 2 + 1;
  return 1;
}

/**
 * The exact number of rows the splash occupies.
 *
 * The caller reserves exactly this many rows, so the splash can never push
 * the prompt card or the approval dialog off the bottom of the terminal.
 */
export function splashRows(width: number, height: number): number {
  let rows = logoRows(width);
  // The credit under the wordmark.
  if (height >= 9) rows += 1;
  if (height >= 12) rows += 1;
  if (height >= 20) rows += 1 + TIPS.length;
  return Math.max(1, Math.min(rows, height));
}

/**
 * The welcome screen: the wordmark, the tagline and a few tips.
 *
 * It is shown while the conversation is still empty, and it adapts to the
 * terminal: a big banner on a wide screen, two stacked words on a medium one
 * and a plain name on a narrow one.
 */
export function Splash({version, width, height, status}: SplashProps): React.ReactElement {
  const showCredit = height >= 9;
  const showTagline = height >= 12;
  const showTips = height >= 20;
  const wide = width >= WIDE_WIDTH;
  const medium = width >= MEDIUM_WIDTH;

  // The status only stays when the tagline still has room for it.
  const statusRoom = status ? status.length + 5 : 0;
  const showStatus = Boolean(status) && APP_TAGLINE.length <= width && width - statusRoom >= 12;
  const taglineBudget = showStatus ? width - statusRoom : width;

  return (
    <Box flexDirection="column" overflow="hidden" height={height}>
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
      {showCredit ? (
        <Box>
          <Text color={theme.faint}>{fitText(APP_CREDIT, Math.max(8, width - 2))}</Text>
        </Box>
      ) : null}
      {showTagline ? (
        <Box>
          <Text color={theme.muted}>{fitText(APP_TAGLINE, taglineBudget)}</Text>
          {showStatus ? <Text color={theme.faint}>  ·  {status}</Text> : null}
        </Box>
      ) : null}
      {showTips ? (
        <Box flexDirection="column" marginTop={1}>
          {TIPS.map((tip) => (
            <Text key={tip} color={theme.faint}>
              • {fitText(tip, Math.max(0, width - 2))}
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}
