import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkCommand, checkCommandChain} from '../src/safety/commands.js';
import {parseAgentTurn, type OrchestratorEvent} from '../src/agents/types.js';
import {Orchestrator} from '../src/agents/orchestrator.js';

test('a write reply with raw newlines or bad escapes is still read', () => {
  const raw = `{"thought":"write","actions":[{"type":"write_file","path":"index.html","content":"<h1>Hi</h1>
<p>there</p>	!"}]}`;
  const turn = parseAgentTurn(raw);
  assert.equal(turn.malformed, undefined);
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0]?.type, 'write_file');
  assert.equal(turn.actions[0]?.path, 'index.html');
  assert.equal(turn.actions[0]?.content, '<h1>Hi</h1>\n<p>there</p>\t!');
});

test('an unescaped quote inside a write_file content is salvaged', () => {
  const raw =
    '{"thought":"write","actions":[{"type":"write_file","path":"app.js","content":"const x = "hi"; console.log(\'ok\');"}]}';
  const turn = parseAgentTurn(raw);
  assert.equal(turn.malformed, true);
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0]?.path, 'app.js');
  assert.equal(turn.actions[0]?.content, 'const x = "hi"; console.log(\'ok\');');
});

test('a cut-off reply keeps its complete actions and refuses half a file', () => {
  const twoFiles =
    '{"thought":"two files","actions":[{"type":"write_file","path":"a.txt","content":"one"},{"type":"write_file","path":"b.txt","content":"cut off';
  const two = parseAgentTurn(twoFiles);
  assert.equal(two.malformed, true);
  assert.equal(two.truncated, true);
  assert.equal(two.actions.length, 1);
  assert.equal(two.actions[0]?.path, 'a.txt');
  assert.equal(two.actions[0]?.content, 'one');

  const half = '{"thought":"write","actions":[{"type":"write_file","path":"big.html","content":"<html>cut';
  const cut = parseAgentTurn(half);
  assert.equal(cut.malformed, true);
  assert.equal(cut.truncated, true);
  assert.equal(cut.actions.length, 0, 'a half-written file is never turned into an action');
});

test('plain prose with braces is not treated as a malformed protocol reply', () => {
  const turn = parseAgentTurn('Use {x} for the placeholder.');
  assert.equal(turn.malformed, undefined);
  assert.equal(turn.actions.length, 0);
  assert.equal(turn.thought, 'Use {x} for the placeholder.');
});

test('the command policy allows safe file checks and && chains only', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-chain-'));
  try {
    assert.equal(checkCommand('test -f index.html', workspace).allowed, true);
    assert.equal(checkCommand('echo ready', workspace).allowed, true);
    assert.equal(checkCommand('test -f /etc/passwd', workspace).allowed, false);
    assert.equal(checkCommand('test -f ../outside.txt', workspace).allowed, false);
    assert.equal(
      checkCommandChain('test -f index.html && test -f css/styles.css && echo ready', workspace).allowed,
      true,
    );
    assert.equal(checkCommandChain('npm test && rm -rf /', workspace).allowed, false);
    assert.equal(checkCommandChain('echo hi &&', workspace).allowed, false);
    assert.equal(checkCommandChain('npm test; echo hi', workspace).allowed, false);
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('a malformed Coder reply is retried and the file is really written', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-coder-retry-'));
  const events: OrchestratorEvent[] = [];
  let coderCalls = 0;

  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        const system = messages.find((message) => message.role === 'system')?.content ?? '';
        const user = messages
          .filter((message) => message.role === 'user')
          .map((message) => message.content)
          .join('\n');
        if (system.includes('PLANNER agent')) {
          return JSON.stringify({
            intent: 'build',
            plan: {
              goal: 'a small page',
              steps: [{file: 'index.html', action: 'create', detail: 'the page'}],
              verify: 'test -f index.html && echo ready',
            },
            actions: [],
          });
        }
        if (system.includes('CODER agent')) {
          coderCalls += 1;
          if (coderCalls === 1) {
            // The kind of reply that used to end the Coder stage with nothing
            // on disk: a long HTML write cut off mid-string.
            return '{"thought":"writing","actions":[{"type":"write_file","path":"index.html","content":"<!DOCTYPE html>\n<html>';
          }
          const plan = /Plan file: (\S+)/.exec(user)?.[1] ?? '';
          const last = messages[messages.length - 1]?.content ?? '';
          if (last.startsWith('OK: ')) {
            return JSON.stringify({summary: 'wrote the page', actions: []});
          }
          if (last.startsWith('FILE ')) {
            return JSON.stringify({
              thought: 'writing the page',
              actions: [
                {type: 'read_file', path: plan},
                {type: 'write_file', path: 'index.html', content: '<h1>Hello</h1>\n'},
              ],
            });
          }
          return JSON.stringify({actions: [{type: 'read_file', path: plan}]});
        }
        if (system.includes('REVIEWER agent')) {
          return JSON.stringify({summary: 'looks good', actions: []});
        }
        if (system.includes('EXECUTOR agent')) {
          if (!user.includes('COMMAND test -f index.html')) {
            const plan = /Plan file: (\S+)/.exec(user)?.[1] ?? '';
            return JSON.stringify({
              actions: [
                {type: 'read_file', path: plan},
                {type: 'run_command', command: 'test -f index.html && echo ready'},
              ],
            });
          }
          return JSON.stringify({summary: 'verified', actions: []});
        }
        return JSON.stringify({summary: 'done', actions: []});
      },
    } as never,
    workspace,
    gate: {request: async () => true},
    emit: (event) => events.push(event),
    repoMap: false,
  });

  try {
    await orchestrator.run('make a page in index.html');
    assert.equal(coderCalls, 4, 'the malformed reply was sent back before the write');
    assert.equal(fs.readFileSync(path.join(workspace, 'index.html'), 'utf8'), '<h1>Hello</h1>\n');
    const logs = events.filter((event) => event.type === 'log').map((event) => event.text);
    assert.ok(logs.some((text) => text.includes('not valid JSON') || text.includes('cut off')), 'the retry is visible');
    assert.ok(
      !events.some((event) => event.type === 'message' && event.agent === 'coder' && event.text.includes('"write_file"')),
      'the broken JSON is not printed as the Coder thought',
    );
    const done = events.find((event) => event.type === 'done');
    assert.ok(done && done.type === 'done' && done.summary.includes('index.html'));
    assert.ok(done.summary.includes('Verification commands run: 1'));
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});
