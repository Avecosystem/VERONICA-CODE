import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToString} from 'ink';

const {LOGO_HEIGHT, LOGO_GRADIENT, gradientColors, logoWidth, renderLogo} = await import('../src/ui/logo.js');
const {Splash, logoRows, splashRows} = await import('../src/ui/components/Splash.js');

/** The colour codes Ink writes around the text. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Draw the splash and return its lines without the colour codes. */
function splashLines(width: number, height: number): string[] {
  const output = renderToString(
    React.createElement(Splash, {version: '0.1.0', width, height, status: 'ready'}),
    {columns: width},
  );
  const plain = output.replace(ANSI, '').replace(/\n$/, '');
  return plain.split('\n');
}

/** The sizes the splash has to survive: wide, medium, narrow and tiny. */
const SIZES: [number, number][] = [
  [120, 40],
  [120, 20],
  [120, 19],
  [120, 12],
  [120, 8],
  [120, 4],
  [76, 30],
  [75, 30],
  [60, 30],
  [60, 12],
  [60, 10],
  [48, 30],
  [47, 30],
  [30, 30],
  [20, 30],
  [13, 30],
  [10, 30],
];

test('the wordmark is five rows tall and keeps its width', () => {
  const rows = renderLogo('VERONICA CODE');
  assert.equal(rows.length, LOGO_HEIGHT);
  const width = logoWidth('VERONICA CODE');
  assert.equal(width, 75, 'the frozen banner is 75 columns wide');
  for (const row of rows) {
    assert.equal(row.length, width, 'every row is exactly as wide as the wordmark');
  }
  assert.ok(rows.some(row => row.includes('█')), 'the wordmark has ink in it');
});

test('every letter and digit draws a five by five glyph', () => {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (const character of characters) {
    const rows = renderLogo(character);
    assert.equal(rows.length, LOGO_HEIGHT, `${character} is not ${LOGO_HEIGHT} rows tall`);
    for (const row of rows) {
      assert.equal(row.length, 5, `${character} is not 5 columns wide`);
      assert.ok(/^[█ ]+$/.test(row), `${character} has unexpected characters`);
    }
  }
});

test('the wordmark uppercases and keeps unknown characters blank', () => {
  assert.deepEqual(renderLogo('ab'), renderLogo('AB'));
  for (const row of renderLogo('🙂')) {
    assert.equal(row, '     ', 'an unknown character is a blank glyph');
  }
  const rows = renderLogo('A🙂B');
  assert.equal(rows.length, LOGO_HEIGHT);
  assert.equal(rows[0]?.length, logoWidth('A🙂B'));
  assert.ok((rows[0] ?? '').includes('█'));
});

test('two characters are separated by one column', () => {
  assert.equal(logoWidth('AB'), 11);
  assert.equal(logoWidth('VERONICA'), 47);
  assert.equal(logoWidth(''), 0);
  for (const row of renderLogo('AB')) {
    assert.equal(row.length, 11);
  }
  // An empty wordmark still has the height of the font.
  const empty = renderLogo('');
  assert.equal(empty.length, LOGO_HEIGHT);
  assert.ok(empty.every(row => row === ''));
});

test('the colour ramp starts and ends on the requested colours', () => {
  const colors = gradientColors(3, '#000000', '#FFFFFF');
  assert.equal(colors.length, 3);
  assert.equal(colors[0], '#000000');
  assert.equal(colors[2], '#FFFFFF');
  const middle = Number.parseInt((colors[1] ?? '#000000').slice(1), 16);
  assert.ok(middle > 0 && middle < 0xffffff, 'the middle colour is between the ends');
  assert.deepEqual(gradientColors(0, '#000000', '#FFFFFF'), []);
  assert.equal(gradientColors(1, '#FF7A18', '#FF3D71').length, 1);
  assert.deepEqual([...LOGO_GRADIENT], ['#FF7A18', '#FF3D71']);
});

test('the splash never claims more rows than it has', () => {
  for (const width of [120, 80, 76, 60, 48, 47, 30, 20, 10]) {
    for (let height = 0; height <= 40; height += 1) {
      const rows = splashRows(width, height);
      assert.ok(rows <= height, `${width}x${height} claims ${rows} rows`);
      assert.ok(rows >= 0, `${width}x${height} claims ${rows} rows`);
      if (height >= 1) {
        assert.ok(rows >= 1, `${width}x${height} draws nothing at all`);
      }
    }
  }
});

test('the splash gets smaller when the terminal gets shorter', () => {
  let previous = splashRows(120, 40);
  for (let height = 39; height >= 0; height -= 1) {
    const rows = splashRows(120, height);
    assert.ok(rows <= previous, `the splash grew at height ${height}`);
    previous = rows;
  }
  assert.ok(splashRows(120, 40) > splashRows(120, 12), 'the hints need their own rows');
});

test('the splash draws exactly the rows it reserves', () => {
  for (const [width, height] of SIZES) {
    const lines = splashLines(width, height);
    assert.equal(
      lines.length,
      splashRows(width, height),
      `${width}x${height} draws ${lines.length} rows instead of ${splashRows(width, height)}`,
    );
  }
});

test('the splash never draws wider than the terminal', () => {
  for (const [width, height] of SIZES) {
    for (const line of splashLines(width, height)) {
      assert.ok(
        line.length <= width,
        `a line of ${line.length} columns does not fit in ${width} columns`,
      );
    }
  }
});

test('the wordmark gets taller when the terminal is narrow', () => {
  assert.equal(logoRows(76), LOGO_HEIGHT);
  assert.equal(logoRows(75), LOGO_HEIGHT * 2 + 1);
  assert.equal(logoRows(48), LOGO_HEIGHT * 2 + 1);
  assert.equal(logoRows(47), 1);
  assert.ok(splashRows(60, 40) > splashRows(60, 10));
});
