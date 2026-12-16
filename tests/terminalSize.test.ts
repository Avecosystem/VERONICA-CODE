import assert from 'node:assert/strict';
import {test} from 'node:test';
import {terminalSizeFrom} from '../src/ui/useTerminalSize.js';

/**
 * A terminal that reports 0×0 is not a 20×4 terminal. Some IDEs and multiplexers
 * report zero until the first resize; falling back to a normal screen keeps the
 * picker and the prompt readable instead of wrapping every word.
 */
test('a zero-sized terminal falls back to a normal screen, not a tiny one', () => {
  assert.deepEqual(terminalSizeFrom({rows: 0, columns: 0}), {rows: 24, columns: 80});
  assert.deepEqual(terminalSizeFrom({rows: -1, columns: -1}), {rows: 24, columns: 80});
  assert.deepEqual(terminalSizeFrom(undefined), {rows: 24, columns: 80});
});

test('a real terminal size is used as it is', () => {
  assert.deepEqual(terminalSizeFrom({rows: 40, columns: 120}), {rows: 40, columns: 120});
});

test('an impossibly small terminal is clamped to a drawable minimum', () => {
  assert.deepEqual(terminalSizeFrom({rows: 2, columns: 10}), {rows: 4, columns: 20});
});
