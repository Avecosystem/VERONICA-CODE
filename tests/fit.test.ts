import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {fitText, windowAround} from '../src/ui/fit.js';

describe('fitText', () => {
  it('leaves text that fits alone', () => {
    assert.equal(fitText('hello', 10), 'hello');
    assert.equal(fitText('hello', 5), 'hello');
  });

  it('cuts text that is too long and marks the cut', () => {
    const result = fitText('hello world', 8);
    assert.equal(result.length, 8);
    assert.ok(result.endsWith('…'));
    assert.equal(result, 'hello w…');
  });

  it('never returns more columns than asked for', () => {
    for (const width of [0, 1, 2, 3, 7, 20]) {
      assert.ok(fitText('a long sentence here', width).length <= width);
    }
  });

  it('handles a width of zero and less', () => {
    assert.equal(fitText('hello', 0), '');
    assert.equal(fitText('hello', -4), '');
  });

  it('uses a custom ellipsis', () => {
    assert.equal(fitText('hello world', 8, '...'), 'hello...');
  });
});

describe('windowAround', () => {
  it('returns the whole value when it fits', () => {
    assert.equal(windowAround('hello', 3, 10), 'hello');
  });

  it('keeps the caret inside the window', () => {
    const value = 'a'.repeat(50);
    const windowed = windowAround(value, 49, 10);
    assert.equal(windowed.length, 10);
    assert.ok(windowed.startsWith('…'));
    assert.ok(windowed.endsWith('a'));
  });

  it('shows the start when the caret is at the beginning', () => {
    const value = 'b'.repeat(50);
    const windowed = windowAround(value, 0, 8);
    assert.equal(windowed, 'bbbbbbbb');
  });

  it('never returns more than the width', () => {
    const value = 'c'.repeat(200);
    for (const cursor of [0, 10, 99, 199]) {
      assert.ok(windowAround(value, cursor, 12).length <= 12);
    }
  });

  it('treats an out-of-range cursor safely', () => {
    assert.equal(windowAround('hello', 99, 10), 'hello');
    assert.equal(windowAround('hello', -5, 10), 'hello');
  });
});
