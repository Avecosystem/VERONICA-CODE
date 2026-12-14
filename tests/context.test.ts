import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {Orchestrator} from '../src/agents/orchestrator.js';
import type {ChatMessage} from '../src/llm/types.js';

/** A fake client that records every prompt and answers once. */
function captureClient(reply: string): {chat: (messages: ChatMessage[]) => Promise<string>; seen: string[]} {
  const seen: string[] = [];
  return {
    seen,
    chat: async (messages) => {
      seen.push(messages.filter((message) => message.role === 'user').map((message) => message.content).join('\n'));
      return reply;
    },
  };
}

function sandbox(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-context-'));
}

test('the agents read AGENTS.md and .veronica/instructions.md', async () => {
  const workspace = sandbox();
  fs.writeFileSync(path.join(workspace, 'AGENTS.md'), 'Build with npm test. Use tabs.');
  fs.mkdirSync(path.join(workspace, '.veronica'), {recursive: true});
  fs.writeFileSync(path.join(workspace, '.veronica', 'instructions.md'), 'Never commit secrets.');

  const client = captureClient(JSON.stringify({intent: 'answer', answer: 'ok'}));
  const orchestrator = new Orchestrator({
    client: client as never,
    workspace,
    gate: {request: async () => false},
    emit: () => undefined,
  });
  await orchestrator.runStage('planner', 'hi');

  assert.match(client.seen[0] ?? '', /Build with npm test\. Use tabs\./);
  assert.match(client.seen[0] ?? '', /Never commit secrets\./);
});

test('an @file mention is expanded once, with the file content', async () => {
  const workspace = sandbox();
  fs.writeFileSync(path.join(workspace, 'notes.md'), 'the answer is 42');
  const client = captureClient(JSON.stringify({intent: 'answer', answer: 'ok'}));
  const orchestrator = new Orchestrator({
    client: client as never,
    workspace,
    gate: {request: async () => false},
    emit: () => undefined,
  });
  await orchestrator.runStage('planner', 'summarise @notes.md');

  assert.match(client.seen[0] ?? '', /Referenced files:/);
  assert.match(client.seen[0] ?? '', /the answer is 42/);
});

test('a mention of a missing file is left alone and does not crash', async () => {
  const workspace = sandbox();
  const client = captureClient(JSON.stringify({intent: 'answer', answer: 'ok'}));
  const orchestrator = new Orchestrator({
    client: client as never,
    workspace,
    gate: {request: async () => false},
    emit: () => undefined,
  });
  await orchestrator.runStage('planner', 'read @does-not-exist.md');
  assert.doesNotMatch(client.seen[0] ?? '', /Referenced files:/);
});

test('a sensitive @file mention is refused by the path guard', async () => {
  const workspace = sandbox();
  fs.writeFileSync(path.join(workspace, '.env'), 'API_KEY=sk-secret');
  const client = captureClient(JSON.stringify({intent: 'answer', answer: 'ok'}));
  const orchestrator = new Orchestrator({
    client: client as never,
    workspace,
    gate: {request: async () => false},
    emit: () => undefined,
  });
  await orchestrator.runStage('planner', 'read @.env');
  assert.doesNotMatch(client.seen[0] ?? '', /sk-secret/);
});
