import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  approvalPreviewRows,
  computeLayout,
  layoutRows,
  PALETTE_CHROME_ROWS,
  PICKER_CHROME_ROWS,
} from '../src/ui/layout.js';

/**
 * The layout is the part that must never lie: every row the app draws has to
 * fit inside the terminal, whatever the window manager does to it.
 */

const sizes = [
  [120, 40],
  [100, 30],
  [80, 24],
  [60, 18],
  [40, 12],
  [20, 8],
  [10, 5],
] as const;

test('the layout never needs more rows than the terminal has', () => {
  for (const [columns, rows] of sizes) {
    for (const paletteOpen of [false, true]) {
      for (const pickerOpen of [false, true]) {
        for (const approvalRows of [0, 7, 12]) {
          const layout = computeLayout({rows, columns, paletteOpen, pickerOpen, approvalRows});
          assert.ok(
            layoutRows(layout) <= Math.max(rows, 4),
            `${columns}x${rows} palette=${paletteOpen} picker=${pickerOpen} approval=${approvalRows}: ` +
              `${layoutRows(layout)} rows`,
          );
        }
      }
    }
  }
});

test('the prompt and the approval dialog survive a short terminal', () => {
  const layout = computeLayout({rows: 10, columns: 60, paletteOpen: false, pickerOpen: false, approvalRows: 7});
  assert.equal(layout.promptRows, 0, 'the dialog takes the prompt slot');
  assert.equal(layout.approvalRows, 7);
  assert.ok(layout.transcriptRows >= 1);
  assert.equal(layout.hintsRows, 0);
  assert.equal(layout.footerRows, 0);
});

test('the prompt stays visible when there is no dialog', () => {
  const layout = computeLayout({rows: 5, columns: 40, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(layout.promptRows, 2);
  assert.equal(layout.transcriptRows, 1);
});

test('a wide terminal gets the sidebar only when it has room for it', () => {
  const tall = computeLayout({rows: 40, columns: 120, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(tall.sidebar, true);
  const short = computeLayout({rows: 24, columns: 120, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(short.sidebar, false);
  const narrow = computeLayout({rows: 40, columns: 90, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(narrow.sidebar, false);
});

test('the palette and the picker fit inside their reserved bands', () => {
  const layout = computeLayout({
    rows: 30,
    columns: 100,
    paletteOpen: true,
    pickerOpen: true,
    approvalRows: 0,
    paletteMax: 12,
    pickerMax: 10,
  });
  assert.equal(layout.paletteRows, layout.paletteVisible + PALETTE_CHROME_ROWS);
  assert.equal(layout.pickerRows, layout.pickerVisible + PICKER_CHROME_ROWS);
  assert.ok(layoutRows(layout) <= 30);
});

test('approval preview lines shrink with the terminal', () => {
  assert.equal(approvalPreviewRows(40), 5);
  assert.equal(approvalPreviewRows(12), 3);
  assert.equal(approvalPreviewRows(10), 1);
  assert.equal(approvalPreviewRows(9), 0);
});
