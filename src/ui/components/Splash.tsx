import React from 'react';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {LOGO_HEIGHT, logoWidth} from '../logo.js';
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
const WIDE_WIDTH = logoWidth('VERONICA CODE') + 1;
/** The width the stacked wordmark needs — "VERONICA" is 47 columns wide. */
const MEDIUM_WIDTH = logoWidth('VERONICA') + 1;

/** The rows the tips take: one empty line above the hints, then the hints. */
const TIPS_ROWS = TIPS.length + 1;

/** The wordmark the splash shows. */
type SplashArt = 'wide' | 'stacked' | 'plain';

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

function artRows(art: SplashArt): number {
  if (art === 'wide') return LOGO_HEIGHT;
  if (art === 'stacked') return LOGO_HEIGHT * 2 + 1;
  return 1;
}

interface SplashLayout {
  /** Which wordmark is drawn. */
  art: SplashArt;
  /** The credit line under the wordmark. */
  credit: boolean;
  /** The tagline under the credit. */
  tagline: boolean;
  /** The block of hints at the bottom. */
  tips: boolean;
  /** The exact number of rows the splash draws. */
  rows: number;
}

/**
 * The plan of the splash.
 *
 * The caller reserves `rows` rows and the splash draws exactly those rows, so
 * the two can never disagree: when the terminal is too short the splash gives
 * up the hints first, then the credit, then the tagline and finally the big
 * wordmark, until everything fits in the height it was given.
 */
function splashLayout(width: number, height: number): SplashLayout {
  if (height <= 0) {
    return {art: 'plain', credit: false, tagline: false, tips: false, rows: 0};
  }

  let art: SplashArt = width >= WIDE_WIDTH ? 'wide' : width >= MEDIUM_WIDTH ? 'stacked' : 'plain';
  let credit = height >= 9;
  let tagline = height >= 12;
  let tips = height >= 20;

  const total = () =>
    artRows(art) + (credit ? 1 : 0) + (tagline ? 1 : 0) + (tips ? TIPS_ROWS : 0);

  while (total() > height) {
    if (tips) {
      tips = false;
      continue;
    }
    if (credit) {
      credit = false;
      continue;
    }
    if (tagline) {
      tagline = false;
      continue;
    }
    if (art !== 'plain') {
      art = 'plain';
      continue;
    }
    break;
  }

  return {art, credit, tagline, tips, rows: total()};
}

/**
 * The exact number of rows the splash occupies.
 *
 * The caller reserves exactly this many rows, so the splash can never push
 * the prompt card or the approval dialog off the bottom of the terminal.
 */
export function splashRows(width: number, height: number): number {
  return splashLayout(width, height).rows;
}

/**
 * The welcome screen: the wordmark, the tagline and a few tips.
 *
 * It is shown while the conversation is still empty, and it adapts to the
 * terminal: a big banner on a wide screen, two stacked words on a medium one
 * and a plain name on a narrow one.
 */
export function Splash({version, width, height, status}: SplashProps): React.ReactElement {
  const columns = Math.max(0, width);
  const layout = splashLayout(columns, height);

  if (layout.rows === 0) {
    return <Box flexDirection="column" />;
  }

  // The status only stays when the tagline still has room for it.
  const statusRoom = status ? status.length + 5 : 0;
  const showStatus = Boolean(status) && layout.tagline && APP_TAGLINE.length <= columns && columns - statusRoom >= 12;
  const taglineBudget = showStatus ? columns - statusRoom : columns;

  // The plain name shares its row with the version.
  const versionText = ` v${version}`;
  const name = fitText('VERONICA CODE', Math.max(1, columns - versionText.length));
  const versionLabel = fitText(versionText, Math.max(0, columns - name.length));

  return (
    <Box flexDirection="column" width={columns}>
      {layout.art === 'wide' ? <Logo text="VERONICA CODE" width={columns} align="center" /> : null}
      {layout.art === 'stacked' ? (
        <Box flexDirection="column" alignItems="center">
          <Logo text="VERONICA" width={columns} align="center" />
          <Box height={1} />
          <Logo text="CODE" width={columns} align="center" />
        </Box>
      ) : null}
      {layout.art === 'plain' ? (
        <Box>
          <Text bold color={theme.orangeBright}>
            {name}
          </Text>
          <Text color={theme.faint}>{versionLabel}</Text>
        </Box>
      ) : null}
      {layout.credit ? (
        <Box>
          <Text color={theme.faint}>{fitText(APP_CREDIT, Math.max(0, columns - 2))}</Text>
        </Box>
      ) : null}
      {layout.tagline ? (
        <Box>
          <Text color={theme.muted}>{fitText(APP_TAGLINE, taglineBudget)}</Text>
          {showStatus ? <Text color={theme.faint}>  ·  {status}</Text> : null}
        </Box>
      ) : null}
      {layout.tips ? (
        <Box flexDirection="column" marginTop={1}>
          {TIPS.map(tip => (
            <Text key={tip} color={theme.faint}>
              • {fitText(tip, Math.max(0, columns - 2))}
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}
