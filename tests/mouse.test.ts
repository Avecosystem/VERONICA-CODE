import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isMouseEvent, MOUSE_OFF, MOUSE_ON, parseWheelEvent, stripMouseEvents} from '../src/ui/mouse.js';

/**
 * The mouse wheel.
 *
 * Without the SGR mouse report the wheel scrolls the terminal's own
 * scrollback, which moves the written lines up and out of the window. The
 * sequences therefore have to be recognised — and swallowed, so they never
 * end up in the prompt box.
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

test('other keys are not a wheel', () => {
  assert.equal(parseWheelEvent('a'), null);
  assert.equal(parseWheelEvent('\x1b[A'), null);
  assert.equal(parseWheelEvent(''), null);
  assert.equal(parseWheelEvent('[<0;10;5M'), null, 'a click is not a wheel');
});

test('every mouse report is swallowed, not only the wheel', () => {
  assert.equal(isMouseEvent('\x1b[<0;10;5M'), true);
  assert.equal(isMouseEvent('[<0;10;5m'), true);
  assert.equal(isMouseEvent('hello'), false);
  assert.equal(stripMouseEvents('hello'), 'hello');
  assert.equal(stripMouseEvents('\x1b[<64;1;1Mhello'), 'hello');
});

test('the mouse report is switched on and off', () => {
  assert.ok(MOUSE_ON.includes('1000h'));
  assert.ok(MOUSE_ON.includes('1006h'));
  assert.ok(MOUSE_OFF.includes('1006l'));
  assert.ok(MOUSE_OFF.includes('1000l'));
});
