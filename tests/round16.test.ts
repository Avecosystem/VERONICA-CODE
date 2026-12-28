import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {
  checkTargetFiles,
  collectPlanTargets,
  extractExplicitPaths,
  normalizeTargetPath,
  targetFileNotice,
} = await import('../src/agents/targetFiles.js');
const {renderPlanMarkdown} = await import('../src/agents/planFile.js');
const {Orchestrator} = await import('../src/agents/orchestrator.js');
const {SYSTEM_PROMPTS, plannerUserPrompt} = await import('../src/agents/prompts.js');
import type {OrchestratorEvent} from '../src/agents/types.js';

function systemOf(messages: {role: string; content: string}[]): string {
  return messages.find((message) => message.role === 'system')?.content ?? '';
}

test('a path written in the request is found and normalised safely', () => {
  assert.deepEqual(extractExplicitPaths('build a page in src/app.js and ./style.css'), [
    'src/app.js',
    'style.css',
  ]);
  assert.deepEqual(extractExplicitPaths('create index.html for my portfolio'), ['index.html']);
  assert.deepEqual(extractExplicitPaths('make a website for example.com'), [], 'a domain is not a file');
  assert.deepEqual(
    extractExplicitPaths('look at https://example.com/pic.png and build a page'),
    [],
    'a URL is not a workspace file',
  );
  assert.deepEqual(extractExplicitPaths('write ../outside.txt'), [], 'a path cannot leave the workspace');
  assert.equal(normalizeTargetPath('./src\\app.ts'), 'src/app.ts');
  assert.equal(normalizeTargetPath('/etc/passwd'), null);
  assert.equal(normalizeTargetPath('~/notes.md'), null);
  assert.equal(normalizeTargetPath('a/../b.js'), null);
});

test('the plan names every target file, including a path from the user', () => {
  const targets = collectPlanTargets(
    {
      goal: 'a page',
      steps: [{file: 'index.html', action: 'create', detail: 'the page'}],
    },
    'put the styles in ./styles.css',
  );
  assert.deepEqual(targets, ['index.html', 'styles.css']);

  const markdown = renderPlanMarkdown({
    task: 'build src/app.js',
    plan: {goal: 'the app', steps: [{file: 'src/app.js', action: 'create', detail: 'all of it'}]},
    createdAt: new Date(Date.UTC(2026, 11, 27, 10, 0, 0)),
  });
  assert.match(markdown, /## Target files\n\n- `src\/app\.js`/);
});

test('an existing file is checked and a missing file is announced as new', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-targets-'));
  try {
    fs.mkdirSync(path.join(workspace, 'src'));
    fs.writeFileSync(path.join(workspace, 'src', 'old.js'), 'console.log("hi");\n');
    const checks = checkTargetFiles(workspace, ['src/old.js', 'src/new.js', '../escape.js']);
    assert.equal(checks.length, 2, 'the escaping path is refused');
    assert.equal(checks[0]?.exists, true);
    const size = Buffer.byteLength('console.log("hi");\n');
    assert.equal(checks[0]?.bytes, size);
    assert.match(targetFileNotice(checks[0]!), new RegExp(`existing file \\(${size} bytes\\), checked`));
    assert.equal(checks[1]?.exists, false);
    assert.match(targetFileNotice(checks[1]!), /new file, it will be created/);
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('the prompts tell the planner and coder where the code goes', () => {
  const planner = SYSTEM_PROMPTS.planner;
  assert.match(planner, /Tell the user exactly which file\(s\) you will work on/);
  assert.match(planner, /Check it first: read_file when it exists/);
  assert.match(planner, /complete code for the user's request/);
  const coder = SYSTEM_PROMPTS.coder;
  assert.match(coder, /all the code\s+for the request goes into that exact file/);
  assert.match(coder, /If a target file already exists, read it before writing/);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-targets-prompt-'));
  try {
    fs.writeFileSync(path.join(workspace, 'old.js'), 'let a = 1;\n');
    const prompt = plannerUserPrompt('update old.js', workspace);
    assert.match(prompt, /Explicit file path\(s\) the user named/);
    assert.match(prompt, /old\.js: exists \(11 bytes\)/);
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('the orchestrator announces and checks target files before the coder starts', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-targets-run-'));
  fs.writeFileSync(path.join(workspace, 'index.html'), '<h1>old</h1>');
  const events: OrchestratorEvent[] = [];
  const plannerPrompts: string[] = [];
  const coderPrompts: string[] = [];
  const approvals: string[] = [];
  let coderTurns = 0;

  const orchestrator = new Orchestrator({
    client: {
      chat: async (messages: {role: string; content: string}[]) => {
        const system = systemOf(messages);
        const user = messages.filter((message) => message.role === 'user').map((message) => message.content).join('\n');
        if (system.includes('PLANNER agent')) {
          plannerPrompts.push(user);
          return JSON.stringify({
            intent: 'build',
            plan: {
              goal: 'a small page',
              steps: [
                {file: 'index.html', action: 'update', detail: 'replace the page'},
                {file: 'src/app.js', action: 'create', detail: 'all the code'},
              ],
            },
          });
        }
        if (system.includes('CODER agent')) {
          coderPrompts.push(user);
          coderTurns += 1;
          if (coderTurns === 1) {
            const plan = /Plan file: (\S+)/.exec(user)?.[1] ?? '';
            return JSON.stringify({
              actions: [
                {type: 'read_file', path: plan},
                {type: 'read_file', path: 'index.html'},
                {type: 'write_file', path: 'index.html', content: '<h1>new</h1>'},
                {type: 'write_file', path: 'src/app.js', content: 'console.log("ok");'},
              ],
            });
          }
          return JSON.stringify({summary: 'wrote the files', actions: []});
        }
        if (system.includes('REVIEWER agent')) return JSON.stringify({summary: 'looks good', actions: []});
        return JSON.stringify({thought: 'checked', summary: 'done', actions: []});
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
    repoMap: false,
  });

  try {
    await orchestrator.run('build index.html and put the rest in src/app.js');
    assert.equal(plannerPrompts.length, 1);
    assert.match(plannerPrompts[0] ?? '', /Explicit file path\(s\) the user named/);
    assert.match(plannerPrompts[0] ?? '', /index\.html: exists \(12 bytes\) — check it with read_file/);
    assert.match(plannerPrompts[0] ?? '', /src\/app\.js: does not exist yet/);
    assert.match(coderPrompts[0] ?? '', /Plan file: \.veronica\/plans\//);
    assert.equal(approvals.length, 2, 'every code write still waits for approval');

    const logTexts = events.filter((event) => event.type === 'log').map((event) => event.text);
    assert.ok(logTexts.includes('will work on: index.html — existing file (12 bytes), checked'));
    assert.ok(logTexts.includes('will work on: src/app.js — new file, it will be created'));

    const coderStart = events.findIndex(
      (event) => event.type === 'phase' && event.agent === 'coder' && event.status === 'started',
    );
    const notice = events.findIndex(
      (event) => event.type === 'log' && event.text.includes('will work on: src/app.js'),
    );
    assert.ok(notice >= 0 && coderStart >= 0 && notice < coderStart, 'the user hears the paths before the build starts');

    const planEvent = events.find((event) => event.type === 'plan-file' && event.status === 'created');
    assert.ok(planEvent && planEvent.type === 'plan-file');
    if (planEvent && planEvent.type === 'plan-file') {
      assert.match(planEvent.markdown, /## Target files/);
      assert.match(planEvent.markdown, /- `index\.html`/);
      assert.match(planEvent.markdown, /- `src\/app\.js`/);
    }
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});

test('an absolute path inside the workspace is used as the same workspace-relative path', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-abs-target-'));
  try {
    const absolute = path.join(workspace, 'Desktop', 'site', 'index.html');
    assert.equal(normalizeTargetPath(absolute, workspace), 'Desktop/site/index.html');
    assert.equal(normalizeTargetPath('/etc/passwd', workspace), null, 'a path outside the workspace is refused');
    assert.deepEqual(extractExplicitPaths(`build a page in ${absolute}`, workspace), ['Desktop/site/index.html']);
    assert.deepEqual(
      extractExplicitPaths(`look at https://example.com/pic.png and ${absolute}`, workspace),
      ['Desktop/site/index.html'],
      'a URL is still not a workspace file',
    );
    assert.equal(normalizeTargetPath('/etc/passwd'), null, 'without a workspace an absolute path is still refused');

    const checks = checkTargetFiles(workspace, [absolute, 'Desktop/site/index.html']);
    assert.equal(checks.length, 1);
    assert.equal(checks[0]?.path, 'Desktop/site/index.html');
    assert.equal(checks[0]?.exists, false);

    const markdown = renderPlanMarkdown({
      task: `build ${absolute}`,
      plan: {goal: 'the page', steps: [{file: absolute, action: 'create', detail: 'the page'}]},
      createdAt: new Date(Date.UTC(2026, 11, 27, 10, 0, 0)),
      workspace,
    });
    assert.match(markdown, /- `Desktop\/site\/index\.html`/);
    assert.ok(!markdown.includes('- `' + absolute + '`'), 'the plan lists the relative path once');
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
});
