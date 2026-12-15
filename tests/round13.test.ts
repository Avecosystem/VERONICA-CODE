import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {computeLayout, layoutRows, WORKSPACE_CHROME_ROWS} from '../src/ui/layout.js';
import {splashPlan, SPLASH_MASCOT_ROWS} from '../src/ui/components/Splash.js';
import {
  MIN_WORKSPACE_BAND_ROWS,
  WORKSPACE_BAND_ROWS,
  workspaceLines,
  workspacePlan,
} from '../src/ui/components/WorkspacePicker.js';

/**
 * Round thirteen — the welcome box and the folder question on one screen.
 *
 * The user launched the app from Spotlight and got the question "where should
 * I work?" instead of the welcome box: the picker took over the whole screen,
 * so the mascot in its box and the big VERONICA CODE wordmark never appeared.
 * The question may not be dropped — the assistant never chooses a folder on
 * the user's machine — but it may not hide the banner either.
 *
 * The question is now a band of the dashboard: the box is drawn first, the
 * question waits right below it.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('the folder question waits below the welcome box', () => {
  const layout = computeLayout({
    rows: 30,
    columns: 120,
    paletteOpen: false,
    pickerOpen: false,
    approvalRows: 0,
    workspaceOpen: true,
    workspaceRows: WORKSPACE_BAND_ROWS,
  });

  assert.equal(layout.workspaceRows, 8, 'the question has its own band');
  assert.equal(layout.transcriptRows, 20, 'the box keeps the rows it needs');
  assert.equal(layoutRows(layout), 30, 'every row of the terminal is used once');
  assert.equal(layout.promptRows, 0, 'the question owns the keyboard');
  assert.equal(layout.sidebar, false, 'the box takes the whole width');
});

test('the layout still fits with the question open', () => {
  const sizes = [
    [120, 40],
    [120, 30],
    [100, 28],
    [80, 24],
    [60, 18],
    [40, 12],
    [20, 8],
    [10, 5],
  ] as const;

  for (const [columns, rows] of sizes) {
    for (const workspaceRows of [0, MIN_WORKSPACE_BAND_ROWS, WORKSPACE_BAND_ROWS]) {
      const layout = computeLayout({
        rows,
        columns,
        paletteOpen: false,
        pickerOpen: false,
        approvalRows: 0,
        workspaceOpen: true,
        workspaceRows,
      });
      assert.ok(
        layoutRows(layout) <= Math.max(rows, 4),
        `${columns}x${rows} band=${workspaceRows}: ${layoutRows(layout)} rows`,
      );
    }
  }
});

test('the question only takes the rows the box does not need', () => {
  // The box needs twenty rows for the mascot; the question gives up its rows
  // first and shrinks to the fewest rows it can still be answered in.
  const tall = 40;
  const exact = 30;
  const tight = 28;

  const band = (rows: number): number =>
    Math.min(
      WORKSPACE_BAND_ROWS,
      Math.max(MIN_WORKSPACE_BAND_ROWS, rows - WORKSPACE_CHROME_ROWS - SPLASH_MASCOT_ROWS),
    );

  assert.equal(band(tall), WORKSPACE_BAND_ROWS);
  assert.equal(band(exact), WORKSPACE_BAND_ROWS);
  assert.equal(band(tight), 6, 'the question gives up a row at a time');

  for (const rows of [tight, exact, tall]) {
    const layout = computeLayout({
      rows,
      columns: 120,
      paletteOpen: false,
      pickerOpen: false,
      approvalRows: 0,
      workspaceOpen: true,
      workspaceRows: band(rows),
    });
    assert.ok(
      layout.transcriptRows >= SPLASH_MASCOT_ROWS,
      `${rows} rows leave ${layout.transcriptRows} for the box`,
    );
  }
});

test('the box keeps the mascot and the big wordmark while the question is open', () => {
  const plan = splashPlan(120, SPLASH_MASCOT_ROWS);
  assert.equal(plan.mascot, true, 'the mascot stands in the box');
  assert.equal(plan.art, 'wide', 'the big wordmark is not made smaller');
  assert.equal(plan.rows, SPLASH_MASCOT_ROWS);
});

test('the question never draws more rows than it was given', () => {
  const lines = workspaceLines({
    step: 'choose',
    selected: 0,
    current: '/tmp/project',
    value: '',
    error: '',
    pending: '',
    width: 120,
  });

  for (const height of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12]) {
    const plan = workspacePlan(height, lines);
    assert.ok(plan.rows <= Math.max(0, height), `${height} rows asked for ${plan.rows}`);
  }
});

test('the question always offers both folders', () => {
  const lines = workspaceLines({
    step: 'choose',
    selected: 0,
    current: '/tmp/project',
    value: '',
    error: '',
    pending: '',
    width: 120,
  });

  const keys = lines.map((line) => line.key);
  assert.ok(keys.includes('option-one'), 'the folder the app started in');
  assert.ok(keys.includes('option-two'), 'the folder the user types');

  // Even when the band is short, the two options are the last thing to go.
  const short = workspacePlan(5, lines);
  const shortKeys = short.lines.map((line) => line.key);
  assert.ok(shortKeys.includes('option-one'));
  assert.ok(shortKeys.includes('option-two'));
});

test('the line the user types into survives a short band', () => {
  const lines = workspaceLines({
    step: 'path',
    selected: 1,
    current: '/tmp/project',
    value: '/tmp/other',
    error: '',
    pending: '',
    width: 120,
  });

  const short = workspacePlan(5, lines);
  const keys = short.lines.map((line) => line.key);
  assert.ok(keys.includes('input'), 'the path the user types is still there');
});

test('the app asks for the folder inside the dashboard', async () => {
  const source = await readFile(path.join(repoRoot, 'src', 'ui', 'App.tsx'), 'utf8');

  assert.ok(
    !/return \(\s*<WorkspacePicker/.test(source),
    'the question may not take over the whole screen again',
  );
  assert.match(source, /workspaceOpen: mode === 'workspace'/, 'the layout knows about the band');
  assert.match(source, /<WorkspacePicker/, 'the band is drawn by the dashboard');
});
