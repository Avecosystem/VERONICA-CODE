#!/usr/bin/env node
/**
 * Live self-test.
 *
 * Checks the configuration the user actually has, against the provider they
 * actually use, with the key that is stored on this machine:
 *
 *   1. the configuration is complete and the endpoint is trusted
 *   2. the provider answers and the model catalogue can be read
 *   3. the model answers a plain question
 *   4. the full four-agent pipeline runs in a throwaway workspace, the
 *      approval gate fires, and the file the Coder proposes lands on disk
 *
 * Nothing is written outside a temporary directory, and the key is never
 * printed. Run it with:  npm run selftest
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolveConfig, configPath, PROVIDER_DEFAULTS} from '../dist/src/config.js';
import {validateEndpoint} from '../dist/src/safety/endpoint.js';
import {LlmClient} from '../dist/src/llm/client.js';
import {Orchestrator} from '../dist/src/agents/orchestrator.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

const results = [];
let failed = 0;

function check(label, ok, detail = '') {
  results.push({label, ok});
  if (!ok) failed += 1;
  const mark = ok ? '\u001b[32m✔\u001b[39m' : '\u001b[31m✖\u001b[39m';
  console.log(`${mark} ${label}${detail ? `  \u001b[90m${detail}\u001b[39m` : ''}`);
}

function heading(text) {
  console.log(`\n\u001b[1m${text}\u001b[0m`);
}

/**
 * Normalise what a model wrote into a file.
 *
 * Models differ in how they echo a requested string: some write it plain,
 * others write the JSON form with the quotes and the escaped newline still
 * in it. Both are the same content, so the comparison accepts both.
 */
function normaliseContent(value) {
  let text = value.trim();
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      text = JSON.parse(text);
    } catch {
      text = text.slice(1, -1);
    }
  }
  return text.replace(/\\n/g, '\n').trim();
}

const config = resolveConfig({workspace: process.cwd()});

heading('1. Configuration');
console.log(`   config file : ${configPath()}`);
console.log(`   provider    : ${config.provider} (${PROVIDER_DEFAULTS[config.provider]?.label ?? ''})`);
console.log(`   endpoint    : ${config.baseUrl}`);
console.log(`   model       : ${config.model}`);
console.log(`   wire format : ${config.apiStyle} · credential ${config.authStyle}`);
console.log(`   api key     : ${config.apiKey ? `configured (${config.apiKey.length} chars, hidden)` : 'missing'}`);

check('an API key is configured', Boolean(config.apiKey), config.apiKey ? '' : 'run: veronica --configure');
check('an endpoint is configured', Boolean(config.baseUrl));
check('a model is configured', Boolean(config.model), config.model ? '' : 'set one with /model <id>');

const trust = validateEndpoint(config.baseUrl, config.allowedHosts);
check('the endpoint is trusted', trust.ok, trust.ok ? trust.host : (trust.reason ?? 'not trusted'));

if (!config.apiKey || !config.baseUrl) {
  console.log('\n\u001b[31mThe configuration is incomplete — nothing else can be tested.\u001b[39m');
  process.exit(1);
}

const client = new LlmClient({
  providerId: config.provider,
  baseUrl: config.baseUrl,
  apiKey: config.apiKey,
  model: config.model,
  style: config.apiStyle,
  auth: config.authStyle,
  allowedHosts: config.allowedHosts,
  timeoutMs: 60_000,
  retries: 2,
});

heading('2. Provider connection');
let models = [];
try {
  models = await client.listModels();
  check('the provider answers and the catalogue is readable', true, `${models.length} model(s)`);
} catch (error) {
  const code = error?.code ? ` (code: ${error.code})` : '';
  check('the provider answers and the catalogue is readable', false, `${error.message}${code}`);
}

heading('3. A plain question');
try {
  const answer = await client.chat(
    [
      {role: 'system', content: 'Answer with the single word OK and nothing else.'},
      {role: 'user', content: 'Are you reachable?'},
    ],
    {maxTokens: 32},
  );
  check('the model answers', answer.trim().length > 0, `answered: "${answer.trim().slice(0, 60)}"`);
} catch (error) {
  check('the model answers', false, error.message);
}

heading('4. The full pipeline in a throwaway workspace');
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-selftest-'));
console.log(`   workspace   : ${workspace}`);

const target = 'hello.txt';
const content = 'hello from the Veronica Code self-test\n';
const approvals = [];
const events = [];
const task = `Create a file named ${target} whose full content is exactly: ${JSON.stringify(content)}`;

const orchestrator = new Orchestrator({
  client,
  workspace,
  gate: {
    request: async (request) => {
      approvals.push(request);
      // The self-test only ever writes inside its own temporary directory.
      return request.kind === 'file' && request.path === target;
    },
  },
  emit: (event) => {
    events.push(event);
    if (event.type === 'phase' && event.status === 'started') {
      console.log(`   \u001b[90m→ ${event.agent} started\u001b[0m`);
    }
    if (event.type === 'error') {
      console.log(`   \u001b[31m${event.message}\u001b[39m`);
    }
  },
});

// A real model does not always propose the write on the first try, so the run
// is repeated once before it counts as a failure.
let ranWithoutThrowing = true;
for (let attempt = 1; attempt <= 2; attempt += 1) {
  approvals.length = 0;
  events.length = 0;
  try {
    await orchestrator.run(task);
  } catch (error) {
    ranWithoutThrowing = false;
    console.log(`   \u001b[31m${error.message}\u001b[39m`);
  }
  if (approvals.some((request) => request.kind === 'file' && request.path === target)) break;
  if (attempt < 2) {
    console.log('   \u001b[90mthe model proposed no write — trying once more\u001b[39m');
    fs.rmSync(path.join(workspace, target), {force: true});
  }
}
check('the pipeline runs without throwing', ranWithoutThrowing);

const phases = events.filter((event) => event.type === 'phase' && event.status === 'started').map((event) => event.agent);
const skipped = events.filter((event) => event.type === 'phase' && event.status === 'skipped').map((event) => event.agent);
// The Planner is the gate: only a build request walks the whole pipeline. A
// model that classified this task as a question would stop after the Planner,
// and that is a routing decision, not a broken pipeline.
const expected = ['planner', 'coder', 'reviewer', 'executor'];
const inOrder = phases.every((agent, index) => agent === expected[index]);
check(
  'the stages ran in order',
  (inOrder && phases.length === expected.length) || (phases.length === 1 && phases[0] === 'planner' && skipped.length === 3),
  phases.join(' → ') + (skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''),
);

check('the approval gate fired before the write', approvals.some((request) => request.kind === 'file' && request.path === target), `${approvals.length} approval(s) requested`);

const written = path.join(workspace, target);
const fileExists = fs.existsSync(written);
check('the approved file is on disk', fileExists);
if (fileExists) {
  const text = fs.readFileSync(written, 'utf8');
  check('the file has the requested content', normaliseContent(text) === normaliseContent(content), JSON.stringify(text.slice(0, 60)));
}

const done = events.find((event) => event.type === 'done');
check('the pipeline reported a summary', Boolean(done), done?.summary ?? '');

heading('Result');
const passed = results.length - failed;
console.log(`   ${passed}/${results.length} checks passed`);
if (failed > 0) {
  console.log('   \u001b[31mSomething is not working — the failed lines above say what.\u001b[39m');
  console.log(`   workspace kept for inspection: ${workspace}`);
  process.exit(1);
}
console.log('   \u001b[32mEverything works: the key, the provider and the whole pipeline.\u001b[39m');
console.log(`   workspace: ${workspace}`);
void repoRoot;
