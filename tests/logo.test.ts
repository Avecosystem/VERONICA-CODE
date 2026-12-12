import assert from 'node:assert/strict';
import {test} from 'node:test';

const {LOGO_HEIGHT, gradientColors, logoWidth, renderLogo} = await import('../src/ui/logo.js');
const {logoRows, splashRows} = await import('../src/ui/components/Splash.js');

test('the wordmark is five rows tall and keeps its width', () => {
  const rows = renderLogo('VERONICA CODE');
  assert.equal(rows.length, LOGO_HEIGHT);
  for (const row of rows) {
    assert.equal(row.length, 75, 'the one-line wordmark is 75 columns wide');
  }
  assert.ok(rows.some((row) => row.includes('█')), 'the wordmark has ink in it');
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
  const rows = renderLogo('A🙂B');
  assert.equal(rows.length, LOGO_HEIGHT);
  assert.equal(rows[0]?.length, logoWidth('A🙂B'));
  assert.ok((rows[0] ?? '').includes('█'));
});

test('two characters are separated by one column', () => {
  assert.equal(logoWidth('AB'), 11);
  assert.equal(logoWidth('VERONICA'), 47);
  assert.equal(logoWidth(''), 0);
});

test('the colour ramp starts and ends on the requested colours', () => {
  const colors = gradientColors(5, '#000000', '#FFFFFF');
  assert.equal(colors.length, 5);
  assert.equal(colors[0], '#000000');
  assert.equal(colors[4], '#FFFFFF');
  const middle = colors[2] ?? '#000000';
  const value = Number.parseInt(middle.slice(1), 16);
  assert.ok(value > 0 && value < 0xffffff, 'the middle colour is between the ends');
  assert.equal(gradientColors(1, '#FF7A18', '#FF3D71').length, 1);
});

test('the splash never claims more rows than it has', () => {
  assert.ok(splashRows(100, 40) <= 40);
  assert.ok(splashRows(60, 24) <= 24);
  assert.ok(splashRows(30, 10) <= 10);
  assert.ok(splashRows(100, 5) <= 5);
});

test('the wordmark gets taller when the terminal is narrow', () => {
  assert.equal(logoRows(100), LOGO_HEIGHT);
  assert.equal(logoRows(60), LOGO_HEIGHT * 2 + 1);
  assert.equal(logoRows(30), 1);
  assert.ok(splashRows(60, 40) > splashRows(60, 10));
});
