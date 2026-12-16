import assert from 'node:assert/strict';
import {test} from 'node:test';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {LlmClient} from '../src/llm/client.js';
import {KEY_PREFIXES} from '../src/llm/keyVendor.js';
import {
  KEY_ROUTES,
  modelCatalogueBases,
  modelCatalogueUrls,
  normalizeModelEntries,
  normalizeModelIds,
  probeModelCatalogue,
  resolveRoute,
  routeForKey,
} from '../src/llm/router.js';

/**
 * Round eleven — the router.
 *
 * One module that decides where a request goes and how the answer is read
 * back: a key that names its service, a fallback that assumes the
 * OpenAI-compatible format against the endpoint the user chose, a catalogue
 * that is read in parallel and normalised into one shape.
 *
 * Everything here is in-memory and local: no database, no cache on disk, and
 * no request that leaves the machine except the probe against the endpoint
 * under test.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

interface TestServer {
  base: string;
  paths: string[];
  close: () => Promise<void>;
}

async function startServer(handler: (path: string) => {status: number; body: unknown}): Promise<TestServer> {
  const paths: string[] = [];
  const server = http.createServer((request, response) => {
    const path = request.url ?? '';
    paths.push(path);
    const answer = handler(path);
    response.writeHead(answer.status, {'content-type': 'application/json'});
    response.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    paths,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** The send function the router expects: one base URL in, one body out. */
function makeSend(): (base: string) => Promise<unknown> {
  return async (base: string) => {
    const response = await fetch(`${base}/models`);
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`) as Error & {status?: number};
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
}

test('the prefix registry knows every prefix and where it belongs', () => {
  assert.equal(KEY_ROUTES.length, KEY_PREFIXES.length);
  for (const entry of KEY_PREFIXES) {
    const route = KEY_ROUTES.find((candidate) => candidate.prefix === entry.prefix);
    assert.ok(route, `no route for ${entry.prefix}`);
    assert.equal(route.id, entry.provider);
    assert.ok(route.baseUrl.startsWith('https://'), `${entry.prefix} has no https endpoint`);
    assert.ok(route.headerName, `${entry.prefix} has no header for the credential`);
  }
});

test('a key that names its service is routed there', () => {
  const nvidia = routeForKey('nvapi-abc123');
  assert.equal(nvidia?.id, 'nvidia');
  assert.equal(nvidia?.baseUrl, 'https://integrate.api.nvidia.com/v1');
  assert.equal(nvidia?.headerName, 'authorization');
  assert.equal(nvidia?.source, 'prefix');

  const anthropic = routeForKey('sk-ant-abc123');
  assert.equal(anthropic?.id, 'anthropic');
  assert.equal(anthropic?.headerName, 'x-api-key');
});

test('a key that does not say is never guessed', () => {
  // `sk-` belongs to too many services to guess.
  assert.equal(routeForKey('sk-abc123'), null);
  assert.equal(routeForKey('   '), null);
});

test('a key that does not name its API is assumed to be OpenAI-compatible', () => {
  // The endpoint the user chose wins, and the OpenAI-compatible format is
  // assumed for a hand-written endpoint.
  const custom = resolveRoute({key: 'sk-unknown', baseUrl: 'https://api.example.com/v1'});
  assert.equal(custom?.baseUrl, 'https://api.example.com/v1');
  assert.equal(custom?.apiStyle, 'openai');
  assert.equal(custom?.authStyle, 'bearer');
  assert.equal(custom?.source, 'explicit');

  // Nothing is known at all: the app has to ask instead of guessing.
  assert.equal(resolveRoute({key: 'sk-unknown'}), null);

  // The provider that is configured is the fallback.
  const fallback = resolveRoute({key: 'sk-unknown', provider: 'openai'});
  assert.equal(fallback?.id, 'openai');
  assert.equal(fallback?.baseUrl, 'https://api.openai.com/v1');
  assert.equal(fallback?.source, 'fallback');
});

test('the catalogue URLs cover both shapes of an endpoint', () => {
  assert.deepEqual(modelCatalogueUrls('https://api.example.com'), [
    'https://api.example.com/models',
    'https://api.example.com/v1/models',
  ]);
  assert.deepEqual(modelCatalogueUrls('https://api.example.com/v1'), ['https://api.example.com/v1/models']);
  assert.deepEqual(modelCatalogueBases('https://api.example.com/v1/chat/completions'), [
    'https://api.example.com/v1',
  ]);
});

test('every catalogue shape becomes the same list', () => {
  const cases: Array<{payload: unknown; ids: string[]}> = [
    // OpenAI, OpenRouter, Groq, DeepInfra, Together, Fireworks…
    {payload: {data: [{id: 'gpt-4o'}, {id: 'gpt-4o-mini'}]}, ids: ['gpt-4o', 'gpt-4o-mini']},
    // A bare array.
    {payload: ['model-a', 'model-b'], ids: ['model-a', 'model-b']},
    // Strings inside the usual key.
    {payload: {data: ['model-a']}, ids: ['model-a']},
    // Ollama.
    {payload: {models: [{name: 'llama3:latest'}]}, ids: ['llama3:latest']},
    // Gemini writes `models/<id>`.
    {payload: {models: [{name: 'models/gemini-1.5-pro', displayName: 'Gemini 1.5 Pro'}]}, ids: ['gemini-1.5-pro']},
    // A gateway that wraps the list.
    {payload: {result: [{model: 'model-x'}]}, ids: ['model-x']},
    {payload: {items: ['model-y']}, ids: ['model-y']},
    // Nested one level deeper.
    {payload: {result: {data: [{id: 'model-z'}]}}, ids: ['model-z']},
  ];
  for (const entry of cases) {
    assert.deepEqual(normalizeModelIds(entry.payload), entry.ids, JSON.stringify(entry.payload));
  }
  // The same list twice is still one list.
  assert.deepEqual(normalizeModelIds({data: [{id: 'a'}, {id: 'a'}]}), ['a']);
});

test('the normaliser keeps what the provider publishes and invents nothing', () => {
  const entries = normalizeModelEntries({
    data: [{id: 'vendor/model', name: 'Vendor Model', context_length: 128000}],
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.id, 'vendor/model');
  assert.equal(entries[0]?.label, 'Vendor Model');
  assert.equal(entries[0]?.contextLength, 128000);

  const bare = normalizeModelEntries({data: [{id: 'plain'}]});
  assert.equal(bare[0]?.label, undefined, 'no label is invented');
  assert.equal(bare[0]?.contextLength, undefined, 'no context window is invented');
});

test('Gemini models that cannot answer are left out', () => {
  const ids = normalizeModelIds({
    models: [
      {name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent']},
      {name: 'models/gemini-1.5-pro', supportedGenerationMethods: ['generateContent']},
    ],
  });
  assert.deepEqual(ids, ['gemini-1.5-pro']);
});

test('the catalogue is read in parallel — both shapes are asked for at once', async () => {
  const server = await startServer(() => ({status: 200, body: {data: [{id: 'model-a'}]}}));
  try {
    const probe = await probeModelCatalogue({
      bases: modelCatalogueBases(server.base),
      send: makeSend(),
    });
    assert.deepEqual(probe.models.map((model) => model.id), ['model-a']);
    // Both candidates were asked for: the probe does not wait for one to fail.
    // The winner is returned as soon as it answers, so the second request is
    // still on its way — give it a moment to land.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(server.paths.includes('/models'), 'the first shape was asked for');
    assert.ok(server.paths.includes('/v1/models'), 'the second shape was asked for');
  } finally {
    await server.close();
  }
});

test('an endpoint that only publishes /v1/models is still found', async () => {
  const server = await startServer((path) =>
    path === '/v1/models'
      ? {status: 200, body: {data: [{id: 'model-b'}]}}
      : {status: 404, body: {error: 'not found'}},
  );
  try {
    const probe = await probeModelCatalogue({
      bases: modelCatalogueBases(server.base),
      send: makeSend(),
    });
    assert.deepEqual(probe.models.map((model) => model.id), ['model-b']);
  } finally {
    await server.close();
  }
});

test('the clearest error is the one that is reported', async () => {
  const server = await startServer((path) =>
    path === '/models'
      ? {status: 401, body: {error: 'unauthorized'}}
      : {status: 404, body: {error: 'not found'}},
  );
  try {
    await assert.rejects(
      probeModelCatalogue({bases: modelCatalogueBases(server.base), send: makeSend()}),
      (error: unknown) => (error as {status?: number}).status === 401,
    );
  } finally {
    await server.close();
  }
});

test('an empty catalogue is an answer, not a failure', async () => {
  const server = await startServer(() => ({status: 200, body: {data: []}}));
  try {
    const probe = await probeModelCatalogue({
      bases: modelCatalogueBases(server.base),
      send: makeSend(),
    });
    assert.deepEqual(probe.models, []);
  } finally {
    await server.close();
  }
});

test('the client reads the catalogue through the router', async () => {
  const server = await startServer((path) =>
    path === '/v1/models'
      ? {status: 200, body: {data: [{id: 'router-model', display_name: 'Router Model'}]}}
      : {status: 404, body: {error: 'not found'}},
  );
  try {
    const client = new LlmClient({
      providerId: 'custom',
      baseUrl: `${server.base}/v1`,
      apiKey: 'test-key',
      model: 'router-model',
    });
    const models = await client.listModels();
    assert.deepEqual(models.map((model) => model.id), ['router-model']);
    assert.equal(models[0]?.label, 'Router Model');
  } finally {
    await server.close();
  }
});

test('the router never asks a host the user did not choose', async () => {
  // A key that names nothing and an endpoint that is unknown: there is
  // nothing to ask, so the router answers with no route at all.
  assert.equal(resolveRoute({key: 'sk-unknown'}), null);
  // And a route always carries the endpoint it belongs to.
  const route = routeForKey('gsk_abc');
  assert.ok(route?.baseUrl.startsWith('https://'));
});

test('the CI workflow pins the macOS image instead of chasing the newest one', async () => {
  // `macos-latest` points at the newest arm64 pool, and a job that waits there
  // is cancelled while it is still queued — no step ever runs. The image is
  // pinned on purpose, so a future edit cannot drift back silently.
  const workflow = await readFile(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
  const matrix = workflow.split('\n').find((line) => line.trim().startsWith('os: ['));
  assert.ok(matrix, 'the CI matrix is still there');
  assert.ok(matrix.includes('macos-15'), 'the macOS image is pinned');
  assert.ok(!matrix.includes('macos-latest'), 'the macOS image does not float');
});
