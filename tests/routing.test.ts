import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {Orchestrator} from '../src/agents/orchestrator.js';
import {formatPlan, parseAgentTurn, parsePlan} from '../src/agents/types.js';
import type {OrchestratorEvent} from '../src/agents/types.js';

function systemOf(messages: {role: string; content: string}[]): string {
  return messages.find((message) => message.role === 'system')?.content ?? '';
}

test('the planner intent is read from the agent turn', () => {
  assert.equal(parseAgentTurn('{"intent":"answer","answer":"hi"}').intent, 'answer');
  assert.equal(parseAgentTurn('{"intent":"build"}').intent, 'build');
  assert.equal(parseAgentTurn('{"intent":"clarify"}').intent, 'clarify');
  // Models are not always exact about the wording.
  assert.equal(parseAgentTurn('{"intent":"build_task"}').intent, 'build');
  assert.equal(parseAgentTurn('{"intent":"question"}').intent, 'answer');
  assert.equal(parseAgentTurn('{"intent":"nonsense"}').intent, undefined);
  assert.equal(parseAgentTurn('{}').intent, undefined);
});

test('the answer of the planner is read from the agent turn', () => {
  const turn = parseAgentTurn('{"intent":"answer","answer":"I can build that BMW site."}');
  assert.equal(turn.answer, 'I can build that BMW site.');
});

test('a structured plan is read and rendered for the other agents', () => {
  const turn = parseAgentTurn(
    JSON.stringify({
      intent: 'build',
      plan: {
        goal: 'A one page BMW site',
        steps: [
          {file: 'index.html', action: 'create', detail: 'the hero section with the car'},
          {file: 'style.css', action: 'create', detail: 'the layout and the colours'},
        ],
        verify: 'npm test',
      },
    }),
  );
  assert.equal(turn.intent, 'build');
  const plan = turn.plan;
  assert.ok(plan);
  assert.equal(plan.goal, 'A one page BMW site');
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[0]?.file, 'index.html');
  assert.equal(plan.verify, 'npm test');

  const text = formatPlan(plan);
  assert.match(text, /Goal: A one page BMW site/);
  assert.match(text, /1\. \[create\] index\.html — the hero section with the car/);
  assert.match(text, /2\. \[create\] style\.css/);
  assert.match(text, /Verify with: npm test/);
});

test('a plan written as plain prose still reaches the coder', () => {
  const plan = parsePlan('Make a landing page in index.html');
  assert.ok(plan);
  assert.equal(plan.goal, 'Make a landing page in index.html');
  assert.equal(plan.steps.length, 0);
  assert.match(formatPlan(plan), /Goal: Make a landing page in index\.html/);
});

test('a plan with string steps is read', () => {
  const plan = parsePlan({goal: 'site', steps: ['write index.html', 'write style.css']});
  assert.ok(plan);
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[1]?.detail, 'write style.css');
});

test('a question is answered by the planner and never reaches the coder', async () => {
  const events: OrchestratorEvent[] = [];
  let coderCalls = 0;
  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        if (systemOf(messages).includes('PLANNER agent')) {
          return JSON.stringify({
            intent: 'answer',
            answer: 'Hi! I can build a BMW website — tell me which model and I will plan it.',
          });
        }
        coderCalls += 1;
        return JSON.stringify({summary: 'the coder must not run', actions: []});
      },
    } as never,
    workspace: '/tmp',
    gate: {
      request: async () => {
        throw new Error('nothing may be written for a question');
      },
    },
    emit: (event) => events.push(event),
  });

  await orchestrator.run('hi');

  assert.equal(coderCalls, 0);
  assert.ok(events.some((event) => event.type === 'message' && event.text.includes('BMW website')));
  assert.ok(
    events.some((event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'skipped'),
    'the coder must be skipped',
  );
  assert.ok(
    !events.some((event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'started'),
    'the coder must not start',
  );
  assert.ok(
    events.some((event) => event.type === 'done' && event.summary.startsWith('Answered by the Planner')),
    'the run ends with the answer',
  );
});

test('a vague request asks one question instead of planning', async () => {
  const events: OrchestratorEvent[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async () =>
        JSON.stringify({intent: 'clarify', answer: 'Which car should the site show — the M3 or the M4?'}),
    } as never,
    workspace: '/tmp',
    gate: {request: async () => false},
    emit: (event) => events.push(event),
  });

  await orchestrator.run('make something');

  assert.ok(events.some((event) => event.type === 'message' && event.text.includes('M3 or the M4')));
  assert.ok(events.some((event) => event.type === 'phase' && event.agent === 'executor' && event.status === 'skipped'));
});

test('a build request walks the whole pipeline and the coder gets the plan', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-routing-'));
  const events: OrchestratorEvent[] = [];
  const coderPrompts: string[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        const system = systemOf(messages);
        if (system.includes('PLANNER agent')) {
          return JSON.stringify({
            intent: 'build',
            plan: {
              goal: 'A BMW landing page',
              steps: [{file: 'index.html', action: 'create', detail: 'the hero section'}],
              verify: 'npm test',
            },
          });
        }
        if (system.includes('CODER agent')) {
          const user = messages.find((message) => message.role === 'user')?.content ?? '';
          coderPrompts.push(user);
          return JSON.stringify({summary: 'wrote index.html', actions: []});
        }
        return JSON.stringify({summary: 'all good', actions: []});
      },
    } as never,
    workspace,
    gate: {request: async () => false},
    emit: (event) => events.push(event),
  });

  try {
    await orchestrator.run('make a BMW website');

    assert.equal(coderPrompts.length, 1);
    assert.match(coderPrompts[0] ?? '', /index\.html/);
    assert.match(coderPrompts[0] ?? '', /Verify with: npm test/);
    assert.match(coderPrompts[0] ?? '', /Plan file: \.veronica\/plans\//);
    assert.ok(events.some((event) => event.type === 'phase' && event.agent === 'executor' && event.status === 'completed'));
    assert.ok(!events.some((event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'skipped'));
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('the first planner turn has a shorter fuse than the rest of the pipeline', async () => {
  const options: {timeoutMs?: number; retries?: number}[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async (_messages: {role: string; content: string}[], requestOptions: {timeoutMs?: number; retries?: number}) => {
        options.push(requestOptions);
        return JSON.stringify({intent: 'answer', answer: 'ok'});
      },
    } as never,
    workspace: '/tmp',
    gate: {request: async () => false},
    emit: () => undefined,
  });

  await orchestrator.run('hi');

  assert.equal(options.length, 1);
  assert.equal(options[0]?.timeoutMs, 60_000);
  assert.equal(options[0]?.retries, 1);
});
