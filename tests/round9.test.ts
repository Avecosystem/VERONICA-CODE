/**
 * Round nine: the API a key belongs to.
 *
 * A key is issued by one API and rejected by every other one. The app has to
 * know which API that is: the models on the screen, the name in the header
 * and the model that is actually sent all belong to the API the key was made
 * for.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {PROVIDER_DEFAULTS, PROVIDERS} from '../src/config.js';
import {detectProviderFromKey} from '../src/llm/keyVendor.js';
import {apiKeyLabel, providerDisplayName} from '../src/ui/providerName.js';
import {rainbowColors} from '../src/ui/logo.js';

test('a key says which API issued it', () => {
  assert.equal(detectProviderFromKey('nvapi-abcdefghijklmnopqrstuvwxyz0123456789'), 'nvidia');
  assert.equal(detectProviderFromKey('sk-or-v1-0123456789abcdef'), 'openrouter');
  assert.equal(detectProviderFromKey('sk-ant-api03-0123456789'), 'anthropic');
  assert.equal(detectProviderFromKey('sk-proj-0123456789abcdef'), 'openai');
  assert.equal(detectProviderFromKey('gsk_0123456789abcdefghij'), 'groq');
  assert.equal(detectProviderFromKey('hf_abcdefghijklmnopqrst'), 'huggingface');
  assert.equal(detectProviderFromKey('ghp_abcdefghijklmnopqrst'), 'github');
  assert.equal(detectProviderFromKey('github_pat_11ABCDEFG0'), 'github');
  assert.equal(detectProviderFromKey('csk-0123456789abcdef'), 'cerebras');
  assert.equal(detectProviderFromKey('xai-0123456789abcdef'), 'xai');
  assert.equal(detectProviderFromKey('pplx-0123456789abcdef'), 'perplexity');
  assert.equal(detectProviderFromKey('AIzaSyA0123456789abcdefghijklmnop'), 'gemini');
});

test('a key that does not say is never guessed', () => {
  // `sk-` is shared by OpenAI, Moonshot, DeepSeek, SiliconFlow and others.
  // Guessing would send the key to the wrong service.
  assert.equal(detectProviderFromKey('sk-0123456789abcdefghijklmnop'), null);
  assert.equal(detectProviderFromKey('sk-anything-at-all'), null);
  assert.equal(detectProviderFromKey(''), null);
  assert.equal(detectProviderFromKey('   '), null);
  assert.equal(detectProviderFromKey('some-random-token'), null);
});

test('the key prompt names the API the key belongs to', () => {
  assert.equal(
    apiKeyLabel('openrouter', 'https://openrouter.ai/api/v1'),
    'API key for OpenRouter: ',
  );
  assert.equal(
    apiKeyLabel('nvidia', 'https://integrate.api.nvidia.com/v1'),
    'API key for NVIDIA NIM: ',
  );
  // An endpoint that belongs to no preset is named by its host.
  assert.equal(
    apiKeyLabel('custom', 'https://api.example.com/v1'),
    'API key for api.example.com: ',
  );
});

test('the name of the API comes from the endpoint, not from the stored id', () => {
  assert.equal(providerDisplayName('openrouter', 'https://integrate.api.nvidia.com/v1'), 'NVIDIA NIM');
  assert.equal(providerDisplayName('nvidia', 'https://openrouter.ai/api/v1'), 'OpenRouter');
  assert.equal(providerDisplayName('custom', 'https://api.example.com/v1'), 'api.example.com');
});

test('every preset is complete and speaks one of the three wire formats', () => {
  for (const id of PROVIDERS) {
    const preset = PROVIDER_DEFAULTS[id];
    assert.ok(preset, `${id} has no preset`);
    assert.equal(preset.id, id);
    assert.ok(preset.label.length > 0, `${id} has no label`);
    assert.ok(['openai', 'anthropic', 'gemini'].includes(preset.style), `${id} has an unknown style`);
    assert.ok(['bearer', 'x-api-key', 'api-key', 'query'].includes(preset.auth), `${id} has an unknown auth`);
    if (id === 'custom') {
      // The custom preset is the user's own endpoint: it has no model and no
      // host of its own.
      assert.equal(preset.baseUrl, '');
      continue;
    }
    assert.ok(preset.model.length > 0, `${id} has no default model`);
    if (preset.group === 'hosted') {
      assert.match(preset.baseUrl, /^https:\/\/[^\s]+$/, `${id} has no https endpoint`);
    }
  }
});

test('the free providers the user named are presets', () => {
  const expected = ['nvidia', 'chutes', 'sambanova', 'deepinfra', 'kimi', 'zhipu', 'nebius', 'minimax'];
  for (const id of expected) {
    assert.ok(PROVIDERS.includes(id as (typeof PROVIDERS)[number]), `${id} is missing`);
    assert.match(PROVIDER_DEFAULTS[id as (typeof PROVIDERS)[number]].baseUrl, /^https:\/\//);
  }
});

test('the header wordmark carries the colours of the banner', () => {
  const brand = '▌ VERONICA CODE';
  const colors = rainbowColors([...brand].length);
  assert.equal(colors.length, [...brand].length);
  // The mark walks through the rainbow instead of staying one colour.
  assert.notEqual(colors[0], colors[colors.length - 1]);
  assert.ok(colors.every((color) => /^#[0-9A-F]{6}$/.test(color)));
});
