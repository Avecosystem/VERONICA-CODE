import React from 'react';
import os from 'node:os';
import path from 'node:path';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {logoWidth} from '../logo.js';
import {fitText} from '../fit.js';
import {CLOUD_WIDTH} from '../cloud.js';
import {CloudMark} from './CloudMark.js';
import {Logo} from './Logo.js';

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

/** The columns the border of the outer box takes. */
const BORDER_COLUMNS = 2;
/** The columns the padding of the outer box takes. */
const PADDING_COLUMNS = 2;
/** The columns and rows one inner card loses to its own border. */
const CARD_BORDER = 2;
/** The columns the card padding takes. */
const CARD_PADDING = 2;

/** The width the one-line wordmark takes. */
const WIDE_ART = logoWidth('VERONICA CODE');
/** The width "VERONICA" takes. */
const MEDIUM_ART = logoWidth('VERONICA');
/** The blank columns between the cloud and the wordmark. */
const HERO_GAP = 2;
/** The columns one card of commands needs to be readable. */
const MIN_SESSION_CARD = 20;

/** The wordmark form the hero uses. */
export type SplashHero = 'wide' | 'stacked' | 'mini' | 'wordmark' | 'plain';

/** What the welcome screen shows at a given terminal size. */
export interface SplashPlan {
  /** Whether the outer box has a border. */
  bordered: boolean;
  /** Which wordmark / cloud arrangement the hero uses. */
  hero: SplashHero;
  /** How many information cards fit under the hero (0–3). */
  cards: number;
  /** Whether the one-line hint sits at the bottom of the box. */
  footer: boolean;
  /** The exact number of rows the splash draws. */
  rows: number;
  /** The terminal columns the splash was measured for. */
  columns: number;
  /** The columns inside the outer border and padding. */
  innerWidth: number;
  /** The rows the hero occupies inside the border. */
  heroRows: number;
  /** The rows the information cards occupy inside the border. */
  cardRows: number;
  /** The rows the footer occupies inside the border (0 or 1). */
  footerRows: number;
}

interface HeroChoice {
  hero: SplashHero;
  rows: number;
  width: number;
  priority: number;
}

/**
 * The hero arrangements, the widest and tallest first.
 *
 * `wide` puts the cloud next to the one-line wordmark; `stacked` puts it next
 * to the two-line wordmark; `mini` drops the cloud when the terminal is not
 * wide enough for both; `wordmark` keeps the two-line wordmark alone; `plain`
 * is the last thing left on a very small terminal.
 */
const HEROES: readonly HeroChoice[] = [
  {hero: 'wide', rows: 10, width: CLOUD_WIDTH + HERO_GAP + WIDE_ART, priority: 100},
  {hero: 'stacked', rows: 12, width: CLOUD_WIDTH + HERO_GAP + MEDIUM_ART, priority: 80},
  {hero: 'mini', rows: 6, width: WIDE_ART, priority: 50},
  {hero: 'wordmark', rows: 11, width: MEDIUM_ART, priority: 30},
  {hero: 'plain', rows: 1, width: 12, priority: 10},
];

/**
 * How many cards fit side by side in a width.
 *
 * Three cards need about 92 columns inside the border; two need about 58; a
 * single card needs 20. The session card is never dropped when the terminal
 * can hold it at all.
 */
function cardCount(innerWidth: number): number {
  if (innerWidth >= 76) return 3;
  if (innerWidth >= 52) return 2;
  if (innerWidth >= MIN_SESSION_CARD) return 1;
  return 0;
}

/**
 * The layout of the welcome box for a terminal size.
 *
 * The splash fills the transcript band exactly: `rows` is always the height it
 * was given (or 0 for an empty band). The hero is chosen first, then the cards
 * take whatever rows remain, and the one-line hint is kept when there is room.
 * Every candidate is scored so a taller terminal keeps the cloud instead of
 * trading it for a few extra blank card rows.
 */
export function splashPlan(width: number, height: number, _hasNote = false): SplashPlan {
  const columns = Math.max(0, Math.floor(width));
  const rows = Math.max(0, Math.floor(height));
  const empty: SplashPlan = {
    bordered: false,
    hero: 'plain',
    cards: 0,
    footer: false,
    rows: 0,
    columns,
    innerWidth: columns,
    heroRows: 0,
    cardRows: 0,
    footerRows: 0,
  };
  if (columns <= 0 || rows <= 0) return empty;

  // A box with a border needs at least three rows and twelve columns.
  if (rows < 3 || columns < 12) {
    return {...empty, rows, innerWidth: columns, heroRows: Math.min(rows, 2)};
  }

  const innerRows = rows - BORDER_COLUMNS - 0;
  const innerWidth = Math.max(1, columns - BORDER_COLUMNS - PADDING_COLUMNS);

  let best:
    | {
        hero: HeroChoice;
        cards: number;
        footer: boolean;
        heroRows: number;
        cardRows: number;
        score: number;
      }
    | undefined;

  for (const hero of HEROES) {
    if (hero.width > innerWidth || hero.rows > innerRows) continue;
    const footer = innerRows - hero.rows >= 1 ? 1 : 0;
    const cardRows = Math.max(0, innerRows - hero.rows - footer);
    const possible = cardCount(innerWidth);
    const cards = cardRows >= 3 ? possible : 0;
    const score =
      (cards > 0 ? 1000 : 0) +
      cards * 100 +
      Math.min(cardRows, 16) * 5 +
      hero.priority;
    if (!best || score > best.score) {
      best = {hero, cards, footer: footer === 1, heroRows: hero.rows, cardRows, score};
    }
  }

  if (!best) {
    // Nothing but the plain line fits: keep the height, drop the decoration.
    return {...empty, bordered: true, rows, innerWidth, heroRows: 1, hero: 'plain'};
  }

  return {
    bordered: true,
    hero: best.hero.hero,
    cards: best.cards,
    footer: best.footer,
    rows,
    columns,
    innerWidth,
    heroRows: best.heroRows,
    cardRows: best.cardRows,
    footerRows: best.footer ? 1 : 0,
  };
}

/** The rows the splash takes. It fills the band it is given. */
export function splashRows(width: number, height: number, hasNote = false): number {
  return splashPlan(width, height, hasNote).rows;
}

/** How many rows the wordmark occupies at this width. Kept for callers that ask. */
export function logoRows(width: number): number {
  if (width >= WIDE_ART + 1) return 5;
  if (width >= MEDIUM_ART + 1) return 11;
  return 1;
}

function displayWorkspace(workspace: string | undefined): string {
  if (!workspace) return 'the current folder';
  const home = os.homedir();
  if (workspace === home) return '~';
  if (workspace.startsWith(`${home}${path.sep}`)) return `~${workspace.slice(home.length)}`;
  return workspace;
}

function fit(value: string, width: number): string {
  return fitText(value, Math.max(0, width));
}

/** One `label value` line inside a card. */
function Fact({
  label,
  value,
  width,
  strong = false,
}: {
  label: string;
  value: string;
  width: number;
  strong?: boolean;
}): React.ReactElement {
  const labelText = label.padEnd(10, ' ');
  const valueWidth = Math.max(1, width - labelText.length);
  return (
    <Box width={width}>
      <Text color={theme.faint}>{labelText}</Text>
      <Text color={strong ? theme.orangeBright : theme.text}>{fit(value, valueWidth)}</Text>
    </Box>
  );
}

/** The cloud and the wordmark at the top of the box. */
function Hero({
  plan,
  version,
  note,
}: {
  plan: SplashPlan;
  version: string;
  note: string;
}): React.ReactElement {
  const credit = `${APP_CREDIT} · v${version}`;

  if (plan.hero === 'plain') {
    return (
      <Box width={plan.innerWidth} height={plan.heroRows} alignItems="center" justifyContent="center">
        <Text bold color={theme.orangeBright}>
          {fitText(`VERONICA CODE v${version}`, plan.innerWidth)}
        </Text>
      </Box>
    );
  }

  if (plan.hero === 'mini') {
    return (
      <Box
        width={plan.innerWidth}
        height={plan.heroRows}
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
      >
        <Logo text="VERONICA CODE" width={WIDE_ART} align="center" />
        <Text color={theme.muted}>{fitText(APP_TAGLINE, WIDE_ART)}</Text>
      </Box>
    );
  }

  if (plan.hero === 'wordmark') {
    return (
      <Box
        width={plan.innerWidth}
        height={plan.heroRows}
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
      >
        <Logo text="VERONICA" width={MEDIUM_ART} align="center" />
        <Box height={1} />
        <Logo text="CODE" width={MEDIUM_ART} align="center" />
        <Text color={theme.muted}>{fitText(APP_TAGLINE, MEDIUM_ART)}</Text>
      </Box>
    );
  }

  if (plan.hero === 'stacked') {
    return (
      <Box
        width={plan.innerWidth}
        height={plan.heroRows}
        flexDirection="row"
        alignItems="center"
        justifyContent="center"
      >
        <CloudMark width={CLOUD_WIDTH} height={10} />
        <Box width={HERO_GAP} />
        <Box flexDirection="column" alignItems="center" width={MEDIUM_ART}>
          <Logo text="VERONICA" width={MEDIUM_ART} align="center" />
          <Box height={1} />
          <Logo text="CODE" width={MEDIUM_ART} align="center" />
          <Text color={theme.muted}>{fitText(APP_TAGLINE, MEDIUM_ART)}</Text>
        </Box>
      </Box>
    );
  }

  // wide: cloud + one-line wordmark + tagline + credit
  return (
    <Box
      width={plan.innerWidth}
      height={plan.heroRows}
      flexDirection="row"
      alignItems="center"
      justifyContent="center"
    >
      <CloudMark width={CLOUD_WIDTH} height={10} />
      <Box width={HERO_GAP} />
      <Box flexDirection="column" alignItems="center" width={WIDE_ART}>
        <Logo text="VERONICA CODE" width={WIDE_ART} align="center" />
        <Text color={theme.muted}>{fitText(APP_TAGLINE, WIDE_ART)}</Text>
        <Text color={theme.faint}>{fitText(credit, WIDE_ART)}</Text>
        {note ? <Text color={theme.faint}>{fitText(note, WIDE_ART)}</Text> : null}
      </Box>
    </Box>
  );
}

/** The session card: what the app is pointed at. */
function SessionCard({
  width,
  height,
  api,
  model,
  mode,
  workspace,
  note,
}: {
  width: number;
  height: number;
  api: string;
  model: string;
  mode: string;
  workspace: string;
  note: string;
}): React.ReactElement {
  const contentWidth = Math.max(1, width - CARD_BORDER - CARD_PADDING);
  const lines: React.ReactElement[] = [
    <Fact key="api" label="API" value={api} width={contentWidth} strong />,
    <Fact key="model" label="MODEL" value={model} width={contentWidth} />,
    <Fact key="mode" label="MODE" value={mode} width={contentWidth} />,
    <Fact key="workspace" label="FOLDER" value={workspace} width={contentWidth} />,
    <Fact key="plan" label="PLANS" value=".veronica/plans/" width={contentWidth} />,
  ];
  if (note) lines.push(<Fact key="note" label="NOTE" value={note} width={contentWidth} />);
  const contentRows = Math.max(0, height - CARD_BORDER);
  const visible = lines.slice(0, Math.max(0, contentRows - 1));
  return (
    <Box
      width={width}
      height={height}
      borderStyle="round"
      borderColor={theme.borderDim}
      paddingX={1}
      flexDirection="column"
      overflow="hidden"
    >
      <Text bold color={theme.orangeBright}>
        {fitText('SESSION', contentWidth)}
      </Text>
      {visible}
    </Box>
  );
}

/** The pipeline card: what the four agents do. */
function PipelineCard({width, height}: {width: number; height: number}): React.ReactElement {
  const contentWidth = Math.max(1, width - CARD_BORDER - CARD_PADDING);
  const agents: Array<[string, string, string]> = [
    ['◐', 'Planner', 'reads, asks, writes the plan'],
    ['○', 'Coder', 'implements every plan step'],
    ['○', 'Reviewer', 'checks the result'],
    ['○', 'Executor', 'tests and repairs'],
  ];
  const rows = agents.map(([glyph, name, role]) => (
    <Box key={name} width={contentWidth}>
      <Text color={theme.orangeBright}>{`${glyph} `}</Text>
      <Text color={theme.text}>{name.padEnd(9, ' ')}</Text>
      <Text color={theme.faint}>{fit(role, contentWidth - 11)}</Text>
    </Box>
  ));
  const hint = (
    <Text key="hint" color={theme.faint}>
      {fitText('every write waits for your y', contentWidth)}
    </Text>
  );
  const contentRows = Math.max(0, height - CARD_BORDER);
  const visible = [rows, hint].flat().slice(0, Math.max(0, contentRows - 1));
  return (
    <Box
      width={width}
      height={height}
      borderStyle="round"
      borderColor={theme.borderDim}
      paddingX={1}
      flexDirection="column"
      overflow="hidden"
    >
      <Text bold color={theme.orangeBright}>
        {fitText('PIPELINE', contentWidth)}
      </Text>
      {visible}
    </Box>
  );
}

/** The commands card: the handful of slash commands a new user needs. */
function CommandsCard({width, height}: {width: number; height: number}): React.ReactElement {
  const contentWidth = Math.max(1, width - CARD_BORDER - CARD_PADDING);
  const commands: Array<[string, string]> = [
    ['/web', 'build a responsive website'],
    ['/site', 'alias of /web'],
    ['/app', 'build a web application'],
    ['/uiux', 'audit the interface'],
    ['/integrate', 'connect an API'],
    ['/fix', 'reproduce and fix a bug'],
    ['/init', 'write AGENTS.md'],
    ['/workspace', 'switch the folder'],
    ['/model', 'pick a model'],
    ['/api', 'set the key'],
  ];
  const lines = commands.map(([command, detail]) => (
    <Box key={command} width={contentWidth}>
      <Text color={theme.orangeBright}>{command.padEnd(11, ' ')}</Text>
      <Text color={theme.faint}>{fit(detail, contentWidth - 11)}</Text>
    </Box>
  ));
  const contentRows = Math.max(0, height - CARD_BORDER);
  const visible = lines.slice(0, Math.max(0, contentRows - 1));
  return (
    <Box
      width={width}
      height={height}
      borderStyle="round"
      borderColor={theme.borderDim}
      paddingX={1}
      flexDirection="column"
      overflow="hidden"
    >
      <Text bold color={theme.orangeBright}>
        {fitText('COMMANDS', contentWidth)}
      </Text>
      {visible}
    </Box>
  );
}

/** Split the inner width into `count` cards with one blank column between. */
function cardWidths(innerWidth: number, count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [innerWidth];
  const gaps = count - 1;
  const each = Math.max(1, Math.floor((innerWidth - gaps) / count));
  const widths = Array.from({length: count}, () => each);
  const remainder = innerWidth - each * count - gaps;
  if (remainder > 0) widths[0] = (widths[0] ?? 0) + remainder;
  return widths;
}

/**
 * The welcome screen.
 *
 * It fills the transcript band: a cloud and the rainbow `VERONICA CODE`
 * wordmark at the top, the session, pipeline and command cards in the middle,
 * and a one-line hint at the bottom. On short or narrow terminals the cloud
 * goes first, then the cards, then the wordmark form — nothing is ever drawn
 * wider or taller than the band it was given.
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
  const rows = Math.max(0, Math.floor(height));
  const plan = splashPlan(columns, rows, Boolean(note));

  if (plan.rows === 0) return <Box height={0} />;

  const apiValue = api?.trim() ? api.trim() : status?.trim() ? status.trim() : 'not set';
  const modelValue = model?.trim() ? model.trim() : 'not set';
  const modeValue = mode?.trim() ? mode.trim() : 'Build';
  const noteText = note?.trim() ?? '';
  const workspaceText = displayWorkspace(workspace);

  if (!plan.bordered) {
    const plain = `VERONICA CODE v${version}`;
    const second = APP_TAGLINE;
    const help = fitText('type / for commands · shift+tab mode', columns);
    const lines: string[] = [];
    for (let index = 0; index < rows; index += 1) {
      if (index === 0) lines.push(fitText(plain, columns));
      else if (index === 1) lines.push(fitText(second, columns));
      else if (index === rows - 1) lines.push(help);
      else lines.push(' ');
    }
    return (
      <Box
        width={columns}
        height={rows}
        flexDirection="column"
        alignItems="center"
        overflow="hidden"
      >
        {lines.map((line, index) => (
          <Text key={index} bold={index === 0} color={index === 0 ? theme.orangeBright : theme.faint}>
            {line || ' '}
          </Text>
        ))}
      </Box>
    );
  }

  const widths = cardWidths(plan.innerWidth, plan.cards);
  const cards: React.ReactElement[] = [];
  if (plan.cards > 0) {
    const height = plan.cardRows;
    const first = widths[0] ?? plan.innerWidth;
    if (plan.cards === 1) {
      cards.push(
        <SessionCard
          key="session"
          width={first}
          height={height}
          api={apiValue}
          model={modelValue}
          mode={modeValue}
          workspace={workspaceText}
          note={noteText}
        />,
      );
    } else if (plan.cards === 2) {
      cards.push(
        <SessionCard
          key="session"
          width={first}
          height={height}
          api={apiValue}
          model={modelValue}
          mode={modeValue}
          workspace={workspaceText}
          note={noteText}
        />,
        <Box key="gap" width={1} />,
        <CommandsCard key="commands" width={widths[1] ?? first} height={height} />,
      );
    } else {
      cards.push(
        <SessionCard
          key="session"
          width={first}
          height={height}
          api={apiValue}
          model={modelValue}
          mode={modeValue}
          workspace={workspaceText}
          note={noteText}
        />,
        <Box key="gap-1" width={1} />,
        <PipelineCard key="pipeline" width={widths[1] ?? first} height={height} />,
        <Box key="gap-2" width={1} />,
        <CommandsCard key="commands" width={widths[2] ?? first} height={height} />,
      );
    }
  }

  const credit = fit(`v${version} · ${APP_CREDIT}`, Math.min(42, plan.innerWidth));
  const hintWidth = Math.max(0, plan.innerWidth - credit.length - 1);
  const hint = fitText('type a task below · / commands · shift+tab mode · ctrl+p palette', hintWidth);

  return (
    <Box
      width={columns}
      height={rows}
      borderStyle="round"
      borderColor={theme.border}
      paddingX={1}
      flexDirection="column"
      overflow="hidden"
    >
      <Box height={plan.heroRows} flexShrink={0} width={plan.innerWidth}>
        <Hero plan={plan} version={version} note={noteText} />
      </Box>
      {plan.cardRows > 0 && plan.cards > 0 ? (
        <Box height={plan.cardRows} flexShrink={0} width={plan.innerWidth} flexDirection="row">
          {cards}
        </Box>
      ) : null}
      {plan.footer ? (
        <Box height={1} flexShrink={0} width={plan.innerWidth} justifyContent="space-between">
          <Text color={theme.faint}>{hint}</Text>
          <Text color={theme.faint}>{credit}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
