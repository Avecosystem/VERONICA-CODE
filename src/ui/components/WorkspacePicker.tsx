/**
 * The first question: where should the agents work?
 *
 * A terminal agent can only be trusted with one directory at a time. The user
 * either accepts the folder the app was started in — the agents create every
 * new file inside it — or types another path. The chosen path is shown in the
 * prompt card, so the input box always says which folder a task will touch.
 *
 * The question is a band of the dashboard and not a screen of its own: the
 * welcome box with the mascot and the big wordmark stays above it. The app
 * never starts with a question instead of its banner — the question waits
 * right below the banner.
 */
import React, {useRef, useState} from 'react';
import fs from 'node:fs';
import {Box, Text, useInput} from 'ink';
import {fitText, windowAround} from '../fit.js';
import {theme} from '../theme.js';
import {inspectWorkspace} from '../workspacePath.js';

export interface WorkspacePickerProps {
  /** The folder the app was started in. */
  current: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** The rows the band may use, the border included. */
  rows?: number;
  onSelect: (workspace: string) => void;
  onCancel: () => void;
}

/** The rows the band takes when the terminal has room for it. */
export const WORKSPACE_BAND_ROWS = 8;

/**
 * The fewest rows the band may take.
 *
 * Two for the border, the question and the two options: that is the least the
 * user can still read and answer.
 */
export const MIN_WORKSPACE_BAND_ROWS = 5;

/** The steps of the question. */
export type WorkspaceStep = 'choose' | 'path' | 'create';

/** One line of the band. */
export interface WorkspaceLine {
  /** A stable name for the line. */
  key: string;
  /** The text of the line. */
  text: string;
  /** The colour of the text. */
  color?: string;
  /** The line is drawn in bold. */
  bold?: boolean;
  /** The line is the input the user types the path into. */
  input?: boolean;
  /**
   * How important the line is.
   *
   * When the terminal is too short for the whole band, the lines with the
   * lowest number are dropped first. The question, the two options and the
   * line the user types into always survive.
   */
  rank: number;
}

/** The title of the question. */
const TITLE = 'Where should I work?';

/** What the band shows. */
export interface WorkspaceLinesOptions {
  /** The step of the question. */
  step: WorkspaceStep;
  /** The option that is highlighted: 0 or 1. */
  selected: number;
  /** The folder the app was started in. */
  current: string;
  /** What the user has typed so far. */
  value: string;
  /** Why the path cannot be used. */
  error: string;
  /** The folder that does not exist yet. */
  pending: string;
  /** The columns the band may use. */
  width: number;
}

/**
 * The lines of the band.
 *
 * The lines are built before they are drawn, so the number of rows the band
 * takes is known in advance and the caller can reserve exactly that many.
 */
export function workspaceLines(options: WorkspaceLinesOptions): WorkspaceLine[] {
  const {step, selected, current, value, error, pending, width} = options;
  const inner = Math.max(8, width - 4);
  const marker = (active: boolean): string => (active ? '❯' : ' ');

  const title: WorkspaceLine = {
    key: 'title',
    text: fitText(TITLE, inner),
    color: theme.orangeBright,
    bold: true,
    rank: 70,
  };

  const optionOne: WorkspaceLine = {
    key: 'option-one',
    text: fitText(`${marker(selected === 0)} 1. Use this folder`, inner),
    color: selected === 0 ? theme.orangeBright : theme.text,
    rank: step === 'choose' ? 100 : 80,
  };

  const optionTwo: WorkspaceLine = {
    key: 'option-two',
    text: fitText(`${marker(selected === 1)} 2. I will give you the path`, inner),
    color: selected === 1 ? theme.orangeBright : theme.text,
    rank: step === 'choose' ? 95 : 80,
  };

  if (step === 'choose') {
    return [
      title,
      optionOne,
      {
        key: 'current',
        text: fitText(`     ${current}`, inner),
        color: theme.faint,
        rank: 40,
      },
      optionTwo,
      {
        key: 'help',
        text: fitText('     type or paste a folder, then press enter', inner),
        color: theme.faint,
        rank: 30,
      },
      {
        key: 'hints',
        text: fitText('↑↓ choose · enter select · esc keep the current folder', inner),
        color: theme.faint,
        rank: 25,
      },
    ];
  }

  const message =
    step === 'create'
      ? `${pending} does not exist. press enter to create it, esc to go back.`
      : error || 'enter uses the folder · esc goes back';

  return [
    title,
    optionOne,
    optionTwo,
    {key: 'input', text: '', input: true, rank: 100},
    {
      key: 'message',
      text: fitText(message, inner),
      color: step === 'create' ? theme.warn : error ? theme.error : theme.faint,
      rank: 95,
    },
    {
      key: 'hints',
      text: fitText('esc keeps the current folder', inner),
      color: theme.faint,
      rank: 25,
    },
  ];
}

/** What the band draws. */
export interface WorkspacePlan {
  /** Whether the band is drawn with a border. */
  bordered: boolean;
  /** The lines that are drawn, in the order they appear. */
  lines: WorkspaceLine[];
  /** The rows the band takes. */
  rows: number;
}

/**
 * Keep the most important lines of the band.
 *
 * The order of the lines never changes — only which of them are left.
 */
function trimLines(lines: WorkspaceLine[], count: number): WorkspaceLine[] {
  if (count >= lines.length) return lines;
  if (count <= 0) return [];

  const ranked = lines
    .map((line, index) => ({index, rank: line.rank}))
    .sort((left, right) => right.rank - left.rank || left.index - right.index);
  const keep = new Set(
    ranked
      .slice(0, count)
      .map((entry) => entry.index),
  );
  return lines.filter((_, index) => keep.has(index));
}

/**
 * The lines that fit in the rows the band was given.
 *
 * A band that is too short for its border loses the border first, then the
 * least important lines. It never draws more rows than it was given, so it can
 * never push the prompt card off the screen.
 */
export function workspacePlan(height: number, lines: WorkspaceLine[]): WorkspacePlan {
  const available = Math.max(0, Math.floor(height));
  if (available <= 0) return {bordered: false, lines: [], rows: 0};

  // Three rows are the least a bordered band can have: two for the border and
  // one for the question itself.
  const bordered = available >= 3;
  const content = bordered ? available - 2 : available;
  const kept = trimLines(lines, content);

  return {bordered, lines: kept, rows: kept.length + (bordered ? 2 : 0)};
}

export function WorkspacePicker({
  current,
  width,
  rows = WORKSPACE_BAND_ROWS,
  onSelect,
  onCancel,
}: WorkspacePickerProps): React.ReactElement {
  const [step, setStep] = useState<WorkspaceStep>('choose');
  const [selected, setSelected] = useState(0);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  // The terminal can deliver a pasted path and the Enter key in the same
  // React batch. The ref is updated synchronously, so Enter sees the path the
  // user just pasted instead of the previous render's empty string.
  const valueRef = useRef('');

  const replaceValue = (next: string) => {
    valueRef.current = next;
    setValue(next);
  };

  useInput((typed, key) => {
    if (key.ctrl && typed === 'c') {
      onCancel();
      return;
    }
    if (step === 'choose') {
      if (key.escape) {
        onCancel();
        return;
      }
      if (key.upArrow || key.downArrow) {
        setSelected((index) => (index === 0 ? 1 : 0));
        return;
      }
      if (key.return) {
        if (selected === 0) onSelect(current);
        else setStep('path');
      }
      return;
    }

    if (step === 'create') {
      if (key.escape) {
        setStep('path');
        setPending('');
        return;
      }
      if (key.return) {
        try {
          fs.mkdirSync(pending, {recursive: true});
          onSelect(pending);
        } catch (mkdirError) {
          setError((mkdirError as Error).message);
          setStep('path');
        }
      }
      return;
    }

    // step === 'path'
    if (key.escape) {
      setStep('choose');
      setError('');
      replaceValue('');
      return;
    }
    if (key.return) {
      const checked = inspectWorkspace(valueRef.current);
      if (checked.ok) {
        onSelect(checked.absolute);
        return;
      }
      if (checked.missing) {
        setPending(checked.absolute);
        setStep('create');
        return;
      }
      setError(checked.reason ?? 'That path cannot be used.');
      return;
    }
    if (key.backspace || key.delete) {
      replaceValue(valueRef.current.slice(0, -1));
      setError('');
      return;
    }
    if (typed && !key.ctrl && !key.meta) {
      const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
      if (cleaned) {
        replaceValue(valueRef.current + cleaned);
        setError('');
      }
    }
  });

  const lines = workspaceLines({step, selected, current, value, error, pending, width});
  const plan = workspacePlan(rows, lines);
  const inner = Math.max(8, width - 4);
  const pathWindow = windowAround(value, value.length, Math.max(6, inner - 2));

  return (
    <Box
      flexDirection="column"
      width={width}
      height={Math.max(plan.rows, 0)}
      overflow="hidden"
      paddingX={plan.bordered ? 1 : 0}
      {...(plan.bordered ? {borderStyle: 'round' as const, borderColor: theme.border} : {})}
    >
      {plan.lines.map((line) =>
        line.input ? (
          <Box key={line.key}>
            <Text bold color={theme.orangeBright}>
              ❯{' '}
            </Text>
            <Text>
              {value ? (
                pathWindow
              ) : (
                <Text color={theme.faint}>{fitText('/path/to/project', Math.max(6, inner - 2))}</Text>
              )}
            </Text>
            <Text inverse> </Text>
          </Box>
        ) : (
          <Text key={line.key} color={line.color} bold={line.bold}>
            {line.text}
          </Text>
        ),
      )}
    </Box>
  );
}
