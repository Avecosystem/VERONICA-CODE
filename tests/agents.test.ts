import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseAgentTurn, type OrchestratorEvent} from '../src/agents/types.js';
import {Orchestrator, PIPELINE} from '../src/agents/orchestrator.js';
import {adapterFor, anthropicAdapter, geminiAdapter, openAiCompatibleAdapter} from '../src/llm/providers.js';

test('agent turns parse from fenced JSON', () => {
  const turn = parseAgentTurn('```json\n{"thought":"look around","actions":[{"type":"list_dir","path":"src"}]}\n```');
  assert.equal(turn.thought, 'look around');
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0]?.type, 'list_dir');
  assert.equal(turn.actions[0]?.path, 'src');
});

test('agent turns parse from prose with embedded JSON', () => {
  const turn = parseAgentTurn('Sure! {"thought":"write","actions":[{"type":"write_file","path":"a.ts","content":"x"}]} hope that helps');
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0]?.content, 'x');
});

test('unknown actions are dropped and plain text is kept as thought', () => {
  const turn = parseAgentTurn('{"thought":"t","actions":[{"type":"delete_everything"},{"type":"read_file","path":"a.ts"}]}');
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0]?.type, 'read_file');

  const plain = parseAgentTurn('I cannot do that.');
  assert.equal(plain.actions.length, 0);
  assert.equal(plain.thought, 'I cannot do that.');
});

test('the pipeline only moves forward', () => {
  const orchestrator = new Orchestrator({
    client: {} as never,
    workspace: '/tmp',
    gate: {request: async () => false},
    emit: () => undefined,
  });
  assert.equal(orchestrator.canTransitionTo('planner'), true);
  assert.equal(orchestrator.canTransitionTo('coder'), false);
  assert.deepEqual([...PIPELINE], ['planner', 'coder', 'reviewer', 'executor']);
});

test('the orchestrator stops at the first failing stage', async () => {
  const events: string[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async () => {
        throw new Error('provider is down');
      },
    } as never,
    workspace: '/tmp',
    gate: {request: async () => false},
    emit: (event) => events.push(`${event.type}:${'agent' in event ? event.agent : ''}:${'status' in event ? event.status : ''}`),
  });
  await orchestrator.run('do something');
  assert.ok(events.some((event) => event.startsWith('phase:planner:started')));
  assert.ok(events.some((event) => event.startsWith('phase:planner:failed')));
  assert.ok(!events.some((event) => event.startsWith('phase:coder')));
});

test('the openai-compatible adapter builds a chat request', () => {
  const request = openAiCompatibleAdapter.buildChatRequest(
    'https://openrouter.ai/api/v1',
    'key-123',
    'anthropic/claude-sonnet-4.5',
    [{role: 'user', content: 'hello'}],
    {temperature: 0.2, maxTokens: 100},
  );
  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  const headers = request.init.headers as Record<string, string>;
  assert.equal(headers.authorization, 'Bearer key-123');
  const body = JSON.parse(String(request.init.body)) as Record<string, unknown>;
  assert.equal(body.model, 'anthropic/claude-sonnet-4.5');
  assert.equal(body.max_tokens, 100);
});

test('the anthropic adapter separates the system prompt', () => {
  const request = anthropicAdapter.buildChatRequest(
    'https://api.anthropic.com/v1',
    'key-123',
    'claude-sonnet-4-5',
    [
      {role: 'system', content: 'be brief'},
      {role: 'user', content: 'hello'},
    ],
    {},
  );
  assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
  const headers = request.init.headers as Record<string, string>;
  assert.equal(headers['x-api-key'], 'key-123');
  assert.equal(headers['anthropic-version'], '2023-06-01');
  const body = JSON.parse(String(request.init.body)) as Record<string, unknown>;
  assert.equal(body.system, 'be brief');
  assert.equal((body.messages as unknown[]).length, 1);
});

test('the gemini adapter uses a header for the key', () => {
  const request = geminiAdapter.buildChatRequest(
    'https://generativelanguage.googleapis.com/v1beta',
    'key-123',
    'gemini-2.0-flash',
    [{role: 'user', content: 'hello'}],
    {},
  );
  assert.match(request.url, /models\/gemini-2.0-flash:generateContent$/);
  const headers = request.init.headers as Record<string, string>;
  assert.equal(headers['x-goog-api-key'], 'key-123');
  assert.equal(headers.authorization, undefined);
});

test('model catalogues parse in every provider shape', () => {
  const openAi = openAiCompatibleAdapter.parseModelsResponse({
    data: [{id: 'a', context_length: 1000}, {id: 'b'}],
  });
  assert.deepEqual(openAi.map((model) => model.id), ['a', 'b']);
  assert.equal(openAi[0]?.contextLength, 1000);

  const bare = openAiCompatibleAdapter.parseModelsResponse([{id: 'c'}]);
  assert.equal(bare[0]?.id, 'c');

  const gemini = geminiAdapter.parseModelsResponse({
    models: [
      {name: 'models/gemini-2.0-flash', displayName: 'Flash', supportedGenerationMethods: ['generateContent']},
      {name: 'models/embedding-only', supportedGenerationMethods: ['embedContent']},
    ],
  });
  assert.deepEqual(gemini.map((model) => model.id), ['gemini-2.0-flash']);
});

test('adapter lookup falls back to the openai-compatible format', () => {
  assert.equal(adapterFor('openrouter').id, 'openai-compatible');
  assert.equal(adapterFor('custom').id, 'openai-compatible');
  assert.equal(adapterFor('anthropic').id, 'anthropic');
  assert.equal(adapterFor('gemini').id, 'gemini');
});

test('a stage that runs out of turns keeps what the model said', async () => {
  const summaries: string[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async () =>
        JSON.stringify({thought: 'I still need the file list.', actions: [{type: 'list_dir', path: '.'}]}),
    } as never,
    workspace: '/tmp/veronica-nonexistent-workspace',
    gate: {request: async () => false},
    emit: (event) => {
      if (event.type === 'phase' && event.status === 'completed' && event.agent === 'planner') {
        summaries.push(event.detail ?? '');
      }
    },
    plannerTurns: 2,
    maxAgentTurns: 1,
  });
  await orchestrator.run('look around');
  assert.equal(summaries.length, 1);
  assert.ok(summaries[0]?.includes('I still need the file list.'));
  assert.ok(!summaries[0]?.includes('no result'));
});

test('the planner may inspect the workspace before it plans', async () => {
  let calls = 0;
  const orchestrator = new Orchestrator({
    client: {
      chat: async () => {
        calls += 1;
        return JSON.stringify({thought: 'looking', actions: [{type: 'list_dir', path: '.'}]});
      },
    } as never,
    workspace: '/tmp/veronica-nonexistent-workspace',
    gate: {request: async () => false},
    emit: () => undefined,
    plannerTurns: 3,
  });
  await orchestrator.runStage('planner', 'look around');
  assert.equal(calls, 3);
});

test('a declined file is not requested a second time', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'veronica-denied-'));
  const events: OrchestratorEvent[] = [];
  let approvals = 0;
  let coderTurns = 0;

  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        const system = messages.find((message) => message.role === 'system')?.content ?? '';
        if (system.includes('CODER agent')) {
          coderTurns += 1;
          if (coderTurns === 1) {
            const user = messages.find((message) => message.role === 'user')?.content ?? '';
            const plan = /Plan file: ([^\s]+)/.exec(user)?.[1] ?? '';
            return JSON.stringify({thought: 'reading the plan first', actions: [{type: 'read_file', path: plan}]});
          }
          // The model insists on the same file, exactly like a confused one.
          return JSON.stringify({
            thought: 'writing the file',
            actions: [{type: 'write_file', path: 'demo.txt', content: 'hello'}],
          });
        }
        if (system.includes('PLANNER agent')) {
          return JSON.stringify({
            intent: 'build',
            plan: {goal: 'a file', steps: [{file: 'demo.txt', action: 'create', detail: 'the file'}]},
          });
        }
        return JSON.stringify({summary: 'nothing to do'});
      },
    } as never,
    workspace,
    gate: {
      request: async () => {
        approvals += 1;
        return false;
      },
    },
    emit: (event) => events.push(event),
  });

  await orchestrator.run('write demo.txt');

  assert.equal(approvals, 1, 'the user is asked exactly once');
  assert.ok(
    events.some((event) => event.type === 'log' && event.text.includes('you already declined')),
    'the repeat is refused without a second dialog',
  );
  assert.ok(
    events.some((event) => event.type === 'message' && event.text.startsWith('Stopped —')),
    'the stage stops instead of nagging',
  );
  const coder = events.find(
    (event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'completed',
  );
  assert.ok(coder && coder.type === 'phase');
  assert.match(coder.detail ?? '', /stopped/);

  await rm(workspace, {recursive: true, force: true});
});
