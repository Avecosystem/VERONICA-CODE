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
}

/** The columns the border of the box takes. */
const BORDER_COLUMNS = 2;
/** The columns the padding inside the border takes. */
const PADDING_COLUMNS = 2;
/** The rows the border of the box takes. */
const BORDER_ROWS = 2;
/** The blank column between two parts of the box. */
const COLUMN_GAP = 1;

/** The width the one-line wordmark takes. */
const WIDE_ART = logoWidth('VERONICA CODE');
/** The width the stacked wordmark takes — "VERONICA" is 47 columns wide. */
const MEDIUM_ART = logoWidth('VERONICA');
/** The width the one-line name takes, the plain form of the wordmark. */
const PLAIN_ART = 20;

/** The columns the mascot and its own border take. */
const MASCOT_COLUMNS = MASCOT_WIDTH + BORDER_COLUMNS;

/** The columns the information line needs at the very least. */
const MIN_INFO_COLUMNS = 14;
/** The columns the information line takes when the caller does not say. */
const DEFAULT_INFO_COLUMNS = 24;

/**
 * The rows the box needs for the mascot.
 *
 * The mascot is the tallest part of the box, so this is the height below which
 * it cannot be drawn at all. The caller uses it to keep the box big enough.
 */
export const SPLASH_MASCOT_ROWS = MASCOT_HEIGHT + BORDER_ROWS;

/**
 * How many rows the wordmark occupies at this width.
 *
 * Wide terminals get the single line, medium ones the two stacked words and
 * narrow ones a single line of text.
 */
export function logoRows(width: number): number {
  if (width >= WIDE_ART + 1) return LOGO_HEIGHT;
  if (width >= MEDIUM_ART + 1) return LOGO_HEIGHT * 2 + 1;
  return 1;
}

/** The rows the wordmark takes inside the box. */
function artRows(art: SplashArt): number {
  if (art === 'wide') return LOGO_HEIGHT;
  if (art === 'stacked') return LOGO_HEIGHT * 2 + 1;
  return 1;
}

/** The columns the wordmark takes inside the box. */
function artWidth(art: SplashArt): number {
  if (art === 'wide') return WIDE_ART;
  if (art === 'stacked') return MEDIUM_ART;
  return PLAIN_ART;
}

/** The wordmark the box shows. */
export type SplashArt = 'wide' | 'stacked' | 'plain';

/** What the box shows. */
export interface SplashPlan {
  /** Which wordmark is drawn. */
  art: SplashArt;
  /** Whether the mascot stands in a box of its own, on the right. */
  mascot: boolean;
  /** Whether the slash mark is drawn. */
  slash: boolean;
  /** Whether the box of facts — the API, the model and the mode — is drawn. */
  info: boolean;
  /** Whether the note about the model is drawn. */
  note: boolean;
  /** Whether the credit line is drawn. */
  credit: boolean;
  /** Whether the box has a border. */
  bordered: boolean;
  /** The columns of the box of facts on the left (0 when there is none). */
  infoColumns: number;
  /** The columns of the wordmark in the middle. */
  middleColumns: number;
  /** The columns of the box of the mascot on the right (0 when there is none). */
  mascotColumns: number;
  /** The blank columns to the left of the three parts. */
  leftPad: number;
  /** The blank columns to the right of the three parts. */
  rightPad: number;
  /** The rows inside the border. */
  contentRows: number;
  /** The exact number of rows the box draws, the border included. */
  rows: number;
}

/**
 * The rows the box of facts takes inside its own border.
 *
 * The API, the model and the mode sit one per line, a blank line keeps the
 * note and the credit away from them.
 */
function infoRows(plan: {info: boolean; note: boolean; credit: boolean}): number {
  let rows = 0;
  if (plan.info) rows += 3;
  if (plan.note || plan.credit) rows += 1;
  if (plan.note) rows += 1;
  if (plan.credit) rows += 1;
  return rows;
}

/**
 * The extras of the box, in the order they are given up.
 *
 * A short or narrow terminal keeps the slash and the wordmark for as long as
 * possible: the note goes first, then the credit, then the whole box of facts.
 */
const EXTRAS: ReadonlyArray<{slash: boolean; info: boolean; note: boolean; credit: boolean}> = [
  {slash: true, info: true, note: true, credit: true},
  {slash: true, info: true, note: false, credit: true},
  {slash: true, info: true, note: false, credit: false},
  {slash: true, info: false, note: false, credit: false},
  {slash: false, info: false, note: false, credit: false},
];

/**
 * The plan of the box.
 *
 * The caller reserves `rows` rows and the box draws exactly those rows, so the
 * two can never disagree. The box is three parts side by side — the facts on
 * the left, the slash mark and the frozen wordmark in the middle, the mascot in
 * a box of its own on the right — and the parts are measured before anything is
 * drawn: whatever does not fit gives itself up in a fixed order, first the
 * mascot (it is the tallest part), then the smaller lines and finally the
 * wordmark, which is the one thing that was frozen for good.
 *
 * `wantedInfoColumns` is how wide the caller would like the box of facts to be;
 * the plan gives it as much of that as there is room for.
 */
export function splashPlan(
  width: number,
  height: number,
  hasNote = false,
  wantedInfoColumns = 0,
): SplashPlan {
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
    infoColumns: 0,
    middleColumns: 0,
    mascotColumns: 0,
    leftPad: 0,
    rightPad: 0,
    contentRows: 0,
    rows: 0,
  };

  if (available <= 0 || content <= 0) return empty;

  // A terminal that is too short for a border gets a single plain line.
  if (available < BORDER_ROWS + 1) {
    return {...empty, bordered: false, contentRows: 1, rows: 1};
  }

  for (const mascot of [true, false]) {
    for (const art of ['wide', 'stacked', 'plain'] as SplashArt[]) {
      for (const extras of EXTRAS) {
        // The note about the model only gets a row when there is a note.
        const wanted = {...extras, note: extras.note && hasNote};
        const gaps = (wanted.info ? COLUMN_GAP : 0) + (mascot ? COLUMN_GAP : 0);
        const room = content - (mascot ? MASCOT_COLUMNS : 0);
        if (room - gaps < artWidth(art)) continue;

        const infoMax = room - gaps - artWidth(art);
        const infoColumns = wanted.info
          ? Math.min(infoMax, wantedInfoColumns > 0 ? wantedInfoColumns : DEFAULT_INFO_COLUMNS)
          : 0;
        // The facts are given up rather than squeezed into a column no label
        // fits into.
        if (wanted.info && infoColumns < MIN_INFO_COLUMNS) continue;

        const used =
          infoColumns + artWidth(art) + (mascot ? MASCOT_COLUMNS : 0) + gaps;
        const leftover = content - used;
        if (leftover < 0) continue;
        const leftPad = Math.floor(leftover / 2);

        const factRows = 2 + infoRows(wanted);
        const middleRows = (wanted.slash ? COLUMN_GAP + 1 : 0) + artRows(art);
        const mascotRows = mascot ? SPLASH_MASCOT_ROWS : 0;
        const contentRows = Math.max(factRows, middleRows, mascotRows);
        const rows = contentRows + BORDER_ROWS;
        if (rows > available) continue;

        return {
          art,
          mascot,
          ...wanted,
          bordered: true,
          infoColumns,
          middleColumns: artWidth(art),
          mascotColumns: mascot ? MASCOT_COLUMNS : 0,
          leftPad,
          rightPad: leftover - leftPad,
          contentRows,
          rows,
        };
      }
    }
  }

  // Nothing fits: the smallest bordered box there is — the plain name alone,
  // cut to whatever the box still has room for.
  return {
    ...empty,
    bordered: true,
    middleColumns: Math.max(1, content),
    contentRows: 1,
    rows: 1 + BORDER_ROWS,
  };
}

/**
 * The exact number of rows the box occupies.
 *
 * The caller reserves exactly this many rows, so the box can never push the
 * prompt card or the approval dialog off the bottom of the terminal.
 */
export function splashRows(width: number, height: number, hasNote = false): number {
  return splashPlan(width, height, hasNote).rows;
}

/** The three pieces of information inside the box of facts. */
interface InfoParts {
  api: string;
  model: string;
  mode: string;
}

/** One line of the box of facts. */
interface FactLine {
  /** A stable name for the line. */
  key: string;
  /** The word before the value, e.g. "API ". */
  label: string;
  /** The value itself, e.g. "NVIDIA NIM". */
  value: string;
}

/** The width the box of facts would like to be, the border included. */
export function infoBoxColumns(parts: InfoParts): number {
  const lines: FactLine[] = [
    {key: 'api', label: 'API ', value: parts.api},
    {key: 'model', label: 'Model ', value: parts.model},
    {key: 'mode', label: 'Mode ', value: parts.mode},
  ];
  return Math.max(...lines.map((line) => (line.label + line.value).length)) + BORDER_COLUMNS;
}

/**
 * The welcome screen.
 *
 * A box in the style of the other coding CLIs, with the facts in a box of their
 * own on the left, the slash mark and the big `VERONICA CODE` wordmark in the
 * middle, and the mascot in a box of its own on the right. The header stays
 * above it and the prompt card below it.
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
}: SplashProps): React.ReactElement {
  const columns = Math.max(0, Math.floor(width));

  const apiValue = api?.trim() ? api.trim() : status?.trim() ? status.trim() : 'not set';
  const modelValue = model?.trim() ? model.trim() : 'not set';
  const modeValue = mode?.trim() ? mode.trim() : 'Build';
  const facts: FactLine[] = [
    {key: 'api', label: 'API ', value: apiValue},
    {key: 'model', label: 'Model ', value: modelValue},
    {key: 'mode', label: 'Mode ', value: modeValue},
  ];
  const noteText = note?.trim() ?? '';
  const creditText = `${APP_CREDIT} · ${APP_TAGLINE} · v${version}`;

  const plan = splashPlan(
    columns,
    height,
    Boolean(noteText),
    infoBoxColumns({api: apiValue, model: modelValue, mode: modeValue}),
  );

  if (plan.rows === 0) {
    return <Box flexDirection="column" />;
  }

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

  const infoInner = plan.infoColumns - BORDER_COLUMNS;
  const middleInner = plan.middleColumns;

  // The wordmark is centred by hand: the block art is a row of coloured
  // characters, and Ink does not measure that as a centred child.
  const artPadding = Math.max(0, Math.floor((middleInner - artWidth(plan.art)) / 2));
  const namePadding = Math.max(0, Math.floor((middleInner - logoWidth('VERONICA')) / 2));
  const codePadding = Math.max(0, Math.floor((middleInner - logoWidth('CODE')) / 2));

  // The rows the wordmark takes in the middle column.
  const middleRows = (plan.slash ? COLUMN_GAP + 1 : 0) + artRows(plan.art);
  const middleTop = Math.floor((plan.contentRows - middleRows) / 2);

  const middleColumn: React.ReactElement[] = [];
  for (let index = 0; index < middleTop; index += 1) {
    middleColumn.push(<Box key={`gap-${index}`} height={1} />);
  }
  if (plan.slash) {
    middleColumn.push(
      <Box
        key="slash"
        height={1}
        flexDirection="row"
        justifyContent="center"
        width={plan.middleColumns}
      >
        <Text bold color={theme.orangeBright}>
          /
        </Text>
      </Box>,
    );
    middleColumn.push(<Box key="slash-gap" height={1} />);
  }
  if (plan.art === 'wide') {
    middleColumn.push(
      <Box key="art" marginLeft={artPadding} width={plan.middleColumns - artPadding}>
        <Logo text="VERONICA CODE" width={plan.middleColumns - artPadding} align="left" />
      </Box>,
    );
  } else if (plan.art === 'stacked') {
    middleColumn.push(
      <Box key="art" width={plan.middleColumns} flexDirection="column">
        <Box marginLeft={namePadding} width={plan.middleColumns - namePadding}>
          <Logo text="VERONICA" width={plan.middleColumns - namePadding} align="left" />
        </Box>
        <Box height={1} />
        <Box marginLeft={codePadding} width={plan.middleColumns - codePadding}>
          <Logo text="CODE" width={plan.middleColumns - codePadding} align="left" />
        </Box>
      </Box>,
    );
  } else {
    middleColumn.push(
      <Box key="art" width={plan.middleColumns} flexDirection="column" alignItems="center">
        <Text bold color={theme.orangeBright}>
          {fitText(`VERONICA CODE v${version}`, plan.middleColumns)}
        </Text>
      </Box>,
    );
  }
  for (let index = 0; index < plan.contentRows - middleTop - middleRows; index += 1) {
    middleColumn.push(<Box key={`gap-bottom-${index}`} height={1} />);
  }

  // The box of facts: the three lines at the top, the note and the credit at
  // the bottom, and nothing in between when the box is taller than they are.
  const factBox: React.ReactElement[] = facts.map((fact) => (
    <Box key={fact.key} width={infoInner}>
      <Text color={theme.faint}>{fitText(fact.label, infoInner)}</Text>
      <Text color={fact.key === 'api' ? theme.orangeBright : theme.text}>
        {fitText(fact.value, Math.max(0, infoInner - fact.label.length))}
      </Text>
    </Box>
  ));
  if (plan.info) {
    const usedRows = 3 + (plan.note ? 1 : 0) + (plan.credit ? 1 : 0);
    for (let index = 0; index < Math.max(0, plan.contentRows - BORDER_ROWS - usedRows); index += 1) {
      factBox.push(<Box key={`spacer-${index}`} height={1} />);
    }
    if (plan.note) {
      factBox.push(
        <Box key="note" width={infoInner}>
          <Text color={theme.faint}>{fitText(noteText, infoInner)}</Text>
        </Box>,
      );
    }
    if (plan.credit) {
      factBox.push(
        <Box key="credit" width={infoInner}>
          <Text color={theme.faint}>{fitText(creditText, infoInner)}</Text>
        </Box>,
      );
    }
  }

  // The mascot in a box of its own, on the right of the screen.
  const mascotBox: React.ReactElement[] = [];
  if (plan.mascot) {
    const mascotInner = plan.contentRows - BORDER_ROWS;
    const mascotTop = Math.floor((mascotInner - MASCOT_HEIGHT) / 2);
    for (let index = 0; index < mascotTop; index += 1) {
      mascotBox.push(<Box key={`mascot-gap-${index}`} height={1} />);
    }
    mascotBox.push(<Mascot key="mascot" />);
  }

  return (
    <Box flexDirection="column" width={columns} borderStyle="round" borderColor={theme.border} paddingX={1}>
      <Box flexDirection="row" width={columns - BORDER_COLUMNS - PADDING_COLUMNS} alignItems="flex-start">
        {plan.leftPad > 0 ? <Box width={plan.leftPad} /> : null}
        {plan.info ? (
          <Box
            flexDirection="column"
            width={plan.infoColumns}
            borderStyle="round"
            borderColor={theme.border}
          >
            {factBox}
          </Box>
        ) : null}
        {plan.info ? <Box width={COLUMN_GAP} /> : null}
        <Box flexDirection="column" width={plan.middleColumns}>
          {middleColumn}
        </Box>
        {plan.mascot ? <Box width={COLUMN_GAP} /> : null}
        {plan.mascot ? (
          <Box
            flexDirection="column"
            width={plan.mascotColumns}
            borderStyle="round"
            borderColor={theme.border}
          >
            {mascotBox}
          </Box>
        ) : null}
        {plan.rightPad > 0 ? <Box width={plan.rightPad} /> : null}
      </Box>
    </Box>
  );
}