/**
 * The transcript, measured.
 *
 * The transcript is the only part of the screen that can grow, so it is also
 * the only part that needs to know how many rows it uses. The shell and the
 * output pane must agree on that number, otherwise the prompt card drifts
 * downwards and the approval dialog is pushed off the screen.
 *
 * This module is the single place where a transcript entry becomes a line and
 * a line becomes a number of terminal rows. Both the application shell (which
 * decides where the scroll window starts) and the output pane (which draws it)
 * use it, so they can never disagree.
 */
import type {EntryKind, TranscriptEntry} from './types.js';
import {theme} from './theme.js';

export interface LineStyle {
  bar: string;
  label: string;
  colour: string;
}

export const TRANSCRIPT_STYLES: Record<EntryKind, LineStyle> = {
  user: {bar: '▌', label: 'you', colour: theme.orangeBright},
  agent: {bar: '│', label: '', colour: theme.text},
  system: {bar: '·', label: '', colour: theme.faint},
  tool: {bar: '│', label: 'tool', colour: theme.faint},
  error: {bar: '✖', label: '', colour: theme.error},
  success: {bar: '✓', label: '', colour: theme.success},
  approval: {bar: '▲', label: '', colour: theme.warn},
  result: {bar: '✓', label: '', colour: theme.info},
};

/** One rendered line of the transcript. */
export interface TranscriptLine {
  text: string;
  style: LineStyle;
  label?: string;
}

/**
 * Flatten the transcript into lines.
 *
 * A message with several lines becomes several lines, so the pane can show
 * the end of a long answer instead of dropping the whole thing.
 */
export function flattenEntries(entries: readonly TranscriptEntry[]): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const entry of entries) {
    const style = TRANSCRIPT_STYLES[entry.kind];
    const parts = entry.text.split(/\r?\n/);
    parts.forEach((part, index) => {
      lines.push({text: part, style, ...(index === 0 && entry.label ? {label: entry.label} : {})});
    });
  }
  return lines;
}

/** The number of columns a line may use before it has to be cut. */
export function usableWidth(width: number): number {
  return Math.max(24, width - 6);
}

/** The columns the bar and the label take. */
export function prefixWidth(line: TranscriptLine): number {
  return 2 + (line.label ? line.label.padEnd(9, ' ').length : 0);
}

/**
 * The rows a line is drawn on.
 *
 * A line that does not fit is wrapped, never cut: the beginning of a line is
 * the part that carries the meaning (the file name, the language, the command),
 * so a table or a long path has to stay readable from the left. A word that is
 * longer than the pane is split by force, because the terminal would split it
 * anyway.
 */
export function wrapLine(line: TranscriptLine, usable: number): string[] {
  const room = Math.max(8, usable - prefixWidth(line));
  if (line.text.length <= room) return [line.text];

  const rows: string[] = [];
  let current = '';
  for (const word of line.text.split(' ')) {
    let piece = word;
    while (piece.length > room) {
      if (current) {
        rows.push(current);
        current = '';
      }
      rows.push(piece.slice(0, room));
      piece = piece.slice(room);
    }
    if (!current) {
      current = piece;
      continue;
    }
    if (current.length + 1 + piece.length <= room) {
      current += ` ${piece}`;
      continue;
    }
    rows.push(current);
    current = piece;
  }
  if (current) rows.push(current);
  return rows.length > 0 ? rows : [''];
}

/** How many terminal rows a line takes. */
export function lineRowCount(line: TranscriptLine, usable: number): number {
  return wrapLine(line, usable).length;
}

/**
 * The index of the first line of the bottom-aligned window.
 *
 * This is the "follow" position: the newest lines that still fit into the
 * pane. Scrolling up means moving this index towards zero, scrolling down
 * means moving it back to this value.
 */
export function bottomStartIndex(
  lines: readonly TranscriptLine[],
  usable: number,
  height: number,
): number {
  const visible = Math.max(1, height);
  let used = 0;
  let start = lines.length;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line) break;
    const rows = lineRowCount(line, usable);
    if (used + rows > visible) break;
    used += rows;
    start = index;
  }
  return start;
}

/**
 * The rows a window of lines takes.
 *
 * The window starts at `start` and ends when the height is used up.
 */
export function windowRows(
  lines: readonly TranscriptLine[],
  start: number,
  usable: number,
  height: number,
): number {
  const visible = Math.max(1, height);
  let used = 0;
  for (let index = Math.max(0, start); index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) break;
    const rows = lineRowCount(line, usable);
    if (used + rows > visible) break;
    used += rows;
  }
  return used;
}
