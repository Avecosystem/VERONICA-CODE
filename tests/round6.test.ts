import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {rainbowColors, RAINBOW, logoWidth, renderLogo} = await import('../src/ui/logo.js');
const {bootLogoWidth} = await import('../src/ui/components/BootScreen.js');
const {providerEntries, filterProviders, providerPickerRows} = await import('../src/ui/components/ProviderPicker.js');
const {parseAgentTurn} = await import('../src/agents/types.js');
const {Orchestrator} = await import('../src/agents/orchestrator.js');
const {McpClient, parseTools, flattenContent} = await import('../src/mcp/client.js');
const {computeLayout, layoutRows} = await import('../src/ui/layout.js');
type OrchestratorEvent = import('../src/agents/types.js').OrchestratorEvent;

/**
 * Round six: the rainbow banner, the question before the work, the self-healing
 * loop, the provider picker and the browser MCP.
 */

function systemOf(messages: {role: string; content: string}[]): string {
  return messages.find((message) => message.role === 'system')?.content ?? '';
}

test('the wordmark walks through the whole rainbow', () => {
  const colors = rainbowColors(RAINBOW.length);
  assert.deepEqual(colors, [...RAINBOW], 'the seven stops are the seven colours');

  const wide = rainbowColors(40);
  assert.equal(wide.length, 40);
  assert.equal(new Set(wide).size, 40, 'every column has its own colour');
  assert.match(wide[0] ?? '', /^#[0-9A-F]{6}$/);
  assert.match(wide[39] ?? '', /^#[0-9A-F]{6}$/);
});

test('the startup banner shows the big wordmark', () => {
  const art = renderLogo('VERONICA CODE');
  assert.equal(art.length, 5, 'the wordmark is five rows high');
  assert.equal(logoWidth('VERONICA CODE'), bootLogoWidth());
  assert.ok(bootLogoWidth() > 60, 'the wordmark is wide');
  assert.match(art[0] ?? '', /█/, 'the wordmark is drawn with blocks');
});

test('the provider picker lists the presets and accepts any endpoint', () => {
  const entries = providerEntries();
  assert.ok(entries.length >= 15, `only ${entries.length} providers are known`);
  assert.ok(entries.some((entry) => entry.id === 'openrouter'));
  assert.ok(entries.some((entry) => entry.id === 'groq'));

  const groq = filterProviders(entries, 'groq');
  assert.equal(groq.length, 1);
  assert.equal(groq[0]?.id, 'groq');

  const custom = filterProviders(entries, 'https://api.example-gateway.test/v1');
  assert.equal(custom.length, 1, 'a URL is not filtered, it becomes an endpoint');
  assert.equal(custom[0]?.id, 'custom-url');
  assert.equal(custom[0]?.baseUrl, 'https://api.example-gateway.test/v1');
  assert.equal(custom[0]?.custom, true);

  assert.ok(providerPickerRows(6) > 6, 'the picker needs a border and a hint');
});

test('the layout counts the provider picker and keeps the prompt for a question', () => {
  const withPicker = computeLayout({
    rows: 40,
    columns: 120,
    paletteOpen: false,
    pickerOpen: false,
    providerPickerOpen: true,
    approvalRows: 0,
  });
  assert.ok(withPicker.providerPickerRows > 0);
  assert.ok(layoutRows(withPicker) <= 40, 'the bands still fit in the terminal');

  const withQuestion = computeLayout({
    rows: 40,
    columns: 120,
    paletteOpen: false,
    pickerOpen: false,
    questionOpen: true,
    approvalRows: 0,
  });
  assert.equal(withQuestion.promptRows, 2, 'the answer is typed into the prompt');
});

test('the planner asks one question before it plans anything', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-question-'));
  const events: OrchestratorEvent[] = [];
  const conversations: {role: string; content: string}[][] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        conversations.push(messages);
        const system = systemOf(messages);
        const last = messages.at(-1)?.content ?? '';
        if (system.includes('PLANNER agent')) {
          if (last.includes('The user answered')) {
            return JSON.stringify({
              intent: 'build',
              plan: {goal: 'a landing page', steps: [{file: 'index.html', action: 'create', detail: 'the page'}]},
            });
          }
          return JSON.stringify({
            intent: 'confirm',
            answer: 'Which stack should the site use — plain HTML or React?',
          });
        }
        return JSON.stringify({summary: 'nothing to do here', actions: []});
      },
    } as never,
    workspace,
    gate: {
      request: async () => {
        throw new Error('nothing may be written before the answer');
      },
    },
    questionGate: {
      request: async () => 'plain HTML, no framework',
    },
    emit: (event) => events.push(event),
  });

  try {
    await orchestrator.run('make me a website');

    const question = events.find((event) => event.type === 'question');
    assert.ok(question, 'the planner must ask a question');
    assert.match(
      question.type === 'question' ? question.request.question : '',
      /Which stack should the site use/,
    );
    assert.ok(
      events.some((event) => event.type === 'question-resolved' && event.answer === 'plain HTML, no framework'),
      'the answer comes back',
    );

    const plannerTurns = conversations.filter((messages) => systemOf(messages).includes('PLANNER agent'));
    assert.ok(plannerTurns.length >= 2, 'the planner continues after the answer');
    assert.ok(
      plannerTurns.some((messages) =>
        messages.some((message) => message.content.includes('plain HTML, no framework')),
      ),
      'the answer is part of the conversation',
    );
    assert.ok(
      events.some((event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'started'),
      'the pipeline continues after the answer',
    );
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('the executor repairs a failed command and runs it again', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-repair-'));
  const events: OrchestratorEvent[] = [];
  const approvals: string[] = [];
  // 0 = the first attempt, 1 = the repair pass, 2 = the report.
  let phase = 0;

  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        const system = systemOf(messages);
        if (!system.includes('EXECUTOR agent')) {
          return JSON.stringify({summary: 'done', actions: []});
        }
        const last = messages.at(-1)?.content ?? '';
        if (phase === 0) {
          phase = 1;
          return JSON.stringify({
            summary: 'running the tests',
            actions: [{type: 'run_command', command: 'npm test', reason: 'the verification command'}],
          });
        }
        if (phase >= 2) {
          return JSON.stringify({summary: 'the tests pass now', actions: []});
        }
        phase = 2;
        // The repair pass: the missing package.json is the cause of the
        // failure, so it is written and the command runs again.
        assert.match(last, /FAILED/, 'the executor sees the failure');
        return JSON.stringify({
          summary: 'fixed the manifest and ran the tests again',
          actions: [
            {
              type: 'write_file',
              path: 'package.json',
              content: JSON.stringify({name: 'demo', version: '1.0.0', scripts: {test: 'node --version'}}, null, 2),
            },
            {type: 'run_command', command: 'npm test', reason: 'the verification command again'},
          ],
        });
      },
    } as never,
    workspace,
    gate: {
      request: async (request) => {
        approvals.push(request.title);
        return true;
      },
    },
    emit: (event) => events.push(event),
  });

  await orchestrator.run('fix the project');

  const repairs = events.filter((event) => event.type === 'repair');
  assert.ok(repairs.length >= 1, 'the failure starts a repair');
  assert.ok(repairs.length <= 3, 'the repair budget is never exceeded');
  assert.ok(
    events.some((event) => event.type === 'message' && event.text.includes('the tests pass now')),
    'the executor reports the repair',
  );
  assert.ok(
    fs.existsSync(path.join(workspace, 'package.json')),
    'the repair pass is allowed to write the file that fixes the cause',
  );
  assert.ok(approvals.some((title) => title.includes('command')), 'every command is still approved');
});

test('the executor may not write outside the repair pass', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-nowrite-'));
  const events: OrchestratorEvent[] = [];
  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        if (!systemOf(messages).includes('EXECUTOR agent')) {
          return JSON.stringify({summary: 'done', actions: []});
        }
        return JSON.stringify({
          summary: 'writing a file',
          actions: [{type: 'write_file', path: 'index.html', content: '<h1>hi</h1>'}],
        });
      },
    } as never,
    workspace,
    gate: {request: async () => true},
    emit: (event) => events.push(event),
  });

  await orchestrator.run('write the page');
  assert.ok(
    !fs.existsSync(path.join(workspace, 'index.html')),
    'the executor writes only while it repairs a failed command',
  );
  assert.ok(
    events.some((event) => event.type === 'log' && event.text.includes('BLOCKED')),
    'the blocked write is reported',
  );
});

test('an mcp action is read from the agent turn', () => {
  const turn = parseAgentTurn(
    JSON.stringify({
      actions: [
        {
          type: 'mcp_call',
          server: 'browser',
          tool: 'browser_navigate',
          arguments: {url: 'http://127.0.0.1:4173/'},
        },
      ],
    }),
  );
  assert.equal(turn.actions.length, 1);
  const action = turn.actions[0];
  assert.equal(action?.type, 'mcp_call');
  assert.equal(action?.server, 'browser');
  assert.equal(action?.tool, 'browser_navigate');
  assert.equal(action?.arguments?.url, 'http://127.0.0.1:4173/');
});

test('the mcp client talks to a server over stdio', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-mcp-'));
  const script = path.join(folder, 'fake-server.mjs');
  fs.writeFileSync(
    script,
    [
      "import readline from 'node:readline';",
      'const rl = readline.createInterface({input: process.stdin});',
      "const send = (id, result) => process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, result}) + '\\n');",
      "rl.on('line', (line) => {",
      '  const text = line.trim();',
      '  if (!text) return;',
      '  let message;',
      '  try { message = JSON.parse(text); } catch { return; }',
      '  if (message.id === undefined) return;',
      "  if (message.method === 'initialize') { send(message.id, {protocolVersion: '2024-11-05', capabilities: {tools: {}}}); return; }",
      "  if (message.method === 'tools/list') { send(message.id, {tools: [{name: 'browser_navigate', description: 'open a page'}]}); return; }",
      "  if (message.method === 'tools/call') { send(message.id, {content: [{type: 'text', text: 'opened ' + (message.params.arguments.url || '')}]}); return; }",
      "  process.stdout.write(JSON.stringify({jsonrpc: '2.0', id: message.id, error: {code: -32601, message: 'unknown method'}}) + '\\n');",
      '});',
    ].join('\n'),
  );

  const client = new McpClient({name: 'fake', command: process.execPath, args: [script]});
  try {
    await client.start();
    assert.equal(client.running, true);
    assert.equal(client.availableTools.length, 1);
    assert.equal(client.availableTools[0]?.name, 'browser_navigate');

    const result = await client.callTool('browser_navigate', {url: 'http://127.0.0.1:4173/'});
    assert.equal(result.isError, false);
    assert.match(result.text, /opened http:\/\/127\.0\.0\.1:4173\//);
  } finally {
    await client.stop();
  }
  assert.equal(client.running, false);
});

test('the mcp answers are read forgivingly', () => {
  const tools = parseTools({
    tools: [
      {name: 'browser_navigate', description: 'open a page', inputSchema: {type: 'object'}},
      {name: ''},
      'nonsense',
    ],
  });
  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.name, 'browser_navigate');
  assert.equal(tools[0]?.description, 'open a page');

  assert.equal(flattenContent({content: [{type: 'text', text: 'hello'}]}), 'hello');
  assert.equal(flattenContent({text: 'plain'}), 'plain');
  assert.equal(flattenContent(null), '');
});
