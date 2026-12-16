import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs, {existsSync} from 'node:fs';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Orchestrator} from '../src/agents/orchestrator.js';
import {
  PLAN_DIRECTORY,
  createPlanFile,
  planStamp,
  renderPlanMarkdown,
  rewritePlanFile,
  slugifyTask,
} from '../src/agents/planFile.js';
import {coderUserPrompt, executorUserPrompt, reviewerUserPrompt} from '../src/agents/prompts.js';
import type {OrchestratorEvent} from '../src/agents/types.js';

function systemOf(messages: {role: string; content: string}[]): string {
  return messages.find((message) => message.role === 'system')?.content ?? '';
}

async function tempWorkspace(prefix = 'veronica-plan-'): Promise<string> {
  return mkdtemp(path.join(tmpdir(), prefix));
}

async function planFiles(workspace: string): Promise<string[]> {
  const dir = path.join(workspace, PLAN_DIRECTORY);
  try {
    return (await readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  } catch {
    return [];
  }
}

test('the plan file name is timestamped, slugged and safe', () => {
  const at = new Date(Date.UTC(2026, 11, 16, 8, 9, 10));
  assert.equal(planStamp(at), '20261216-080910');
  assert.equal(slugifyTask('Make a BMW landing page!'), 'make-a-bmw-landing-page');
  assert.equal(slugifyTask('../../etc/passwd'), 'etc-passwd', 'path separators cannot steer the file');
  assert.equal(slugifyTask('বাংলায় একটি সাইট বানাও'), 'plan', 'a non-Latin request gets a safe fallback');
  assert.equal(slugifyTask('Crème brûlée'), 'creme-brulee');
  const long = slugifyTask('a'.repeat(200));
  assert.ok(long.length > 0 && long.length <= 48);
});

test('the Markdown plan has tasks, verify and progress in a readable layout', () => {
  const at = new Date(Date.UTC(2026, 11, 16, 8, 9, 10));
  const markdown = renderPlanMarkdown({
    task: 'make a BMW site',
    plan: {
      goal: 'A one page BMW site',
      steps: [
        {file: 'index.html', action: 'create', detail: 'hero section'},
        {file: 'style.css', action: 'create', detail: 'layout and colours'},
      ],
      verify: 'npm test',
    },
    createdAt: at,
    progress: {planner: 'done', coder: 'done', reviewer: 'active', executor: 'pending'},
    completedFiles: ['index.html'],
  });

  assert.match(markdown, /^# Plan: A one page BMW site/);
  assert.match(markdown, /\*\*Status:\*\* in progress/);
  assert.match(markdown, /\*\*Request:\*\* make a BMW site/);
  assert.match(markdown, /## Goal/);
  assert.match(markdown, /## Tasks/);
  assert.match(markdown, /- \[x\] 1\. \*\*create\*\* `index\.html` — hero section/);
  assert.match(markdown, /- \[ \] 2\. \*\*create\*\* `style\.css` — layout and colours/);
  assert.match(markdown, /## Verify[\s\S]*```bash\nnpm test\n```/);
  assert.match(markdown, /- \[x\] Planner — done/);
  assert.match(markdown, /- \[ \] Reviewer — active/);
});

test('a build request writes the plan file under .veronica/plans without approval', async () => {
  const workspace = await tempWorkspace();
  const events: OrchestratorEvent[] = [];
  const approvals: string[] = [];
  const prompts: Record<string, string> = {};
  let coderTurns = 0;

  try {
    const orchestrator = new Orchestrator({
      client: {
        chat: async (messages: {role: string; content: string}[]) => {
          const system = systemOf(messages);
          const user = messages.find((message) => message.role === 'user')?.content ?? '';
          if (system.includes('PLANNER agent')) {
            return JSON.stringify({
              intent: 'build',
              plan: {
                goal: 'A BMW landing page',
                steps: [
                  {file: 'index.html', action: 'create', detail: 'the hero section'},
                  {file: 'style.css', action: 'create', detail: 'the layout and colours'},
                ],
                verify: 'npm test',
              },
            });
          }
          if (system.includes('CODER agent')) {
            prompts.coder = user;
            coderTurns += 1;
            if (coderTurns === 1) {
              const plan = /Plan file: (\S+)/.exec(user)?.[1] ?? '';
              return JSON.stringify({
                thought: 'reading the plan, then writing the pages',
                actions: [
                  {type: 'read_file', path: plan},
                  {type: 'write_file', path: 'index.html', content: '<h1>BMW</h1>'},
                  {type: 'write_file', path: 'style.css', content: 'body { color: black; }'},
                ],
              });
            }
            return JSON.stringify({summary: 'wrote both files', actions: []});
          }
          if (system.includes('REVIEWER agent')) {
            prompts.reviewer = user;
            return JSON.stringify({summary: 'looks good', actions: []});
          }
          prompts.executor = user;
          return JSON.stringify({summary: 'tests pass', actions: []});
        },
      } as never,
      workspace,
      gate: {
        request: async (request) => {
          approvals.push(`${request.kind}:${request.path ?? request.command ?? ''}`);
          return true;
        },
      },
      emit: (event) => events.push(event),
    });

    await orchestrator.run('make a BMW site');

    const files = await planFiles(workspace);
    assert.equal(files.length, 1, 'exactly one plan file is created');
    const name = files[0] ?? '';
    assert.match(name, /^\d{8}-\d{6}-make-a-bmw-site\.md$/);
    const relative = `${PLAN_DIRECTORY}/${name}`;
    assert.equal(orchestrator.planFilePath, relative);

    const content = await readFile(path.join(workspace, relative), 'utf8');
    assert.match(content, /^# Plan: A BMW landing page/);
    assert.match(content, /\*\*Status:\*\* complete/);
    assert.match(content, /- \[x\] 1\. \*\*create\*\* `index\.html` — the hero section/);
    assert.match(content, /- \[x\] 2\. \*\*create\*\* `style\.css` — the layout and colours/);
    assert.match(content, /```bash\nnpm test\n```/);
    for (const stage of ['Planner', 'Coder', 'Reviewer', 'Executor']) {
      assert.match(content, new RegExp(`- \\[x\\] ${stage} — done`));
    }
    assert.match(content, /## Notes[\s\S]*tests pass/);

    assert.deepEqual(approvals, ['file:index.html', 'file:style.css'], 'only code writes need approval');
    assert.ok(
      !approvals.some((entry) => entry.includes('.veronica')),
      'the app-generated plan file itself never opens the approval dialog',
    );

    // The file path is wired into every downstream agent prompt.
    for (const agent of ['coder', 'reviewer', 'executor']) {
      assert.ok(prompts[agent]?.includes(`Plan file: ${relative}`), `${agent} gets the plan path`);
      assert.match(prompts[agent] ?? '', /Read the plan file first with read_file/);
      assert.match(prompts[agent] ?? '', /flexibly/);
    }

    const created = events.find((event) => event.type === 'plan-file' && event.status === 'created');
    assert.ok(created && created.type === 'plan-file');
    assert.equal(created.path, relative);
    assert.match(created.markdown, /## Tasks/);
    assert.ok(
      events.some((event) => event.type === 'plan-file' && event.status === 'updated'),
      'progress is written back into the plan file',
    );
    const done = events.find((event) => event.type === 'done');
    assert.ok(done && done.type === 'done' && done.summary.includes(`Plan file: ${relative}`));
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test('the coder must read the plan file before its first write', async () => {
  const workspace = await tempWorkspace('veronica-plan-read-');
  const events: OrchestratorEvent[] = [];
  const approvals: string[] = [];
  let coderTurns = 0;

  try {
    const orchestrator = new Orchestrator({
      client: {
        chat: async (messages: {role: string; content: string}[]) => {
          const system = systemOf(messages);
          const user = messages.find((message) => message.role === 'user')?.content ?? '';
          if (system.includes('PLANNER agent')) {
            return JSON.stringify({
              intent: 'build',
              plan: {goal: 'a page', steps: [{file: 'index.html', action: 'create', detail: 'the page'}]},
            });
          }
          if (system.includes('CODER agent')) {
            coderTurns += 1;
            const plan = /Plan file: (\S+)/.exec(user)?.[1] ?? '';
            if (coderTurns === 1) {
              return JSON.stringify({actions: [{type: 'write_file', path: 'index.html', content: '<h1>hi</h1>'}]});
            }
            if (coderTurns === 2) {
              return JSON.stringify({actions: [{type: 'read_file', path: plan}]});
            }
            if (coderTurns === 3) {
              return JSON.stringify({actions: [{type: 'write_file', path: 'index.html', content: '<h1>hi</h1>'}]});
            }
            return JSON.stringify({summary: 'wrote the page', actions: []});
          }
          return JSON.stringify({summary: 'finished', actions: []});
        },
      } as never,
      workspace,
      gate: {
        request: async (request) => {
          approvals.push(request.path ?? request.title);
          return true;
        },
      },
      emit: (event) => events.push(event),
    });

    await orchestrator.run('build a page');

    assert.ok(
      events.some((event) => event.type === 'log' && event.text.startsWith('BLOCKED: read the plan file')),
      'the write before reading the plan is blocked',
    );
    assert.equal(coderTurns, 4, 'the coder gets another turn after the block');
    assert.deepEqual(approvals, ['index.html'], 'only the write after reading the plan asks for approval');
    assert.ok(existsSync(path.join(workspace, 'index.html')));
    const [name] = await planFiles(workspace);
    const content = await readFile(path.join(workspace, PLAN_DIRECTORY, name ?? ''), 'utf8');
    assert.match(content, /- \[x\] 1\. \*\*create\*\* `index\.html`/);
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test('a prose plan still becomes a useful Markdown plan file', async () => {
  const workspace = await tempWorkspace('veronica-plan-prose-');
  const events: OrchestratorEvent[] = [];
  try {
    const orchestrator = new Orchestrator({
      client: {
        chat: async (messages: {role: string; content: string}[]) => {
          const system = systemOf(messages);
          if (system.includes('PLANNER agent')) {
            return JSON.stringify({intent: 'build', summary: 'Create index.html with a hello heading'});
          }
          return JSON.stringify({summary: 'done', actions: []});
        },
      } as never,
      workspace,
      gate: {request: async () => false},
      emit: (event) => events.push(event),
    });

    await orchestrator.run('make a hello page');

    const [name] = await planFiles(workspace);
    assert.ok(name, 'a prose build plan still creates a file');
    const content = await readFile(path.join(workspace, PLAN_DIRECTORY, name), 'utf8');
    assert.match(content, /Create index\.html with a hello heading/);
    assert.match(content, /- \[x\] 1\. \*\*do\*\* — Create index\.html/);
    assert.ok(!events.some((event) => event.type === 'error'));
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test('an answer or a question never creates a plan file', async () => {
  for (const reply of [
    {intent: 'answer', answer: 'A closure is a function plus its environment.'},
    {intent: 'clarify', answer: 'Which car should the site show?'},
  ]) {
    const workspace = await tempWorkspace('veronica-plan-none-');
    try {
      const orchestrator = new Orchestrator({
        client: {chat: async () => JSON.stringify(reply)} as never,
        workspace,
        gate: {request: async () => false},
        emit: () => undefined,
      });
      await orchestrator.run('explain closures');
      assert.deepEqual(await planFiles(workspace), []);
      assert.equal(orchestrator.planFilePath, null);
    } finally {
      await rm(workspace, {recursive: true, force: true});
    }
  }
});

test('plan files cannot escape the workspace and repeated requests get unique names', async () => {
  const workspace = await tempWorkspace('veronica-plan-safe-');
  const realWorkspace = fs.realpathSync(workspace);
  const at = new Date(Date.UTC(2026, 11, 16, 8, 9, 10));
  try {
    const input = {
      task: '../../etc/passwd',
      plan: {goal: 'stay inside', steps: []},
      createdAt: at,
    };
    const first = createPlanFile(workspace, input);
    assert.ok(first.ok && first.relative && first.absolute);
    assert.equal(first.relative, '.veronica/plans/20261216-080910-etc-passwd.md');
    assert.ok(!first.relative.includes('..'), 'the relative path never contains a parent segment');
    assert.ok(
      first.absolute.startsWith(path.join(realWorkspace, PLAN_DIRECTORY)),
      'the absolute path stays inside the real workspace root',
    );
    assert.ok(existsSync(first.absolute));

    const second = createPlanFile(workspace, input);
    assert.ok(second.ok && second.relative && second.absolute);
    assert.equal(second.relative, '.veronica/plans/20261216-080910-etc-passwd-2.md');
    assert.notEqual(first.absolute, second.absolute);

    const outside = rewritePlanFile(workspace, '../outside.md', input);
    assert.equal(outside.ok, false, 'a plan path outside the workspace is refused');
    assert.ok(!existsSync(path.join(path.dirname(workspace), 'outside.md')));
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test('a failing stage marks the plan file and the status', async () => {
  const workspace = await tempWorkspace('veronica-plan-fail-');
  const events: OrchestratorEvent[] = [];
  try {
    const orchestrator = new Orchestrator({
      client: {
        chat: async (messages: {role: string; content: string}[]) => {
          const system = systemOf(messages);
          if (system.includes('PLANNER agent')) {
            return JSON.stringify({
              intent: 'build',
              plan: {goal: 'a page', steps: [{file: 'index.html', action: 'create', detail: 'the page'}]},
            });
          }
          throw new Error('provider is down');
        },
      } as never,
      workspace,
      gate: {request: async () => true},
      emit: (event) => events.push(event),
    });

    await orchestrator.run('make a page');

    const [name] = await planFiles(workspace);
    const content = await readFile(path.join(workspace, PLAN_DIRECTORY, name ?? ''), 'utf8');
    assert.match(content, /\*\*Status:\*\* needs attention/);
    assert.match(content, /- \[ \] Coder — failed/);
    assert.match(content, /## Notes[\s\S]*provider is down/);
    assert.ok(events.some((event) => event.type === 'error'));
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test('the prompt helpers carry the plan file path and flexible reading note', () => {
  const plan = 'Goal: site';
  const file = '.veronica/plans/20261216-080910-site.md';
  for (const prompt of [
    coderUserPrompt('build a site', plan, file),
    reviewerUserPrompt('build a site', plan, ['index.html'], file),
    executorUserPrompt('build a site', plan, ['index.html'], 'ok', file),
  ]) {
    assert.ok(prompt.includes(`Plan file: ${file}`));
    assert.match(prompt, /Read the plan file first with read_file/);
    assert.match(prompt, /flexibly/);
  }
  // Without a plan file the prompts stay as they were.
  assert.ok(!coderUserPrompt('build a site', plan).includes('Plan file:'));
});
