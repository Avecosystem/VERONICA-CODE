import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  bottomStartIndex,
  flattenEntries,
  lineRowCount,
  usableWidth,
  windowRows,
  wrapLine,
} from '../src/ui/transcript.js';
import type {TranscriptEntry} from '../src/ui/types.js';

/**
 * The scroll model.
 *
 * The transcript is the only band that grows, so it is the only band that has
 * to know where the user is looking. The window is anchored to the index of
 * the first visible line: that is what keeps the text still while new lines
 * arrive, and it is what makes the wheel scroll the conversation instead of
 * the terminal's own scrollback.
 */

function entry(id: number, text: string, label?: string): TranscriptEntry {
  return {id, kind: 'agent', text, ...(label ? {label} : {})};
}

test('a message with several lines becomes several lines', () => {
  const lines = flattenEntries([entry(1, 'one\ntwo\nthree', 'planner')]);
  assert.equal(lines.length, 3);
  assert.equal(lines[0]?.label, 'planner');
  assert.equal(lines[1]?.label, undefined, 'the label is only on the first line');
});

test('a line that is too wide is wrapped, not cut', () => {
  const line = flattenEntries([entry(1, 'typescript   TypeScript   .ts .tsx   the CLI itself')])[0];
  assert.ok(line);
  const rows = wrapLine(line, 40);
  assert.ok(rows.length > 1, 'the line takes more than one row');
  // The start of the line survives: the cut of the old code hid it.
  assert.ok(rows[0]?.startsWith('typescript'), rows[0]);
  for (const row of rows) {
    assert.ok(row.length <= 40, `a row is never wider than the pane: ${row.length}`);
  }
  assert.equal(lineRowCount(line, 40), rows.length);
});

test('a word that is longer than the pane is split by force', () => {
  const line = flattenEntries([entry(1, 'x'.repeat(200))])[0];
  assert.ok(line);
  const rows = wrapLine(line, 40);
  assert.ok(rows.length >= 5);
  for (const row of rows) {
    assert.ok(row.length <= 40);
  }
  assert.equal(rows.join(''), 'x'.repeat(200), 'nothing is lost');
});

test('the rows of a line are counted from its width', () => {
  const short = flattenEntries([entry(1, 'hello')])[0];
  assert.ok(short);
  assert.equal(lineRowCount(short, usableWidth(100)), 1);
});

test('the follow position is the newest line that still fits', () => {
  const lines = flattenEntries(Array.from({length: 40}, (_, index) => entry(index + 1, `line ${index + 1}`)));
  const top = bottomStartIndex(lines, usableWidth(100), 10);
  assert.ok(top > 0, 'the window does not start at the first line');
  assert.ok(top < lines.length);
  // Everything from the top to the end fits into the visible rows.
  assert.ok(windowRows(lines, top, usableWidth(100), 10) <= 10);
});

test('a short conversation needs no scrolling', () => {
  const lines = flattenEntries([entry(1, 'one'), entry(2, 'two')]);
  assert.equal(bottomStartIndex(lines, usableWidth(100), 10), 0);
});

test('the window stays on the same text when new lines arrive', () => {
  const before = flattenEntries(Array.from({length: 30}, (_, index) => entry(index + 1, `line ${index + 1}`)));
  const top = bottomStartIndex(before, usableWidth(100), 10);
  const anchored = Math.max(0, top - 5);
  const after = flattenEntries([
    ...Array.from({length: 30}, (_, index) => entry(index + 1, `line ${index + 1}`)),
    entry(31, 'a new line'),
  ]);
  // The anchor is a line index: the same line stays at the top of the window.
  assert.equal(after[anchored]?.text, before[anchored]?.text);
});
