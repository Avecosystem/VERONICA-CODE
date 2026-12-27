import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {allSkills} = await import('../src/ui/skills.js');
const {stopPreview} = await import('../src/tools/preview.js');
type SkillContext = import('../src/ui/skills.js').SkillContext;

/**
 * Every skill, run for real.
 *
 * The user asked for all thirty-plus commands to work properly, so every
 * single one of them is executed here with a sensible argument and checked
 * for two things: it must not throw, and it must answer. A command that
 * quietly does nothing is just as broken as one that crashes.
 */

/** The argument each skill gets. */
const ARGUMENTS: Record<string, string> = {
  api: 'https://api.example-gateway.test/v1',
  allowhost: 'api.example-gateway.test',
  endpoint: 'https://api.example-gateway.test/v1',
  explain: 'index.html',
  git: 'status',
  lang: 'rust',
  model: 'some-model',
  provider: 'groq',
  read: 'index.html',
  run: 'git status',
  skill: 'new demo-skill',
  use: '1',
  workspace: '.',
};

interface Emitted {
  kind: string;
  text: string;
}

/**
 * A context that answers instead of talking to a provider or the disk.
 *
 * Every call is recorded: a skill may answer in the transcript, or it may act
 * (open a panel, switch the workspace, start the pipeline). Both count as
 * "the skill did something" — a command that does neither is broken.
 */
function mockContext(root: string): {
  context: SkillContext;
  emitted: Emitted[];
  actions: string[];
  settings: Record<string, unknown>;
} {
  const emitted: Emitted[] = [];
  const actions: string[] = [];
  const settings: Record<string, unknown> = {
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'some-model',
    apiKey: 'sk-test-key',
    apiStyle: 'openai',
    authStyle: 'bearer',
    allowedHosts: [],
  };

  const act = (name: string) => (...args: unknown[]) => {
    actions.push(name);
    return undefined;
  };

  const context = {
    workspace: root,
    settings,
    models: [{id: 'model-a'}, {id: 'model-b'}],
    history: ['make a website'],
    mode: 'build',
    client: {} as never,
    gate: {request: async () => true},
    version: '0.0.0-test',
    transcriptChars: () => 120,
    emit: (kind: string, text: string) => {
      emitted.push({kind, text});
    },
    setSettings: (patch: Record<string, unknown>) => {
      actions.push('setSettings');
      Object.assign(settings, patch);
    },
    setMode: act('setMode'),
    openPalette: act('openPalette'),
    requestKey: act('requestKey'),
    openSetup: act('openSetup'),
    openModelPicker: act('openModelPicker'),
    refreshUserSkills: act('refreshUserSkills'),
    setWorkspace: act('setWorkspace'),
    clear: act('clear'),
    exit: act('exit'),
    sessions: () => [{id: 1, title: 'Session 1', active: true}],
    newSession: act('newSession'),
    switchSession: (target: string) => {
      actions.push('switchSession');
      return target.trim() === '1' || target.trim().toLowerCase() === 'session 1';
    },
    nextSession: act('nextSession'),
    closeSession: act('closeSession'),
    renameSession: act('renameSession'),
    listModels: async () => [{id: 'model-a'}, {id: 'model-b'}],
    runPipeline: async () => {
      actions.push('runPipeline');
    },
    runStage: async () => {
      actions.push('runStage');
    },
    ask: async () => 'the answer',
    translate: async (text: string) => text,
    preferredLanguage: '',
    setPreferredLanguage: act('setPreferredLanguage'),
    writeWorkspaceFile: async () => {
      actions.push('writeWorkspaceFile');
      return {ok: true};
    },
    saveConfig: act('saveConfig'),
    readWorkspaceFile: () => ({ok: true, text: '<h1>hello</h1>'}),
    listWorkspaceDir: () => ({
      ok: true,
      entries: [{name: 'index.html', type: 'file' as const, size: 24}],
    }),
  };

  return {context: context as unknown as SkillContext, emitted, actions, settings};
}

/** The skills that only open a panel and therefore say nothing. */
const SILENT = new Set(['skills', 'key', 'setup', 'clear', 'quit']);

test('every registered skill runs without throwing and answers', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-skills-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>hello</h1>');
  fs.writeFileSync(path.join(root, 'README.md'), '# demo');

  const failures: string[] = [];
  const silent: string[] = [];

  for (const skill of allSkills()) {
    const {context, emitted, actions} = mockContext(root);
    const argument = ARGUMENTS[skill.name] ?? '';
    try {
      await skill.run(context, argument);
    } catch (error) {
      failures.push(`/${skill.name}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (emitted.length === 0 && actions.length === 0 && !SILENT.has(skill.name)) {
      silent.push(`/${skill.name}`);
    }
  }

  stopPreview();

  assert.deepEqual(failures, [], `these skills failed:\n${failures.join('\n')}`);
  assert.deepEqual(silent, [], `these skills said nothing:\n${silent.join('\n')}`);
});

test('the run skill starts the project and the stop skill ends it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-run-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>hello</h1>');

  const {context, emitted} = mockContext(root);
  await allSkills().find((skill) => skill.name === 'run')?.run(context, '');
  const text = emitted.map((entry) => entry.text).join('\n');
  assert.match(text, /running at http:\/\/127\.0\.0\.1:\d+\//, 'the preview address is shown');

  const {context: stopContext, emitted: stopEmitted} = mockContext(root);
  await allSkills().find((skill) => skill.name === 'stop')?.run(stopContext, '');
  assert.match(stopEmitted.map((entry) => entry.text).join('\n'), /stopped/);
});

test('the api skill accepts a URL and switches the API', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-api-'));
  const {context, emitted, settings} = mockContext(root);
  await allSkills().find((skill) => skill.name === 'api')?.run(context, 'https://api.groq.com/openai/v1');
  const text = emitted.map((entry) => entry.text).join('\n');
  assert.match(text, /api\.groq\.com/);
  assert.equal(settings.baseUrl, 'https://api.groq.com/openai/v1');
  assert.equal(settings.provider, 'custom');
});

test('the provider skill stores the new API', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-provider-'));
  const {context, settings} = mockContext(root);
  await allSkills().find((skill) => skill.name === 'provider')?.run(context, 'groq');
  assert.equal(settings.provider, 'groq');
  assert.equal(settings.baseUrl, 'https://api.groq.com/openai/v1');
});
