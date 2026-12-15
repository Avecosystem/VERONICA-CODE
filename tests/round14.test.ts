/**
 * Round fourteen — the three-column welcome box and a folder that is never
 * asked about.
 *
 * The user asked for three things:
 * - the empty space on both sides of the wordmark becomes two boxes: the one on
 *   the left holds the facts (with the note and the credit at its bottom), the
 *   one on the right holds the mascot;
 * - "Where should I work?" is removed completely: `veronica` opens in the folder
 *   it was started in, and the folder is switched with `/workspace <path>` or
 *   `--workspace <dir>`;
 * - the big welcome box never comes back once the app asks something or the user
 *   has typed a message.
 *
 * These tests lock all three down; the pseudo-terminal regression proves the
 * app really opens on the box without the question.
 */
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import React from 'react';
import {renderToString} from 'ink';
import {test} from 'node:test';

const {Splash, splashPlan} = await import('../src/ui/components/Splash.js');
const {computeLayout, layoutRows} = await import('../src/ui/layout.js');
const {parseCliArgs, helpText} = await import('../src/cli.js');
const {findSkill} = await import('../src/ui/skills.js');

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** The columns the border of a box takes. */
const BORDER_COLUMNS = 2;
/** The columns the outer box keeps for its padding. */
const PADDING_COLUMNS = 2;
/** The blank column between two parts of the box. */
const COLUMN_GAP = 1;

/** The colour codes Ink writes around the text. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Draw the splash and return its lines without the colour codes. */
function splashLines(width: number, height: number): string[] {
  const output = renderToString(
    React.createElement(Splash, {
      version: '0.1.0',
      width,
      height,
      api: 'NVIDIA NIM',
      model: 'minimaxai/minimax-m3.1-flash',
      note: 'context 128k · tools yes',
      mode: 'Build',
    }),
    {columns: width},
  );
  return output.replace(ANSI, '').replace(/\n$/, '').split('\n');
}

/** Read a repository file. */
function readSource(relative: string): string {
  return readFileSync(path.join(repoRoot, relative), 'utf8');
}

test('the box is three columns: facts, wordmark, mascot', () => {
  const plan = splashPlan(120, 40, true);

  assert.equal(plan.bordered, true, 'the box keeps its border');
  assert.equal(plan.art, 'wide', 'the frozen wordmark is drawn as it always was');
  assert.equal(plan.mascot, true, 'the mascot stands in a box of its own');
  assert.equal(plan.slash, true, 'the slash mark stands above the wordmark');
  assert.equal(plan.info, true, 'the facts stand in a box of their own');
  assert.equal(plan.note, true, 'the note about the model is drawn');
  assert.equal(plan.credit, true, 'the credit is drawn');

  // The three parts and the gaps between them fill the box exactly.
  const content = 120 - BORDER_COLUMNS - PADDING_COLUMNS;
  const gaps = (plan.info ? COLUMN_GAP : 0) + (plan.mascot ? COLUMN_GAP : 0);
  const used = plan.infoColumns + plan.middleColumns + plan.mascotColumns + gaps;
  assert.equal(
    used + plan.leftPad + plan.rightPad,
    content,
    'the three columns fill the box and nothing else does',
  );
  assert.ok(plan.leftPad >= 0 && plan.rightPad >= 0, 'the box is centred, not pushed');
});

test('the facts box is on the left and the mascot box is on the right', () => {
  const lines = splashLines(120, 40);
  // The second row is the one that opens both inner boxes: the facts on the
  // left, the mascot on the right.
  const corners = lines.find((line) => line.match(/╭/g)?.length === 2) ?? '';
  const factStart = corners.indexOf('╭');
  const mascotStart = corners.lastIndexOf('╭');
  assert.ok(factStart < mascotStart, 'the facts are left of the mascot');
  // The mascot box is the last thing on the row, before the outer border.
  assert.ok(mascotStart < corners.lastIndexOf('│'), 'the mascot box sits inside the outer box');

  // The wordmark stands between the two boxes.
  const art = lines.find((line) => line.includes('█   █ █████')) ?? '';
  assert.ok(art.indexOf('█') > factStart, 'the wordmark is right of the facts');
  assert.ok(art.lastIndexOf('█') < mascotStart, 'the wordmark is left of the mascot');
});

test('the note and the credit sit at the bottom of the facts box', () => {
  const lines = splashLines(120, 40);
  const apiRow = lines.findIndex((line) => line.includes('API'));
  const modelRow = lines.findIndex((line) => line.includes('Model'));
  const modeRow = lines.findIndex((line) => line.includes('Mode Build'));
  const noteRow = lines.findIndex((line) => line.includes('context 128k'));
  const creditRow = lines.findIndex((line) => line.includes('by Av Ecosystem'));
  assert.equal(apiRow + 1, modelRow, 'the three facts are one per line');
  assert.equal(modelRow + 1, modeRow, 'the three facts are one per line');
  assert.ok(noteRow > modeRow, 'the note is below the facts');
  assert.equal(noteRow + 1, creditRow, 'the credit is below the note');
  assert.ok(creditRow === lines.length - 3, 'the two lines sit at the bottom of the box');
  // The mascot is drawn in the same rows, in its own box on the right.
  assert.ok(lines[noteRow]?.includes('▀'), 'the mascot shares the rows');
  assert.ok(lines[creditRow]?.includes('▀'), 'the mascot shares the rows');
});

test('the mascot is the first thing to go, the wordmark the last', () => {
  const tall = splashPlan(120, 40);
  const short = splashPlan(120, 12);
  assert.equal(tall.mascot, true);
  assert.equal(short.mascot, false, 'twelve rows cannot hold the mascot');
  assert.equal(short.art, 'wide', 'the wordmark keeps its frozen form');
  assert.equal(short.info, true, 'the facts stay for a while');

  // The note goes before the credit, the credit before the facts, and the
  // wordmark form is the very last thing to give itself up.
  const noNote = splashPlan(120, 9);
  assert.equal(noNote.mascot, false);
  assert.equal(noNote.note, false, 'the note is the first extra to go');
  assert.equal(noNote.credit, true, 'the credit outlives the note');
  assert.equal(noNote.info, true, 'the facts outlive the credit');

  const noFacts = splashPlan(120, 7);
  assert.equal(noFacts.info, false, 'the facts box goes before the wordmark');
  assert.equal(noFacts.art, 'wide', 'the wordmark survives to the end');
});

test('a narrow terminal stacks the wordmark and keeps the three columns', () => {
  const plan = splashPlan(80, 40);
  assert.equal(plan.art, 'stacked', 'the wordmark is stacked when it cannot be one line');
  assert.equal(plan.mascot, true, 'the mascot box stays');
  assert.equal(plan.info, true, 'the facts box stays');

  const content = 80 - BORDER_COLUMNS - PADDING_COLUMNS;
  const gaps = COLUMN_GAP + COLUMN_GAP;
  assert.equal(
    plan.infoColumns + plan.middleColumns + plan.mascotColumns + gaps + plan.leftPad + plan.rightPad,
    content,
    'the three columns still fill the box exactly',
  );
});

test('the plan never asks for more than the terminal has', () => {
  for (const width of [10, 13, 20, 30, 47, 48, 60, 76, 120, 200]) {
    for (const height of [1, 2, 3, 4, 5, 8, 12, 20, 30, 40]) {
      const plan = splashPlan(width, height);
      assert.ok(plan.rows <= height, `${width}×${height} asked for ${plan.rows} rows`);
      const content = Math.max(0, width - BORDER_COLUMNS - PADDING_COLUMNS);
      const gaps = (plan.info ? COLUMN_GAP : 0) + (plan.mascot ? COLUMN_GAP : 0);
      assert.ok(
        plan.infoColumns + plan.middleColumns + plan.mascotColumns + gaps <= content,
        `${width}×${height} drew wider than its content`,
      );
    }
  }
});

test('the folder question is gone from every layer', () => {
  assert.ok(
    !existsSync(path.join(repoRoot, 'src/ui/components/WorkspacePicker.tsx')),
    'the picker component is deleted',
  );
  const app = readSource('src/ui/App.tsx');
  assert.ok(!/showWorkspacePicker/.test(app), 'the picker prop is gone');
  assert.ok(!/WorkspacePicker|'workspace'/.test(app), 'the picker and its mode are gone');
  assert.ok(!/openWorkspacePicker/.test(app), 'the skill can no longer open a chooser');

  const cli = readSource('src/cli.ts');
  assert.ok(!/showWorkspacePicker/.test(cli), 'the CLI never asks for the picker');

  const skills = readSource('src/ui/skills.ts');
  assert.ok(!/openWorkspacePicker/.test(skills), 'the skill context has no chooser');

  const layout = readSource('src/ui/layout.ts');
  assert.ok(
    !/workspaceOpen|workspaceRows|WORKSPACE_CHROME_ROWS/.test(layout),
    'the layout has no band for it',
  );
});

test('the layout still adds up without the band', () => {
  for (const [columns, rows] of [[120, 30], [80, 24], [60, 12], [40, 8]] as [number, number][]) {
    const layout = computeLayout({
      rows,
      columns,
      paletteOpen: false,
      pickerOpen: false,
      approvalRows: 0,
    });
    assert.ok(layoutRows(layout) <= rows, `${columns}×${rows} lays out more rows than it has`);
    assert.ok(!('workspaceRows' in layout), 'the layout carries no band');
    assert.equal(
      layout.sidebar,
      columns >= 100 && layout.transcriptRows >= 20,
      'the sidebar only follows the size',
    );
  }

  // An approval dialog still keeps the screen whole.
  const withModal = computeLayout({
    rows: 30,
    columns: 120,
    paletteOpen: false,
    pickerOpen: false,
    approvalRows: 12,
  });
  assert.ok(layoutRows(withModal) <= 30);
  assert.equal(withModal.approvalRows, 12);
});

test('the folder is switched with /workspace <path> and --workspace <dir>', () => {
  const options = parseCliArgs(['--workspace', '/tmp/somewhere']);
  assert.equal(options.workspace, '/tmp/somewhere', 'the flag still picks the folder');
  const bare = parseCliArgs([]);
  assert.equal(bare.workspace, undefined, 'without the flag the launch folder is used');
  assert.match(helpText(), /workspace <dir>/);

  const skill = findSkill('workspace');
  assert.ok(skill, 'the /workspace skill is still there');
  assert.match(skill?.usage ?? '', /\/workspace \[path\]/);
});

test('the welcome box goes away the moment the app asks or the user types', () => {
  const source = readSource('src/ui/App.tsx');
  assert.match(
    source,
    /const showSplash =[\s\S]{0,240}entries\.length === 0 && !question && !keyPrompt\.active && mode === 'main'/,
    'the box needs an empty transcript, no question and no key prompt',
  );
  assert.match(source, /\{showSplash \? \(/, 'the box is drawn from that one flag');
  assert.match(
    source,
    /const showSidebar = layout\.sidebar && !showSplash/,
    'the sidebar gives its width to the box',
  );
});

test('the slash stands centred above the frozen wordmark', () => {
  const plan = splashPlan(160, 30);
  assert.equal(plan.slash, true);
  const lines = splashLines(160, 30);
  const artRow = lines.find((line) => line.includes('█   █ █████')) ?? '';
  const slashRow = lines[lines.indexOf(artRow) - 2] ?? '';
  assert.ok(slashRow.includes('/'), 'the slash stands two rows above the wordmark');
  const slashColumn = slashRow.indexOf('/');
  const middle = Math.floor((artRow.indexOf('█') + artRow.lastIndexOf('█')) / 2);
  assert.ok(Math.abs(slashColumn - middle) <= 1, 'the slash is centred over the wordmark');
});