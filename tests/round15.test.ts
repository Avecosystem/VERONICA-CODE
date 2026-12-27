import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {computeLayout, layoutRows, PROMPT_CARD_ROWS} = await import('../src/ui/layout.js');
const {tabLabel, visibleTabs, TAB_TITLE_MAX} = await import('../src/ui/components/SessionTabs.js');
const {Orchestrator} = await import('../src/agents/orchestrator.js');
const {findSkill, SKILLS} = await import('../src/ui/skills.js');

function readSource(relative: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relative), 'utf8');
}

test('the prompt card is vertically separated from the transcript and the hints', () => {
  assert.equal(PROMPT_CARD_ROWS, 4);
  const prompt = readSource('src/ui/components/PromptCard.tsx');
  const spacers = prompt.match(/<Box height=\{1\} \/>/g) ?? [];
  assert.equal(spacers.length, 2, 'one blank row above and one below the two text rows');

  const layout = computeLayout({rows: 40, columns: 120, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(layout.promptRows, 4, 'the layout reserves the four rows of the card');
  assert.ok(layoutRows(layout) <= 40);
});

test('the tab bar has its own row at the top and is counted by the layout', () => {
  const tall = computeLayout({rows: 40, columns: 120, paletteOpen: false, pickerOpen: false, approvalRows: 0});
  assert.equal(tall.tabsRows, 1);
  assert.equal(
    layoutRows(tall),
    tall.tabsRows +
      tall.topRows +
      tall.pipelineRows +
      tall.transcriptRows +
      tall.paletteRows +
      tall.pickerRows +
      tall.providerPickerRows +
      tall.choiceRows +
      tall.promptRows +
      tall.hintsRows +
      tall.footerRows +
      tall.approvalRows,
  );
  for (const [columns, rows] of [[120, 40], [80, 24], [40, 12], [20, 8], [10, 5]] as [number, number][]) {
    const layout = computeLayout({rows, columns, paletteOpen: false, pickerOpen: false, approvalRows: 0});
    assert.ok(layoutRows(layout) <= rows, `${columns}×${rows} must still fit`);
    assert.equal(layout.promptRows, 4, 'the prompt card is never dropped for the tab bar');
  }
});

test('every tab is numbered and long titles are cut, not wrapped', () => {
  const label = tabLabel(0, 'Build the landing page for the new product launch');
  assert.match(label, /^ 1 /);
  assert.ok(label.length <= TAB_TITLE_MAX + 5, `tab label is too long: ${label}`);
  assert.ok(label.endsWith('… '), 'a cut title ends with an ellipsis');
  assert.equal(tabLabel(2, '').trim(), '3 Session 3');
});

test('the tab strip keeps the active tab on screen and marks hidden sides', () => {
  const labels = Array.from({length: 12}, (_, index) => tabLabel(index, `Session ${index + 1}`));
  const first = visibleTabs(labels, 0, 40);
  assert.equal(first.start, 0);
  assert.equal(first.moreLeft, false);
  assert.ok(first.moreRight, 'twelve tabs cannot fit in 40 columns');
  const middle = visibleTabs(labels, 6, 40);
  assert.ok(middle.start <= 6 && 6 < middle.end, 'the active tab is inside the window');
  assert.equal(middle.moreLeft, true);
  assert.equal(middle.moreRight, true);
  const wide = visibleTabs(labels, 6, 200);
  assert.equal(wide.start, 0);
  assert.equal(wide.end, labels.length, 'a wide terminal shows every tab');
  const width = labels.slice(first.start, first.end).reduce((sum, label) => sum + label.length + 1, 0);
  assert.ok(width <= 40, `the visible tabs fit the terminal (${width})`);
});

test('the app wires session tabs, keys and separate state into the screen', () => {
  const app = readSource('src/ui/App.tsx');
  assert.match(app, /<SessionTabs/);
  assert.match(app, /key\.ctrl && typed === 't'/);
  assert.match(app, /key\.ctrl && typed === 'n'/);
  assert.match(app, /conversationRef/);
  assert.match(app, /history: conversationRef\.current\.slice\(-12\)/);
  const tabs = readSource('src/ui/components/SessionTabs.tsx');
  assert.ok(tabs.includes('backgroundColor={theme.orange}'), 'the active tab is in the brand colour');
  assert.ok(tabs.includes('ctrl+t new'), 'the strip hints at opening a new tab');
});

test('the /session skill lists, opens, switches, renames and closes tabs', async () => {
  const skill = findSkill('session');
  assert.ok(skill, '/session is registered');
  assert.ok(SKILLS.some((entry) => entry.name === 'session'));
  const calls: string[] = [];
  const lines: string[] = [];
  const context = {
    emit: (kind: string, text: string) => {
      if (kind === 'error') calls.push(`error:${text}`);
      else lines.push(text);
    },
    sessions: () => [
      {id: 1, title: 'Session 1', active: true},
      {id: 2, title: 'Build a site', active: false},
    ],
    newSession: () => calls.push('new'),
    switchSession: (target: string) => {
      calls.push(`switch:${target}`);
      return target !== 'missing';
    },
    nextSession: (delta?: number) => calls.push(`next:${delta ?? 1}`),
    closeSession: (target?: string) => calls.push(`close:${target ?? ''}`),
    renameSession: (title: string) => calls.push(`rename:${title}`),
  } as never;

  await skill.run(context, '');
  assert.equal(lines.length, 3, 'the list shows the tabs and the hint line');
  assert.match(lines[0] ?? '', /● 1\. Session 1/);
  assert.match(lines[1] ?? '', /2\. Build a site/);

  await skill.run(context, 'new');
  await skill.run(context, 'next');
  await skill.run(context, 'prev');
  await skill.run(context, '2');
  await skill.run(context, 'rename My tab');
  await skill.run(context, 'close 2');
  await skill.run(context, 'missing');
  assert.deepEqual(calls, [
    'new',
    'next:1',
    'next:-1',
    'switch:2',
    'rename:My tab',
    'close:2',
    'switch:missing',
    'error:No session "missing". Use /session to see the open sessions.',
  ]);
});

test('the Planner reads the conversation of its own tab and reports its reply', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-memory-'));
  const conversations: {role: string; content: string}[][] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        conversations.push(messages);
        return JSON.stringify({intent: 'answer', answer: 'Your name is Ankan — as you told me in this tab.'});
      },
    } as never,
    workspace,
    gate: {
      request: async () => {
        throw new Error('a conversation must not ask for a file write');
      },
    },
    emit: () => undefined,
    repoMap: false,
    history: [
      {role: 'user', content: 'My name is Ankan.'},
      {role: 'assistant', content: 'Nice to meet you, Ankan.'},
    ],
  });
  try {
    await orchestrator.run('What is my name?');
    assert.equal(conversations.length, 1);
    const sent = conversations[0] ?? [];
    const contents = sent.map((message) => message.content);
    assert.ok(contents.some((text) => text.includes('My name is Ankan.')), 'earlier user turn is sent');
    assert.ok(contents.some((text) => text.includes('Nice to meet you')), 'earlier reply is sent');
    const earlier = sent.findIndex((message) => message.content.includes('My name is Ankan.'));
    const current = sent.findIndex((message) => message.content.includes('What is my name?'));
    assert.ok(earlier >= 0 && earlier < current, 'the history comes before the new question');
    assert.match(orchestrator.conversationReply, /Ankan/);
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});
