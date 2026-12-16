import assert from 'node:assert/strict';
import http from 'node:http';
import {test} from 'node:test';

const {
  API_STYLES,
  AUTH_STYLES,
  PROVIDER_DEFAULTS,
  PROVIDERS,
  detectApiStyle,
  isProviderId,
} = await import('../src/config.js');
const {LlmClient} = await import('../src/llm/client.js');
const {adapterForStyle, createOpenAiAdapter, normaliseBaseUrl} = await import('../src/llm/providers.js');
const {BUILTIN_TRUSTED_HOSTS, validateEndpoint} = await import('../src/safety/endpoint.js');

test('every provider preset is complete and usable', () => {
  for (const id of PROVIDERS) {
    const preset = PROVIDER_DEFAULTS[id];
    assert.ok(preset, `missing preset for ${id}`);
    assert.equal(preset.id, id);
    assert.ok(API_STYLES.includes(preset.style), `${id} has an unknown style`);
    assert.ok(AUTH_STYLES.includes(preset.auth), `${id} has an unknown auth style`);
    assert.ok(preset.hint.length > 0, `${id} has no hint`);
    if (id !== 'custom') assert.ok(preset.baseUrl.startsWith('http'), `${id} has no base URL`);
  }
});

test('the registry covers the major providers', () => {
  for (const id of ['openrouter', 'openai', 'anthropic', 'gemini', 'deepseek', 'groq', 'together', 'custom']) {
    assert.ok(isProviderId(id), `${id} should be a known provider`);
  }
  assert.ok(PROVIDERS.length >= 18);
});

test('the wire format is detected from the endpoint', () => {
  assert.equal(detectApiStyle('https://generativelanguage.googleapis.com/v1beta'), 'gemini');
  assert.equal(detectApiStyle('https://api.anthropic.com/v1'), 'anthropic');
  assert.equal(detectApiStyle('https://api.groq.com/openai/v1'), 'openai');
});

test('every built-in provider host is trusted', () => {
  for (const id of PROVIDERS) {
    const preset = PROVIDER_DEFAULTS[id];
    if (!preset.baseUrl || preset.group === 'local') continue;
    const host = new URL(preset.baseUrl).hostname;
    assert.ok(
      BUILTIN_TRUSTED_HOSTS.includes(host),
      `${id} points at ${host}, which is not on the trusted host list`,
    );
    assert.equal(validateEndpoint(preset.baseUrl, []).ok, true, `${id} should pass the trust check`);
  }
});

test('an unknown host still needs an acknowledgement', () => {
  const check = validateEndpoint('https://api.example.com/v1', []);
  assert.equal(check.ok, false);
  assert.equal(validateEndpoint('https://api.example.com/v1', ['api.example.com']).ok, true);
});

test('the base URL is normalised', () => {
  assert.equal(normaliseBaseUrl('https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1');
  assert.equal(normaliseBaseUrl('https://api.example.com/v1/'), 'https://api.example.com/v1');
  assert.equal(normaliseBaseUrl('https://api.example.com'), 'https://api.example.com');
});

test('the client tries the /v1 form when the endpoint has no version segment', () => {
  const client = new LlmClient({
    providerId: 'custom',
    baseUrl: 'https://api.example.com',
    apiKey: 'key',
    model: 'model',
    style: 'openai',
  });
  assert.deepEqual(client.baseUrlCandidates(), ['https://api.example.com', 'https://api.example.com/v1']);

  const versioned = new LlmClient({
    providerId: 'custom',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'key',
    model: 'model',
    style: 'openai',
  });
  assert.deepEqual(versioned.baseUrlCandidates(), ['https://api.example.com/v1']);
});

test('the credential is attached in the requested style', () => {
  const bearer = createOpenAiAdapter('bearer').buildChatRequest('https://api.example.com/v1', 'secret', 'm', [], {});
  assert.equal((bearer.init.headers as Record<string, string>).authorization, 'Bearer secret');

  const header = createOpenAiAdapter('x-api-key').buildChatRequest('https://api.example.com/v1', 'secret', 'm', [], {});
  assert.equal((header.init.headers as Record<string, string>)['x-api-key'], 'secret');

  const query = createOpenAiAdapter('query').buildChatRequest('https://api.example.com/v1', 'secret', 'm', [], {});
  assert.match(String(query.url), /key=secret$/);

  const azure = createOpenAiAdapter('api-key').buildChatRequest('https://api.example.com/v1', 'secret', 'm', [], {});
  assert.equal((azure.init.headers as Record<string, string>)['api-key'], 'secret');
});

test('the adapter follows the wire format', () => {
  assert.equal(adapterForStyle('openai').id, 'openai-compatible');
  assert.equal(adapterForStyle('anthropic').id, 'anthropic');
  assert.equal(adapterForStyle('gemini').id, 'gemini');
});

test('a provider without a model catalogue says so instead of failing hard', async () => {
  const server = http.createServer((request, response) => {
    if (request.url?.endsWith('/models')) {
      response.writeHead(404, {'content-type': 'application/json'});
      response.end('{"error":"not found"}');
      return;
    }
    response.writeHead(200, {'content-type': 'application/json'});
    response.end('{"choices":[{"message":{"content":"pong"}}]}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const client = new LlmClient({
      providerId: 'custom',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'key',
      model: 'model',
      style: 'openai',
    });
    await assert.rejects(
      () => client.listModels(),
      (error: unknown) => (error as {code?: string}).code === 'no-catalogue',
    );
    const reply = await client.chat([{role: 'user', content: 'ping'}]);
    assert.equal(reply, 'pong');
  } finally {
    server.close();
  }
});
