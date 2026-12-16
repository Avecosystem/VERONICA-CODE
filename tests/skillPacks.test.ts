import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PRESET_SKILLS} from '../src/ui/skillPacks.js';

/**
 * The pre-installed build skills are briefs. These tests prove the two things
 * that matter about a brief: it carries the user's request into the normal
 * pipeline (so the approval gate still applies) and it asks for the whole
 * first version, not a fragment.
 */

function preset(name: string) {
  const skill = PRESET_SKILLS.find((entry) => entry.name === name);
  assert.ok(skill, `the /${name} skill is missing`);
  return skill;
}

function buildContext(mode: 'build' | 'ask') {
  const pipelines: string[] = [];
  const answers: string[] = [];
  const emitted: string[] = [];
  return {
    pipelines,
    answers,
    emitted,
    context: {
      mode,
      runPipeline: async (task: string) => {
        pipelines.push(task);
      },
      ask: async (question: string) => {
        answers.push(question);
        return 'an answer';
      },
      emit: (kind: string, text: string) => {
        emitted.push(`${kind}:${text}`);
      },
    },
  };
}

test('the website brief asks for a whole, accessible, responsive site', async () => {
  const {context, pipelines, answers} = buildContext('build');
  await preset('web').run(context as never, 'a portfolio for a photographer');

  assert.equal(pipelines.length, 1, 'the brief must go through the normal pipeline');
  assert.equal(answers.length, 0);
  const brief = pipelines[0] ?? '';
  assert.match(brief, /a portfolio for a photographer/);
  assert.match(brief, /whole site in this run/i);
  assert.match(brief, /Semantic HTML5/i);
  assert.match(brief, /responsive CSS/i);
  assert.match(brief, /prefers-reduced-motion/);
  assert.match(brief, /no lorem ipsum/i);
});

test('the app brief asks for complete states and server-side secrets', async () => {
  const {context, pipelines} = buildContext('build');
  await preset('app').run(context as never, 'a habit tracker');

  const brief = pipelines[0] ?? '';
  assert.match(brief, /a habit tracker/);
  assert.match(brief, /loading, empty, success and error states/i);
  assert.match(brief, /stay on the server/i);
});

test('the fix brief asks for a minimal, verified change', async () => {
  const {context, pipelines} = buildContext('build');
  await preset('fix').run(context as never, 'the save button does nothing');

  const brief = pipelines[0] ?? '';
  assert.match(brief, /the save button does nothing/);
  assert.match(brief, /smallest correct change/i);
  assert.match(brief, /Verify with the project's own command/i);
});

test('the init brief reads the manifest instead of guessing', async () => {
  const {context, pipelines} = buildContext('build');
  await preset('init').run(context as never, '');

  const brief = pipelines[0] ?? '';
  assert.match(brief, /package\.json/);
  assert.match(brief, /Do not invent features/i);
});

test('in ask mode a build skill answers and never writes', async () => {
  const {context, pipelines, answers, emitted} = buildContext('ask');
  await preset('web').run(context as never, 'what makes a landing page good?');

  assert.equal(pipelines.length, 0, 'ask mode must not start the pipeline');
  assert.equal(answers.length, 1);
  assert.match(answers[0] ?? '', /what makes a landing page good/);
  assert.deepEqual(emitted, ['agent:an answer']);
});

test('an empty request still produces a usable default brief', async () => {
  const {context, pipelines} = buildContext('build');
  await preset('web').run(context as never, '   ');
  assert.match(pipelines[0] ?? '', /a small, polished landing page/i);
});
