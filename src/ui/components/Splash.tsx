import React from 'react';
import os from 'node:os';
import path from 'node:path';
import {Box, Text} from 'ink';
import {APP_CREDIT, APP_TAGLINE, theme} from '../theme.js';
import {logoWidth} from '../logo.js';
import {fitText} from '../fit.js';
import {Logo} from './Logo.js';
import {rainbowColors, renderLogo} from '../logo.js';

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
  /**
   * The newest published version, when it is newer than the running one.
   *
   * The hero then draws one extra centred line — `/update to install v…` —
   * right under the wordmark, exactly like the release hint of the tools this
   * one is measured against.
   */
  updateAvailable?: string;
}

/** The rows the border of the outer box takes. */
const BORDER_ROWS = 2;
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
/** The columns the session card needs before it is worth showing. */
const MIN_SESSION_CARD = 20;

/** The rows the one-line hero takes: the wordmark (5) + subtitle (1) + blank (1) + flow (3/7). */
const WIDE_HERO_ROWS = 10;
/** The rows the stacked hero takes: VERONICA (5), blank (1), CODE (5), subtitle (1), blank (1), flow. */
const STACKED_HERO_ROWS = 14;

/** The wordmark form the hero uses. */
export type SplashHero = 'wide' | 'stacked' | 'plain';

/** What the welcome screen shows at a given terminal size. */
export interface SplashPlan {
  /** Whether the outer box has a border. */
  bordered: boolean;
  /** Which wordmark arrangement the hero uses. */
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
 * `wide` puts the one-line wordmark above the tagline and the credit; `stacked`
 * puts VERONICA over CODE for a narrower terminal; `plain` is the last thing
 * left on a very small one. The welcome screen carries no picture of any kind:
 * the wordmark is the whole mark.
 */
const HEROES: readonly HeroChoice[] = [
  {hero: 'wide', rows: WIDE_HERO_ROWS, width: WIDE_ART, priority: 100},
  {hero: 'stacked', rows: STACKED_HERO_ROWS, width: MEDIUM_ART, priority: 60},
  {hero: 'plain', rows: 1, width: 12, priority: 10},
];

/**
 * How many cards fit side by side in a width.
 *
 * Two cards need about 52 columns inside the border; a single card needs 20.
 * The session card is never dropped when the terminal can hold it at all.
 * Maximum 2 cards (Session + Commands).
 */
function cardCount(innerWidth: number): number {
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
 * Every candidate is scored so a taller terminal keeps the big wordmark and the
 * cards instead of trading them for a few extra blank card rows.
 */
export function splashPlan(width: number, height: number, _hasNote = false, hasUpdate = false): SplashPlan {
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
  if (rows < BORDER_ROWS + 1 || columns < 12) {
    return {...empty, rows, innerWidth: columns, heroRows: Math.min(rows, 2)};
  }

  const innerRows = rows - BORDER_ROWS;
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
    // The release hint is a hero line of its own. It is only worth a row when
    // there is a wordmark to put it under, so the plain hero never grows.
    const heroRows = hero.rows + (hasUpdate && hero.hero !== 'plain' ? 1 : 0);
    if (hero.width > innerWidth || heroRows > innerRows) continue;
    const footer = innerRows - heroRows >= 1 ? 1 : 0;
    const cardRows = Math.max(0, innerRows - heroRows - footer);
    const possible = cardCount(innerWidth);
    const cards = cardRows >= 4 ? possible : 0;
    let score =
      (cards > 0 ? 1000 : 0) +
      cards * 100 +
      Math.min(cardRows, 16) * 5 +
      hero.priority;
    // Prefer plain hero when the fancy hero leaves minimal card rows.
    // If wide/stacked hero gives only the minimum card rows (4), drop to plain
    // to get more card space — the agent flow is the first thing to go.
    if (hero.hero !== 'plain' && cards > 0 && cardRows === 4) {
      score -= 200; // penalty: prefer plain hero with more card rows
    }
    if (!best || score > best.score) {
      best = {hero, cards, footer: footer === 1, heroRows, cardRows, score};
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
export function splashRows(width: number, height: number, hasNote = false, hasUpdate = false): number {
  return splashPlan(width, height, hasNote, hasUpdate).rows;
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

/** The header: Big rainbow "VERONICA CODE" wordmark + the four-agent pipeline flow. */
function AgentFlowHeader({
  plan,
  updateAvailable,
}: {
  plan: SplashPlan;
  updateAvailable?: string;
}): React.ReactElement {
  const agents: Array<[string, string, string]> = [
    ['🧠', 'Planner', 'reads request, asks one question, writes plan.md'],
    ['💻', 'Coder', 'reads plan, implements every step'],
    ['🔍', 'Reviewer', 'checks result against plan'],
    ['⚡', 'Executor', 'runs verify command, repairs failures'],
  ];

  const lines: React.ReactElement[] = [];

  // Big rainbow "VERONICA CODE" wordmark (5-row block art) + green subtitle
  lines.push(
    <Box key="wordmark" width={plan.innerWidth} flexDirection="column" alignItems="center">
      <Logo text="VERONICA CODE" palette="rainbow" align="center" width={plan.innerWidth} />
      <Box height={1} />
      <Text bold color={theme.greenBright}>{fitText('VERONICA PIPELINE ARCHITECTURE', plan.innerWidth)}</Text>
    </Box>
  );
  lines.push(<Box key="spacer" height={1} />);

  // Update hint if available
  if (updateAvailable) {
    lines.push(
      <Box key="update" width={plan.innerWidth} alignItems="center">
        <Text color={theme.orangeBright}>{fitText(`/update to install v${updateAvailable}`, plan.innerWidth)}</Text>
      </Box>
    );
    lines.push(<Box key="update-spacer" height={1} />);
  }

  // Agent flow - horizontal or vertical depending on width
  if (plan.innerWidth >= 80) {
    // Horizontal flow with arrows
    const flowItems: React.ReactElement[] = [];
    agents.forEach(([icon, name, desc], i) => {
      flowItems.push(
        <Box key={name} flexDirection="column" alignItems="center">
          <Text bold color={theme.orangeBright}>{icon}</Text>
          <Text color={theme.text}>{name}</Text>
          <Text color={theme.faint}>{fit(desc, 18)}</Text>
        </Box>
      );
      if (i < agents.length - 1) {
        flowItems.push(
          <Box key={`arrow-${i}`} alignItems="center" justifyContent="center">
            <Text color={theme.greenBright}>→</Text>
          </Box>
        );
      }
    });

    lines.push(
      <Box key="flow" width={plan.innerWidth} flexDirection="row" alignItems="center" justifyContent="center">
        {flowItems}
      </Box>
    );
  } else {
    // Vertical flow
    agents.forEach(([icon, name, desc], i) => {
      lines.push(
        <Box key={name} width={plan.innerWidth} flexDirection="row" alignItems="center">
          <Text bold color={theme.orangeBright}>{`${icon}  `}</Text>
          <Text color={theme.text}>{name.padEnd(10, ' ')}</Text>
          <Text color={theme.faint}>{fit(desc, Math.max(10, plan.innerWidth - 14))}</Text>
        </Box>
      );
      if (i < agents.length - 1) {
        lines.push(
          <Box key={`arrow-${i}`} width={plan.innerWidth} alignItems="center">
            <Text color={theme.greenBright}>    ↓</Text>
          </Box>
        );
      }
    });
  }

  return (
    <Box width={plan.innerWidth} height={plan.heroRows} flexDirection="column" alignItems="center" justifyContent="center">
      {lines}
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

/** The commands card: grid layout of slash commands. */
function CommandsCard({width, height}: {width: number; height: number}): React.ReactElement {
  const contentWidth = Math.max(1, width - CARD_BORDER - CARD_PADDING);
  const allCommands: Array<[string, string]> = [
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
    ['/plan', 'run Planner only'],
    ['/ask', 'ask a question'],
    ['/review', 'run Reviewer'],
    ['/explain', 'explain a file'],
    ['/mcp', 'manage MCP servers'],
  ];

  // Calculate grid: 2 columns if wide enough, else 1 column
  const twoCol = contentWidth >= 36;
  const lines: React.ReactElement[] = [];

  if (twoCol) {
    const colWidth = Math.floor((contentWidth - 2) / 2);
    for (let i = 0; i < allCommands.length; i += 2) {
      const left = allCommands[i];
      const right = allCommands[i + 1];
      if (!left) continue;
      lines.push(
        <Box key={`row-${i}`} width={contentWidth} flexDirection="row">
          <Box width={colWidth}>
            <Text color={theme.orangeBright}>{left[0].padEnd(12, ' ')}</Text>
            <Text color={theme.faint}>{fit(left[1], colWidth - 12)}</Text>
          </Box>
          {right ? (
            <Box width={colWidth}>
              <Text color={theme.orangeBright}>{right[0].padEnd(12, ' ')}</Text>
              <Text color={theme.faint}>{fit(right[1], colWidth - 12)}</Text>
            </Box>
          ) : null}
        </Box>
      );
    }
  } else {
    allCommands.forEach(([command, detail]) => {
      lines.push(
        <Box key={command} width={contentWidth}>
          <Text color={theme.orangeBright}>{command.padEnd(13, ' ')}</Text>
          <Text color={theme.faint}>{fit(detail, contentWidth - 13)}</Text>
        </Box>
      );
    });
  }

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
 * New design:
 * - Top: "VERONICA" in green + four-agent pipeline flow (Planner → Coder → Reviewer → Executor)
 * - Middle: Session card + Commands card (grid layout)
 * - Bottom: one-line hint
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
  updateAvailable,
}: SplashProps): React.ReactElement {
  const columns = Math.max(0, Math.floor(width));
  const rows = Math.max(0, Math.floor(height));
  const plan = splashPlan(columns, rows, Boolean(note), Boolean(updateAvailable));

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
    const cardRows = plan.cardRows;
    const first = widths[0] ?? plan.innerWidth;
    if (plan.cards === 1) {
      cards.push(
        <SessionCard
          key="session"
          width={first}
          height={cardRows}
          api={apiValue}
          model={modelValue}
          mode={modeValue}
          workspace={workspaceText}
          note={noteText}
        />,
      );
    } else {
      cards.push(
        <SessionCard
          key="session"
          width={first}
          height={cardRows}
          api={apiValue}
          model={modelValue}
          mode={modeValue}
          workspace={workspaceText}
          note={noteText}
        />,
        <Box key="gap" width={1} />,
        <CommandsCard key="commands" width={widths[1] ?? first} height={cardRows} />,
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
        <AgentFlowHeader plan={plan} updateAvailable={updateAvailable} />
      </Box>
      {plan.cardRows > 0 && plan.cards > 0 ? (
        <Box height={plan.cardRows} flexShrink={0} width={plan.innerWidth} flexDirection="row">
          {cards}
        </Box>
      ) : null}
      {plan.footer ? (
        <Box height={1} flexShrink={0} width={plan.innerWidth} flexDirection="row" justifyContent="space-between">
          <Text color={theme.faint}>{hint}</Text>
          <Text color={theme.faint}>{credit}</Text>
        </Box>
      ) : null}
    </Box>
  );
}