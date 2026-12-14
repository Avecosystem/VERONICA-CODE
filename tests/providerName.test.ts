import assert from 'node:assert/strict';
import {test} from 'node:test';

const {providerDisplayName, hostOf, apiIdentity} = await import('../src/ui/providerName.js');
const {parseModelRef, formatModelRef, modelDisplayName, modelVendorName} = await import(
  '../src/llm/modelRef.js'
);

test('a known provider shows its real name, not the wire format', () => {
  assert.equal(providerDisplayName('openrouter', 'https://openrouter.ai/api/v1'), 'OpenRouter');
  assert.equal(providerDisplayName('anthropic', 'https://api.anthropic.com/v1'), 'Anthropic');
  assert.equal(providerDisplayName('gemini', 'https://generativelanguage.googleapis.com/v1beta'), 'Google Gemini');
});

test('a custom endpoint shows its host', () => {
  assert.equal(providerDisplayName('custom', 'https://api.unknown-gateway.example/v1'), 'api.unknown-gateway.example');
  assert.equal(providerDisplayName('custom', 'http://127.0.0.1:8080/v1'), '127.0.0.1:8080');
  // The local hosts of the known presets still get their real name, because
  // the endpoint — not the stored provider id — decides what the UI shows.
  assert.equal(providerDisplayName('custom', 'http://127.0.0.1:11434/v1'), 'Ollama (local)');
});

test('the endpoint decides the name, not the stored provider id', () => {
  // The user pointed the app at another API but the old id was still stored:
  // the name has to follow the endpoint, otherwise the UI keeps lying about
  // which API is in use.
  assert.equal(providerDisplayName('openrouter', 'https://integrate.api.nvidia.com/v1'), 'NVIDIA NIM');
  assert.equal(providerDisplayName('openrouter', 'https://api.deepseek.com/v1'), 'DeepSeek');
  assert.equal(providerDisplayName('openai', 'https://api.groq.com/openai/v1'), 'Groq');
  // The other way round: a custom endpoint that belongs to a known preset.
  assert.equal(providerDisplayName('custom', 'https://openrouter.ai/api/v1'), 'OpenRouter');
  assert.equal(providerDisplayName('custom', 'https://api.together.xyz/v1'), 'Together AI');
});

test('the identity of an API carries the host and the preset', () => {
  const known = apiIdentity('custom', 'https://api.mistral.ai/v1');
  assert.equal(known.name, 'Mistral');
  assert.equal(known.host, 'api.mistral.ai');
  assert.equal(known.preset, 'mistral');
  assert.equal(known.custom, false);

  const unknown = apiIdentity('custom', 'https://gateway.example/v1');
  assert.equal(unknown.name, 'gateway.example');
  assert.equal(unknown.preset, undefined);
  assert.equal(unknown.custom, true);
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
