import assert from 'node:assert/strict';
import {test} from 'node:test';

const {pickDefaultModel, filterModels} = await import('../src/llm/modelPicker.js');

test('the model that is already configured is kept', () => {
  const models = [
    {id: 'anthropic/claude-sonnet-4.5', contextLength: 200000},
    {id: 'openai/gpt-4o-mini', contextLength: 128000},
  ];
  assert.equal(pickDefaultModel(models, {current: 'openai/gpt-4o-mini'}), 'openai/gpt-4o-mini');
});

test('a known coding model is chosen when nothing is configured', () => {
  const models = [
    {id: 'some/unknown-model', contextLength: 8000},
    {id: 'openai/gpt-4o-mini', contextLength: 128000},
  ];
  assert.equal(pickDefaultModel(models), 'openai/gpt-4o-mini');
});

test('a configured model that the provider dropped is replaced', () => {
  const models = [{id: 'openai/gpt-4o-mini', contextLength: 128000}];
  assert.equal(pickDefaultModel(models, {current: 'openai/gpt-3.5-turbo'}), 'openai/gpt-4o-mini');
});

test('a model with a context window beats an unknown one', () => {
  const models = [
    {id: 'vendor/mystery'},
    {id: 'vendor/other', contextLength: 32000},
  ];
  assert.equal(pickDefaultModel(models), 'vendor/other');
});

test('an empty catalogue has no default', () => {
  assert.equal(pickDefaultModel([]), null);
});

test('an empty search returns the whole catalogue', () => {
  const models = [{id: 'a/one'}, {id: 'b/two'}];
  assert.equal(filterModels(models, '').length, 2);
  assert.equal(filterModels(models, '   ').length, 2);
});

test('the search matches the full id and the short name', () => {
  const models = [{id: 'openai/gpt-4o-mini'}, {id: 'anthropic/claude-sonnet-4.5'}];
  assert.deepEqual(
    filterModels(models, 'gpt-4o').map((model) => model.id),
    ['openai/gpt-4o-mini'],
  );
  assert.deepEqual(
    filterModels(models, 'anthropic').map((model) => model.id),
    ['anthropic/claude-sonnet-4.5'],
  );
});

test('the search ignores the case', () => {
  const models = [{id: 'OpenAI/GPT-4o-mini'}];
  assert.equal(filterModels(models, 'gpt').length, 1);
});

test('the search also looks at the label of a model', () => {
  const models = [{id: 'x/one', label: 'Fast Coder'}];
  assert.equal(filterModels(models, 'coder').length, 1);
  assert.equal(filterModels(models, 'nothing').length, 0);
});
