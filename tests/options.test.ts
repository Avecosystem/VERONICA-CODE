import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {Orchestrator} from '../src/agents/orchestrator.js';
import {parseAgentTurn, parseOptions, type OrchestratorEvent} from '../src/agents/types.js';
import {optionPickerRows, optionPickerVisible} from '../src/ui/components/OptionPicker.js';

/**
 * The path picker.
 *
 * When the agents find several sensible ways to do the job they hand the
 * options over instead of choosing silently. The first option is
 * pre-selected, the user moves with the arrow keys, and the answer goes back
 * into the Planner's conversation.
 */

function systemOf(messages: {role: string; content: string}[]): string {
  return messages.find((message) => message.role === 'system')?.content ?? '';
}

test('options are read from a list of strings', () => {
  const options = parseOptions(['Static HTML', 'React + Vite']);
  assert.equal(options?.length, 2);
  assert.equal(options?.[0]?.label, 'Static HTML');
});

test('options are read from a list of objects', () => {
  const options = parseOptions([
    {label: 'Static HTML', detail: 'no build step'},
    {title: 'React + Vite', description: 'component based'},
  ]);
  assert.equal(options?.length, 2);
  assert.equal(options?.[0]?.detail, 'no build step');
  assert.equal(options?.[1]?.label, 'React + Vite');
  assert.equal(options?.[1]?.detail, 'component based');
});

test('options are read from an object with an options key', () => {
  const options = parseOptions({options: [{name: 'Rust CLI'}]});
  assert.equal(options?.[0]?.label, 'Rust CLI');
});

test('an empty list of options is no options', () => {
  assert.equal(parseOptions([]), undefined);
  assert.equal(parseOptions('nope'), undefined);
  assert.equal(parseOptions(undefined), undefined);
});

test('the agent turn carries the options', () => {
  const turn = parseAgentTurn('{"intent":"build","options":["a","b"]}');
  assert.equal(turn.options?.length, 2);
});

test('the picker asks for two rows per option', () => {
  const request = {
    id: 'choice-1',
    title: 'How should it be built?',
    options: [
      {label: 'Static HTML', detail: 'no build step'},
      {label: 'React + Vite', detail: 'component based'},
    ],
  };
  const rows = optionPickerRows(request, 2);
  // 2 border + 1 header + 1 title + 2 * 2 options + 1 hints
  assert.equal(rows, 9);
  assert.equal(optionPickerVisible(request, rows), 2);
  // With less room fewer options are shown, but never none.
  assert.equal(optionPickerVisible(request, 6), 1);
  assert.ok(optionPickerVisible(request, 3) >= 1);
});

test('the planner offers the options and the choice goes back into the conversation', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-options-'));
  const events: OrchestratorEvent[] = [];
  const plannerPrompts: string[] = [];
  let plannerCalls = 0;

  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        if (systemOf(messages).includes('PLANNER agent')) {
          plannerCalls += 1;
          plannerPrompts.push(messages.map((message) => message.content).join('\n'));
          if (plannerCalls === 1) {
            return JSON.stringify({
              intent: 'build',
              summary: 'How should the site be built?',
              options: [
                {label: 'Static HTML + CSS', detail: 'no build step'},
                {label: 'React + Vite', detail: 'component based'},
              ],
            });
          }
          return JSON.stringify({
            intent: 'build',
            plan: {goal: 'a site', steps: [{file: 'index.html', action: 'create', detail: 'the page'}]},
          });
        }
        return JSON.stringify({summary: 'done', actions: []});
      },
    } as never,
    workspace,
    gate: {request: async () => false},
    choiceGate: {
      request: async (request) => request.options[1] ?? null,
    },
    emit: (event) => events.push(event),
  });

  try {
    await orchestrator.run('create options for a website');

    const choice = events.find((event) => event.type === 'choice');
    assert.ok(choice && choice.type === 'choice');
    assert.equal(choice.request.options.length, 2);
    assert.equal(choice.request.options[0]?.label, 'Static HTML + CSS', 'the first option is the first one');

    const resolved = events.find((event) => event.type === 'choice-resolved');
    assert.ok(resolved && resolved.type === 'choice-resolved');
    assert.equal(resolved.option?.label, 'React + Vite');

    assert.equal(plannerCalls, 2, 'the planner continues after the choice');
    assert.match(plannerPrompts[1] ?? '', /The user chose "React \+ Vite"/);
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('cancelling the picker ends the run without writing anything', async () => {
  const events: OrchestratorEvent[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async () =>
        JSON.stringify({intent: 'build', summary: 'pick one', options: [{label: 'a'}, {label: 'b'}]}),
    } as never,
    workspace: '/tmp',
    gate: {
      request: async () => {
        throw new Error('nothing may be written');
      },
    },
    choiceGate: {request: async () => null},
    emit: (event) => events.push(event),
  });

  await orchestrator.run('create options');

  const resolved = events.find((event) => event.type === 'choice-resolved');
  assert.ok(resolved && resolved.type === 'choice-resolved');
  assert.equal(resolved.option, null);
  assert.ok(events.some((event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'skipped'));
});
