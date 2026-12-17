import React from 'react';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {LOGO_HEIGHT, logoWidth} from '../logo.js';
import {fitText} from '../fit.js';
import {MASCOT_HEIGHT, MASCOT_WIDTH} from '../mascot.js';
import {Logo} from './Logo.js';
import {Mascot} from './Mascot.js';

export interface SplashProps {
  version: string;
  /** Terminal columns available for the splash. */
  width: number;
  /** Terminal rows available for the splash. */
  height: number;
  /** The API the session talks to. */
  api?: string;
  /** The model in use. */
  model?: string;
  /** What the provider publishes about the model — nothing when it publishes nothing. */
  note?: string;
  /** The name of the mode — Build, Asking or Talking. */
  mode?: string;
  /** Shown instead of the API when there is no key yet. */
  status?: string;
  /** The folder the agents work in, shown in the session card. */
  workspace?: string;
}

/** The columns the border of the box takes. */
const BORDER_COLUMNS = 2;
/** The columns the padding inside the border takes. */
const PADDING_COLUMNS = 2;
/** The rows the border of the box takes. */
const BORDER_ROWS = 2;
/** The gap between the wordmark and the mascot. */
const GAP = 1;

/** The width the one-line wordmark takes. */
const WIDE_ART = logoWidth('VERONICA CODE');
/** The width the one-line wordmark needs, with a spare column. */
const WIDE_WIDTH = WIDE_ART + 1;
/** The width the stacked wordmark takes — "VERONICA" is 47 columns wide. */
const MEDIUM_ART = logoWidth('VERONICA');
/** The width the stacked wordmark needs, with a spare column. */
const MEDIUM_WIDTH = MEDIUM_ART + 1;

/** The columns the information line needs at the very least. */
const MIN_INFO_WIDTH = 28;
/** The columns the credit needs at the very least. */
const MIN_CREDIT_WIDTH = 8;
/** The columns the note about the model needs at the very least. */
const MIN_NOTE_WIDTH = 12;
/** The columns the left column needs when the mascot stands next to it. */
const MIN_LEFT_WITH_MASCOT = 12;

/** The wordmark the splash shows. */
export type SplashArt = 'wide' | 'stacked' | 'plain';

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

/** The rows the wordmark takes in the box. */
function artRows(art: SplashArt): number {
  if (art === 'wide') return LOGO_HEIGHT;
  if (art === 'stacked') return LOGO_HEIGHT * 2 + 1;
  return 1;
}

/** The columns the wordmark takes in the box. */
function artWidth(art: SplashArt): number {
  if (art === 'wide') return WIDE_ART;
  if (art === 'stacked') return MEDIUM_ART;
  return 1;
}

/** What the box shows. */
export interface SplashPlan {
  /** Which wordmark is drawn. */
  art: SplashArt;
  /** Whether the mascot stands at the side of the box. */
  mascot: boolean;
  /** Whether the slash mark is drawn. */
  slash: boolean;
  /** Whether the API, model and mode line is drawn. */
  info: boolean;
  /** Whether the note about the model is drawn. */
  note: boolean;
  /** Whether the credit line is drawn. */
  credit: boolean;
  /** Whether the box has a border. */
  bordered: boolean;
  /** The rows inside the border. */
  contentRows: number;
  /** The exact number of rows the splash draws, the border included. */
  rows: number;
}

/**
 * The extras of the box, in the order they are given up.
 *
 * A short terminal keeps the slash and the wordmark for as long as possible:
 * the mascot goes first (it is the tallest part), then the note about the
 * model, then the credit and then the information line.
 */
const EXTRAS: ReadonlyArray<{slash: boolean; info: boolean; note: boolean; credit: boolean}> = [
  {slash: true, info: true, note: true, credit: true},
  {slash: true, info: true, note: false, credit: true},
  {slash: true, info: true, note: false, credit: false},
  {slash: true, info: false, note: false, credit: false},
  {slash: false, info: false, note: false, credit: false},
];

/**
 * The rows the left column of the box takes.
 *
 * The slash mark sits in its own row with a gap under it, the information line
 * gets a gap above it, the note about the model and the credit follow it.
 */
function leftRows(plan: {
  art: SplashArt;
  slash: boolean;
  info: boolean;
  note: boolean;
  credit: boolean;
}): number {
  let rows = artRows(plan.art);
  if (plan.slash) rows += 2;
  if (plan.info) rows += 2;
  if (plan.note) rows += 1;
  if (plan.credit) rows += 1;
  return rows;
}

/**
 * The plan of the splash.
 *
 * The caller reserves `rows` rows and the splash draws exactly those rows, so
 * the two can never disagree: when the terminal is too short the splash gives
 * up the mascot first, then the credit, then the information line and finally
 * the big wordmark, until everything fits in the height it was given. A
 * terminal that is too narrow for a part leaves that part out instead of
 * letting it wrap — a wrapped line would push the prompt card off the screen.
 */
export function splashPlan(width: number, height: number, hasNote = false): SplashPlan {
  const columns = Math.max(0, Math.floor(width));
  const available = Math.max(0, Math.floor(height));
  const content = columns - BORDER_COLUMNS - PADDING_COLUMNS;

  const empty: SplashPlan = {
    art: 'plain',
    mascot: false,
    slash: false,
    info: false,
    note: false,
    credit: false,
    bordered: false,
    contentRows: 0,
    rows: 0,
  };

  if (available <= 0 || content <= 0) return empty;

  // A terminal that is too short for a border gets a single plain line.
  if (available < BORDER_ROWS + 1) {
    return {...empty, bordered: false, contentRows: 1, rows: 1};
  }

  // The mascot comes first: it is the artwork the session belongs to. The
  // wordmark can be stacked when the two do not fit side by side, and it is
  // the last thing that is given up — the user froze it for good.
  // We score each candidate so a taller terminal keeps the mascot instead of
  // trading it for a few extra blank filler rows.
  let best:
    | {
        art: SplashArt;
        mascot: boolean;
        slash: boolean;
        info: boolean;
        note: boolean;
        credit: boolean;
        contentRows: number;
        rows: number;
        score: number;
      }
    | undefined;

  for (const mascot of [true, false]) {
    for (const art of ['wide', 'stacked', 'plain'] as SplashArt[]) {
      for (const extras of EXTRAS) {
        // The note about the model only gets a row when there is a note.
        const wanted = {...extras, note: extras.note && hasNote};
        const left = content - (mascot ? GAP + MASCOT_WIDTH : 0);
        if (mascot && left < MIN_LEFT_WITH_MASCOT) continue;
        if (left < artWidth(art)) continue;
        if (wanted.info && left < MIN_INFO_WIDTH) continue;
        if (wanted.note && left < MIN_NOTE_WIDTH) continue;
        if (wanted.credit && left < MIN_CREDIT_WIDTH) continue;
        const leftCount = leftRows({art, ...wanted});
        const minContentRows = Math.max(leftCount, mascot ? MASCOT_HEIGHT : 0);
        const minRows = minContentRows + BORDER_ROWS;
        if (minRows > available) continue;

        // Prefer plans that use more of the available height.
        // The mascot is the tallest element and should be kept as long as possible.
        const score =
          (mascot ? 1000 : 0) +
          (wanted.slash ? 100 : 0) +
          (wanted.info ? 50 : 0) +
          (wanted.note ? 20 : 0) +
          (wanted.credit ? 10 : 0) +
          (art === 'wide' ? 30 : art === 'stacked' ? 20 : 0) +
          Math.min(available - minRows, 16) * 5;

        if (!best || score > best.score) {
          // Use the full available inner height for contentRows so filler expands
          best = {art, mascot, ...wanted, contentRows: available - BORDER_ROWS, rows: available, score};
        }
      }
    }
  }

  if (best) {
    return {...best, bordered: true};
  }

  // Nothing fits: the smallest bordered box there is — the plain name alone.
  const smallest = {
    art: 'plain' as SplashArt,
    mascot: false,
    slash: false,
    info: false,
    note: false,
    credit: false,
  };
  const contentRows = leftRows(smallest);
  return {...smallest, bordered: true, contentRows, rows: contentRows + BORDER_ROWS};
}

/**
 * The exact number of rows the splash occupies.
 *
 * The caller reserves exactly this many rows, so the splash can never push
 * the prompt card or the approval dialog off the bottom of the terminal.
 */
export function splashRows(width: number, height: number, hasNote = false): number {
  return splashPlan(width, height, hasNote).rows;
}

/** The three pieces of information inside the box. */
interface InfoParts {
  api: string;
  model: string;
  mode: string;
}

/** The columns the information line takes. */
function infoWidth(parts: InfoParts): number {
  return (
    'API '.length +
    parts.api.length +
    '  ·  Model '.length +
    parts.model.length +
    '  ·  Mode '.length +
    parts.mode.length
  );
}

/**
 * Cut the information line to the width of the box.
 *
 * The model gives way first — it is the longest and the least important — then
 * the name of the API and last the mode.
 */
function fitInfo(api: string, model: string, mode: string, width: number): InfoParts {
  const parts: InfoParts = {api, model, mode};

  if (infoWidth(parts) > width) {
    parts.model = fitText(parts.model, Math.max(0, width - infoWidth({...parts, model: ''})));
  }
  if (infoWidth(parts) > width) {
    parts.api = fitText(parts.api, Math.max(0, width - infoWidth({...parts, api: ''})));
  }
  if (infoWidth(parts) > width) {
    parts.mode = fitText(parts.mode, Math.max(0, width - infoWidth({...parts, mode: ''})));
  }
  return parts;
}

/**
 * The welcome screen.
 *
 * A box in the style of the other coding CLIs: the mascot stands at the side,
 * the slash mark sits in the middle, the big VERONICA CODE wordmark is below
 * it and the small facts — the API, the model and the mode — sit at the bottom
 * of the box. The header stays above it and the prompt card below it.
 */
export function Splash({
  version,
  width,
  height,
  api,
  model,
  note,
  mode,
  status,
  workspace,
}: SplashProps): React.ReactElement {
  const columns = Math.max(0, Math.floor(width));
  const plan = splashPlan(columns, height, Boolean(note?.trim()));

  if (plan.rows === 0) {
    return <Box flexDirection="column" />;
  }

  const content = columns - BORDER_COLUMNS - PADDING_COLUMNS;
  const left = content - (plan.mascot ? GAP + MASCOT_WIDTH : 0);

  // A terminal that is too short for a border gets one plain line.
  if (!plan.bordered) {
    return (
      <Box width={columns} flexDirection="column" alignItems="center">
        <Text bold color={theme.orangeBright}>
          {fitText(`VERONICA CODE v${version}`, columns)}
        </Text>
      </Box>
    );
  }

  const info = fitInfo(
    api?.trim() ? api.trim() : status?.trim() ? status.trim() : 'not set',
    model?.trim() ? model.trim() : 'not set',
    mode?.trim() ? mode.trim() : 'Build',
    left,
  );

  // The left column of the box. It is filled row by row so the number of rows
  // it takes is known before anything is drawn.
  const rows: React.ReactElement[] = [];

  if (plan.slash) {
    rows.push(
      <Box key="slash" width={left} flexDirection="column" alignItems="center">
        <Text bold color={theme.orangeBright}>
          /
        </Text>
      </Box>,
    );
    rows.push(<Box key="slash-gap" height={1} />);
  }

  // The wordmark is centred by hand: the block art is a row of coloured
  // characters, and Ink does not measure that as a centred child.
  const artPadding = Math.max(0, Math.floor((left - artWidth(plan.art)) / 2));

  if (plan.art === 'wide') {
    rows.push(
      <Box key="art" marginLeft={artPadding} width={left - artPadding}>
        <Logo text="VERONICA CODE" width={left - artPadding} align="left" />
      </Box>,
    );
  } else if (plan.art === 'stacked') {
    const namePadding = Math.max(0, Math.floor((left - logoWidth('VERONICA')) / 2));
    const codePadding = Math.max(0, Math.floor((left - logoWidth('CODE')) / 2));
    rows.push(
      <Box key="art" width={left} flexDirection="column">
        <Box marginLeft={namePadding} width={left - namePadding}>
          <Logo text="VERONICA" width={left - namePadding} align="left" />
        </Box>
        <Box height={1} />
        <Box marginLeft={codePadding} width={left - codePadding}>
          <Logo text="CODE" width={left - codePadding} align="left" />
        </Box>
      </Box>,
    );
  } else {
    rows.push(
      <Box key="art" width={left} flexDirection="column" alignItems="center">
        <Text bold color={theme.orangeBright}>
          {fitText(`VERONICA CODE v${version}`, left)}
        </Text>
      </Box>,
    );
  }

  // The gap that pushes the information and the credit to the bottom of the
  // box, so the mascot and the facts share the same last row.
  const filler = plan.contentRows - leftRows(plan);
  for (let index = 0; index < filler; index += 1) {
    rows.push(<Box key={`filler-${index}`} height={1} />);
  }

  if (plan.info) {
    rows.push(<Box key="info-gap" height={1} />);
    rows.push(
      <Box key="info" width={left}>
        <Text color={theme.faint}>API </Text>
        <Text color={theme.orangeBright}>{info.api}</Text>
        <Text color={theme.faint}>  ·  Model </Text>
        <Text color={theme.text}>{info.model}</Text>
        <Text color={theme.faint}>  ·  Mode </Text>
        <Text color={theme.text}>{info.mode}</Text>
      </Box>,
    );
  }

  if (plan.note) {
    rows.push(
      <Box key="note" width={left}>
        <Text color={theme.faint}>{fitText(note?.trim() ?? '', left)}</Text>
      </Box>,
    );
  }

  if (plan.credit) {
    rows.push(
      <Box key="credit" width={left}>
        <Text color={theme.faint}>
          {fitText(`${APP_CREDIT} · ${APP_TAGLINE} · v${version}`, left)}
        </Text>
      </Box>,
    );
  }

  return (
    <Box flexDirection="column" width={columns} borderStyle="round" borderColor={theme.border} paddingX={1}>
      <Box flexDirection="row" width={content}>
        <Box flexDirection="column" width={left}>
          {rows}
        </Box>
        {plan.mascot && (
          <Box width={GAP} />
        )}
        {plan.mascot && (
          <Box width={MASCOT_WIDTH} height={plan.contentRows} flexDirection="column" justifyContent="center">
            <Mascot height={MASCOT_HEIGHT} />
          </Box>
        )}
      </Box>
    </Box>
  );
}