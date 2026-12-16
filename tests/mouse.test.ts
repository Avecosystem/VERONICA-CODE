import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  isMouseEvent,
  MOUSE_OFF,
  MOUSE_ON,
  parseMouseChunk,
  parseWheelEvent,
  stripMouseEvents,
} from '../src/ui/mouse.js';

/**
 * The mouse wheel.
 *
 * Without a mouse report the wheel scrolls the terminal's own scrollback,
 * which moves the written lines up and out of the window. The sequences
 * therefore have to be recognised — and swallowed, so they never end up in
 * the prompt box.
 *
 * macOS Terminal.app sends the old X10 format, not the SGR one, so both have
 * to work.
 */

test('the wheel up is recognised with and without the escape byte', () => {
  assert.equal(parseWheelEvent('\x1b[<64;10;5M'), 'up');
  assert.equal(parseWheelEvent('[<64;10;5M'), 'up');
  assert.equal(parseWheelEvent('\x1b[<64;120;40M'), 'up');
});

test('the wheel down is recognised', () => {
  assert.equal(parseWheelEvent('\x1b[<65;10;5M'), 'down');
  assert.equal(parseWheelEvent('[<65;10;5M'), 'down');
});

test('the X10 wheel of macOS Terminal.app is recognised', () => {
  // ESC [ M followed by three raw bytes: button + 32, column + 32, row + 32.
  assert.equal(parseWheelEvent('\x1b[M`\x21\x25'), 'up');
  assert.equal(parseWheelEvent('\x1b[Ma\x21\x25'), 'down');
  // The same without the escape byte, as some input layers pass it on.
  assert.equal(parseWheelEvent('[M`\x21\x25'), 'up');
  assert.equal(parseWheelEvent('[Ma\x21\x25'), 'down');
});

test('the urxvt wheel is recognised', () => {
  assert.equal(parseWheelEvent('\x1b[64;10;5M'), 'up');
  assert.equal(parseWheelEvent('\x1b[65;10;5M'), 'down');
});

test('other keys are not a wheel', () => {
  assert.equal(parseWheelEvent('a'), null);
  assert.equal(parseWheelEvent('\x1b[A'), null);
  assert.equal(parseWheelEvent(''), null);
  assert.equal(parseWheelEvent('[<0;10;5M'), null, 'a click is not a wheel');
});

test('every mouse report is swallowed, not only the wheel', () => {
  assert.equal(isMouseEvent('\x1b[<0;10;5M'), true);
  assert.equal(isMouseEvent('[<0;10;5m'), true);
  assert.equal(isMouseEvent('\x1b[M`\x21\x25'), true);
  assert.equal(isMouseEvent('hello'), false);
  assert.equal(stripMouseEvents('hello'), 'hello');
  assert.equal(stripMouseEvents('\x1b[<64;1;1Mhello'), 'hello');
  assert.equal(stripMouseEvents('\x1b[M`\x21\x25hello'), 'hello');
});

test('a wheel that arrives in two pieces is still a wheel', () => {
  const first = parseMouseChunk('\x1b[M');
  assert.equal(first.wheel, null);
  assert.equal(first.text, '');
  assert.equal(first.pending, '\x1b[M');

  const second = parseMouseChunk('`\x21\x25', first.pending);
  assert.equal(second.wheel, 'up');
  assert.equal(second.text, '');
  assert.equal(second.pending, '');
});

test('the SGR wheel survives a split as well', () => {
  const first = parseMouseChunk('\x1b[<64;10;');
  assert.equal(first.wheel, null);
  assert.equal(first.pending, '\x1b[<64;10;');

  const second = parseMouseChunk('5M', first.pending);
  assert.equal(second.wheel, 'up');
  assert.equal(second.text, '');
});

test('typed text around a wheel is kept', () => {
  const result = parseMouseChunk('ab\x1b[<64;10;5Mcd');
  assert.equal(result.wheel, 'up');
  assert.equal(result.text, 'abcd');
  assert.equal(result.pending, '');
});

test('the arrow keys are not mistaken for a mouse report', () => {
  for (const key of ['\x1b[A', '\x1b[B', '\x1b[C', '\x1b[D']) {
    const result = parseMouseChunk(key);
    assert.equal(result.wheel, null);
    assert.equal(result.text, key);
    assert.equal(result.pending, '');
  }
});

test('the mouse report is switched on and off', () => {
  assert.ok(MOUSE_ON.includes('1000h'));
  assert.ok(MOUSE_ON.includes('1006h'));
  assert.ok(MOUSE_OFF.includes('1006l'));
  assert.ok(MOUSE_OFF.includes('1000l'));
});
