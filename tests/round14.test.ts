/**
 * Round fourteen — the welcome box, the workspace flag and the folder that is
 * never asked about.
 *
 * The box carries no picture at all now: the rainbow `VERONICA CODE` wordmark
 * stands at the top, and the rest of the band is filled with the session and
 * command cards. The agent flow is gone. The folder rules from round fourteen
 * are unchanged and stay locked here.
 */
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToString} from 'ink';
import {test} from 'node:test';

const {Splash, splashPlan} = await import('../src/ui/components/Splash.js');
const {computeLayout, layoutRows} = await import('../src/ui/layout.js');
const {parseCliArgs, helpText} = await import('../src/cli.js');
const {findSkill} = await import('../src/ui/skills.js');

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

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
      workspace: '/Users/ankanbayen/projects/demo',
    }),
    {columns: width},
  );
  return output.replace(ANSI, '').replace(/\n$/, '').split('\n');
}

/** Read a repository file. */
function readSource(relative: string): string {
  return readFileSync(path.join(repoRoot, relative), 'utf8');
}

test('the box fills the band with the wordmark and the cards', () => {
  const plan = splashPlan(120, 40, true);

  assert.equal(plan.bordered, true, 'the box keeps its border');
  assert.equal(plan.hero, 'wide', 'the wordmark fits');
  assert.equal(plan.cards, 2, 'session + commands cards fit');
  assert.equal(plan.footer, true, 'the one-line hint is drawn');
  assert.equal(plan.rows, 40, 'the box fills the band');
  assert.equal(plan.heroRows + plan.cardRows + plan.footerRows + 2, 40, 'the rows add up');
});

test('the box draws the wordmark, no agent flow, and imports no picture', () => {
  const source = readSource('src/ui/components/Splash.tsx');
  assert.ok(!/CloudMark|cloud/i.test(source), 'the cloud picture is gone from the box');
  assert.ok(!/Mascot|mascot/.test(source), 'no character picture is imported');
  const lines = splashLines(120, 40);
  assert.ok(lines.some((line) => line.includes('VERONICA')), 'the Veronica title is drawn');
  for (const flowText of [
    'reads request, asks one question',
    'reads plan, implements every step',
    'checks result against plan',
    'runs verify command, repairs failures',
  ]) {
    assert.ok(!lines.some((line) => line.includes(flowText)), `agent flow removed: ${flowText}`);
  }
  assert.ok(!source.includes('AgentFlowHeader'), 'the agent flow header is gone');
  assert.ok(
    !lines.some((line) => line.includes('▀') || line.includes('▄')),
    'no half-block picture is drawn',
  );
  assert.ok(lines.some((line) => line.includes('COMMANDS')), 'the commands card is present');
});

test('the session card shows the API, model and mode', () => {
  const lines = splashLines(120, 40);
  const text = lines.join('\n');
  assert.match(text, /API\s+NVIDIA NIM/);
  assert.match(text, /MODEL\s+minimaxai\/minimax-m3/);
  assert.match(text, /MODE\s+Build/);
  assert.ok(lines.some((line) => line.includes('context 128k')), 'the model note is shown');
  assert.ok(lines.some((line) => line.includes('Av Ecosystem')), 'the credit is shown');
});

test('the welcome box draws exactly the rows and columns it was given', () => {
  const sizes: Array<[number, number]> = [
    [120, 40],
    [120, 24],
    [120, 12],
    [80, 30],
    [60, 20],
    [40, 12],
    [120, 4],
    [10, 12],
  ];
  for (const [width, height] of sizes) {
    const lines = splashLines(width, height);
    assert.equal(lines.length, height, `${width}×${height} rows`);
    for (const line of lines) {
      assert.ok(line.length <= width, `${width}×${height} drew ${line.length} columns`);
    }
  }
});

test('a medium terminal uses the stacked hero and keeps the cards', () => {
  const plan = splashPlan(60, 40);
  assert.equal(plan.hero, 'stacked', 'the stacked hero fits');
  assert.equal(plan.cards, 2, 'two cards fit');
  const lines = splashLines(60, 40);
  assert.ok(lines.some((line) => line.includes('VERONICA')), 'the Veronica title is drawn');
  assert.ok(
    !lines.some((line) => line.includes('reads request, asks one question')),
    'the agent flow is not shown',
  );
});

test('a short terminal keeps the cards and shrinks the hero first', () => {
  const short = splashPlan(120, 12);
  assert.equal(short.rows, 12);
  assert.equal(short.hero, 'plain', 'the big hero is the first thing to go');
  assert.equal(short.cards, 2, 'the cards stay');
});

test('the plan never asks for more rows or columns than the terminal has', () => {
  for (const width of [10, 13, 20, 30, 47, 48, 60, 76, 120, 200]) {
    for (const height of [1, 2, 3, 4, 5, 8, 12, 20, 30, 40]) {
      const plan = splashPlan(width, height);
      assert.ok(plan.rows <= height, `${width}×${height} asked for ${plan.rows} rows`);
      // Terminals tall enough for a border (height >= 3) should fill their band
      if (height >= 3 && width > 0) {
        assert.equal(plan.rows, height, `${width}×${height} should fill its band`);
      }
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

test('the plan file path stays on screen while the build runs', async () => {
  const {Sidebar} = await import('../src/ui/components/Sidebar.js');

  const draw = (planPath?: string) =>
    renderToString(
      React.createElement(Sidebar, {
        rows: [],
        task: 'build a website',
        mode: 'Build',
        provider: 'NVIDIA NIM',
        model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        endpoint: 'https://integrate.api.nvidia.com/v1',
        transcriptChars: 0,
        approvals: 0,
        files: [],
        plan: {
          goal: 'ship the page',
          steps: [{action: 'create', detail: 'make the page', file: 'index.html'}],
        },
        ...(planPath ? {planPath} : {}),
        height: 30,
      }),
      {columns: 30},
    ).replace(ANSI, '');

  const withPath = draw('.veronica/plans/2026-12-25T050500Z-build-a-website.md');
  assert.match(withPath, /PLAN/, 'the plan block is there');
  assert.ok(
    withPath.includes('.veronica/plans/'),
    'the path of the Markdown plan file is shown under the plan',
  );

  const withoutPath = draw();
  assert.ok(!withoutPath.includes('.veronica/plans/'), 'nothing is shown when there is no file yet');

  // The app keeps the path for the whole run: it is set from the plan-file
  // event and cleared only when the next run starts.
  const source = readSource('src/ui/App.tsx');
  assert.match(source, /case 'plan-file':\s*\n\s*setPlanPath\(event\.path\)/, 'the event carries the path in');
  assert.match(source, /setPlanPath\(''\)/, 'a new run starts without a path');
  assert.match(source, /\{\.\.\.\(planPath \? \{planPath\} : \{\}\)\}/, 'the sidebar receives it');
});