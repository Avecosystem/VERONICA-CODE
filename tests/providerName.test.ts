import assert from 'node:assert/strict';
import {test} from 'node:test';

const {providerDisplayName, hostOf} = await import('../src/ui/providerName.js');
const {parseModelRef, formatModelRef, modelDisplayName, modelVendorName} = await import(
  '../src/llm/modelRef.js'
);

test('a known provider shows its real name, not the wire format', () => {
  assert.equal(providerDisplayName('openrouter', 'https://openrouter.ai/api/v1'), 'OpenRouter');
  assert.equal(providerDisplayName('anthropic', 'https://api.anthropic.com/v1'), 'Anthropic');
  assert.equal(providerDisplayName('gemini', 'https://generativelanguage.googleapis.com/v1beta'), 'Google Gemini');
});

test('a custom endpoint shows its host', () => {
  assert.equal(providerDisplayName('custom', 'https://api.together.xyz/v1'), 'api.together.xyz');
  assert.equal(providerDisplayName('custom', 'http://127.0.0.1:11434/v1'), '127.0.0.1:11434');
});

test('an endpoint without a name still shows something', () => {
  assert.equal(providerDisplayName('custom', ''), 'Custom API');
});

test('the host is taken without the scheme and the path', () => {
  assert.equal(hostOf('https://api.example.com/v1/chat'), 'api.example.com');
  assert.equal(hostOf('api.example.com'), 'api.example.com');
  assert.equal(hostOf(''), '');
});

test('a namespaced model id is split into vendor and model', () => {
  assert.deepEqual(parseModelRef('openai/gpt-4o-mini'), {providerID: 'openai', modelID: 'gpt-4o-mini'});
  assert.deepEqual(parseModelRef('gpt-4o-mini'), {providerID: '', modelID: 'gpt-4o-mini'});
  assert.deepEqual(parseModelRef('vendor/group/model'), {providerID: 'vendor', modelID: 'group/model'});
});

test('the two parts of a model id can be put back together', () => {
  assert.equal(formatModelRef({providerID: 'openai', modelID: 'gpt-4o-mini'}), 'openai/gpt-4o-mini');
  assert.equal(formatModelRef({providerID: '', modelID: 'gpt-4o-mini'}), 'gpt-4o-mini');
});

test('the short name and the vendor of a model are shown on their own', () => {
  assert.equal(modelDisplayName('openai/gpt-4o-mini'), 'gpt-4o-mini');
  assert.equal(modelVendorName('openai/gpt-4o-mini'), 'openai');
  assert.equal(modelDisplayName('gpt-4o-mini'), 'gpt-4o-mini');
});
