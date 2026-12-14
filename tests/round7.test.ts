import assert from 'node:assert/strict';
import {test} from 'node:test';

const {MODES, APP_CREDIT} = await import('../src/ui/theme.js');
const {renderLogo, logoWidth} = await import('../src/ui/logo.js');
const {modelDetail} = await import('../src/ui/modelDetail.js');
const {endpointChanged, modelAfterSwitch} = await import('../src/ui/providerSwitch.js');
const {splashRows, logoRows} = await import('../src/ui/components/Splash.js');

/**
 * Round seven: the prompt bar, the mode names, the model note and the
 * wordmark — which the user asked to freeze for good.
 */

test('the modes are called Build, Asking and Talking', () => {
  assert.deepEqual(
    MODES.map((mode) => mode.label),
    ['Build', 'Asking', 'Talking'],
  );
  assert.deepEqual(
    MODES.map((mode) => mode.id),
    ['build', 'ask', 'plan'],
    'the behaviour behind the names did not change',
  );
  for (const mode of MODES) {
    assert.ok(mode.hint.length > 0, `${mode.id} needs a hint`);
  }
});

test('the wordmark is frozen for good', () => {
  // The user asked for the big VERONICA CODE to stay exactly as it is. This
  // test is the lock: change one block of the art and the build fails.
  const art = renderLogo('VERONICA CODE');
  assert.deepEqual(art, [
    '█   █ █████ ████   ███  █   █ █████  ████  ███       ████  ███  ████  █████',
    '█   █ █     █   █ █   █ ██  █   █   █     █   █     █     █   █ █   █ █    ',
    '█   █ ████  ████  █   █ █ █ █   █   █     █   █     █     █   █ █   █ ████ ',
    ' █ █  █     █  █  █   █ █  ██   █   █     █████     █     █   █ █   █ █    ',
    '  █   █████ █   █  ███  █   █ █████  ████ █   █      ████  ███  ████  █████',
  ]);
  assert.equal(logoWidth('VERONICA CODE'), art[0]?.length);
});

test('the credit sits under the wordmark', () => {
  assert.equal(APP_CREDIT, 'by Av Ecosystem .. BABE AI');
});

test('the splash reserves a row for the credit', () => {
  const wide = logoRows(120);
  assert.ok(splashRows(120, 40) > wide, 'the credit needs its own row');
  assert.ok(splashRows(120, 8) <= 8, 'a short terminal still fits');
});

test('the model note shows what the provider publishes and nothing else', () => {
  const models = [
    {id: 'fast/model', label: 'the fastest one', contextLength: 131072},
    {id: 'plain/model'},
    {id: 'same/model', label: 'same/model'},
  ];

  assert.equal(modelDetail(models, 'fast/model'), 'the fastest one · 128k ctx');
  assert.equal(modelDetail(models, 'plain/model'), '', 'no description, no note');
  assert.equal(modelDetail(models, 'same/model'), '', 'a label that repeats the id is no note');
  assert.equal(modelDetail(models, 'unknown/model'), '', 'a model that is not in the catalogue');
  assert.equal(modelDetail(models, ''), '');
  assert.equal(modelDetail([], 'fast/model'), '');
});

test('the saved model survives re-adding the same API', () => {
  const current = {
    baseUrl: 'https://openrouter.ai/api/v1',
    apiStyle: 'openai',
    authStyle: 'bearer',
    model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  };

  // The same endpoint: the model the user chose is kept.
  assert.equal(endpointChanged(current, {...current}), false);
  assert.equal(modelAfterSwitch(current, {...current, model: 'other/model'}), current.model);

  // Another endpoint: the old model belongs to the old API and is dropped.
  const other = {...current, baseUrl: 'https://api.example.com/v1'};
  assert.equal(endpointChanged(current, other), true);
  assert.equal(modelAfterSwitch(current, {...other, model: 'other/model'}), 'other/model');

  // Another wire format on the same URL is another endpoint as well.
  assert.equal(endpointChanged(current, {...current, apiStyle: 'anthropic'}), true);
  assert.equal(endpointChanged(current, {...current, authStyle: 'x-api-key'}), true);
});
