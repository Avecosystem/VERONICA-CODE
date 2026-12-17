#!/usr/bin/env node
/**
 * The performance baseline.
 *
 * Two things decide how fast Veronica Code feels: how long the process takes
 * to become useful, and how many model calls one message costs — that is the
 * waiting and the bill. Neither needs a network, so every number below is
 * measured on this machine, in this run:
 *
 *   startup        the built CLI, cold, for each command that does not need
 *                  the terminal UI (plus bare node as the floor);
 *   first frame    the real terminal, on a pty: the banner and then the
 *                  welcome box (scripts/pty/benchmark.py);
 *   model calls    the orchestrator with a scripted provider, so the count is
 *                  exact: one question is a chat, a build is the pipeline.
 *
 * Usage:
 *   node scripts/bench.mjs             # the numbers
 *   node scripts/bench.mjs --json      # one JSON object
 *   node scripts/bench.mjs --check     # exit 1 when a budget is missed
 *   node scripts/bench.mjs --runs 9    # more samples for the startup numbers
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'dist', 'src', 'index.js');
const PTY_BENCH = path.join(ROOT, 'scripts', 'pty', 'benchmark.py');

/**
 * The budgets the gate holds the numbers to.
 *
 * The startup budgets are generous on purpose — a loaded CI machine is slow,
 * not wrong — while the model-call budgets are exact, because one extra call
 * per message is a real price on every single message.
 */
const BUDGETS = {
  'startup · bare node': 500,
  'startup · --version': 1500,
  'startup · --help': 1500,
  'startup · --list-providers': 2000,
  'model calls · a question': 1,
  'model calls · a build': 7,
  'model calls · a build + one question': 8,
};

const PLAN = {
  goal: 'a landing page',
  steps: [{file: 'index.html', action: 'create', detail: 'the page itself'}],
};

function parseArgs(argv) {
  const runsAt = argv.indexOf('--runs');
  const runs = runsAt >= 0 ? Math.max(1, Number(argv[runsAt + 1]) || 0) : 5;
  return {runs, json: argv.includes('--json'), check: argv.includes('--check')};
}

/** Time one cold start of the built command. */
function runOnce(args) {
  const started = process.hrtime.bigint();
  const result = spawnSync(process.execPath, args, {cwd: ROOT, stdio: 'ignore'});
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  if (result.status !== 0) throw new Error(`node ${args.join(' ')} exited ${result.status}`);
  return ms;
}

function sample(args, runs) {
  const values = [];
  for (let index = 0; index < runs; index += 1) values.push(runOnce(args));
  values.sort((left, right) => left - right);
  return Math.round(values[Math.floor(values.length / 2)] * 1000) / 1000;
}

function json(value) {
  return JSON.stringify(value);
}

/**
 * Run one scripted conversation and return how many model calls it took.
 *
 * The provider is a function, so the answer is exact and instant: the count is
 * the shape of the pipeline, not the speed of the network.
 */
async function countCalls(kind) {
  const module = await import(pathToFileURL(path.join(ROOT, 'dist/src/agents/orchestrator.js')).href);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-bench-'));
  const turns = {planner: 0, coder: 0, reviewer: 0, executor: 0};
  let calls = 0;
  let planFile = '';

  const client = {
    chat: async (messages) => {
      calls += 1;
      const system = messages.find((message) => message.role === 'system')?.content ?? '';
      const last = messages.at(-1)?.content ?? '';
      if (system.includes('PLANNER agent')) {
        turns.planner += 1;
        if (kind === 'question') return json({intent: 'answer', answer: 'This file is the entry point.'});
        if (turns.planner === 1 && kind === 'build-question') {
          return json({intent: 'confirm', answer: 'Which stack should the page use?'});
        }
        return json({intent: 'build', plan: PLAN});
      }
      if (system.includes('CODER agent')) {
        turns.coder += 1;
        if (!planFile) planFile = /\.veronica\/plans\/\S+/.exec(last)?.[0] ?? '';
        if (turns.coder === 1 && planFile) {
          return json({summary: 'reading the plan', actions: [{type: 'read_file', path: planFile}]});
        }
        if (turns.coder === 2) {
          return json({
            summary: 'writing the page',
            actions: [{type: 'write_file', path: 'index.html', content: '<h1>hi</h1>'}],
          });
        }
        return json({summary: 'the page is written', actions: []});
      }
      if (system.includes('REVIEWER agent')) {
        turns.reviewer += 1;
        return json({summary: 'the page matches the plan', actions: []});
      }
      if (system.includes('EXECUTOR agent')) {
        turns.executor += 1;
        if (turns.executor === 1) {
          return json({
            summary: 'running the check',
            actions: [{type: 'run_command', command: 'node --version', reason: 'the verification command'}],
          });
        }
        return json({summary: 'the check passes', actions: []});
      }
      return json({summary: 'no work to do', actions: []});
    },
  };

  try {
    const orchestrator = new module.Orchestrator({
      client,
      workspace,
      gate: {request: async () => true},
      questionGate: {request: async () => 'plain HTML, no framework'},
      emit: () => {},
    });
    await orchestrator.run(kind === 'question' ? 'what does index.html do?' : 'build me a landing page');
  } finally {
    fs.rmSync(workspace, {recursive: true, force: true});
  }
  return {calls, turns};
}

/** The first-frame numbers, measured on a pty by the Python harness. */
function firstFrame() {
  const result = spawnSync('python3', [PTY_BENCH, '--json'], {cwd: ROOT, encoding: 'utf8'});
  if (result.status !== 0 || !result.stdout) return null;
  const line = result.stdout.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

async function main() {
  const {runs, json: asJson, check} = parseArgs(process.argv.slice(2));
  const metrics = [];

  metrics.push({name: 'startup · bare node', value: sample(['-e', '0'], runs), unit: 'ms'});
  metrics.push({name: 'startup · --version', value: sample([ENTRY, '--version'], runs), unit: 'ms'});
  metrics.push({name: 'startup · --help', value: sample([ENTRY, '--help'], runs), unit: 'ms'});
  metrics.push({
    name: 'startup · --list-providers',
    value: sample([ENTRY, '--list-providers'], runs),
    unit: 'ms',
  });

  const frame = firstFrame();
  if (frame) {
    metrics.push({name: 'first frame · boot banner', value: frame.boot_ms, unit: 'ms'});
    metrics.push({name: 'first frame · welcome box', value: frame.welcome_ms, unit: 'ms'});
  }

  const question = await countCalls('question');
  const build = await countCalls('build');
  const buildQuestion = await countCalls('build-question');
  metrics.push({name: 'model calls · a question', value: question.calls, unit: 'calls'});
  metrics.push({name: 'model calls · a build', value: build.calls, unit: 'calls'});
  metrics.push({name: 'model calls · a build + one question', value: buildQuestion.calls, unit: 'calls'});

  const missed = metrics.filter(
    (metric) => metric.name in BUDGETS && (metric.value === null || metric.value > BUDGETS[metric.name]),
  );

  if (asJson) {
    console.log(
      JSON.stringify({
        runs,
        metrics: Object.fromEntries(metrics.map((metric) => [metric.name, metric.value])),
        turns: {question: question.turns, build: build.turns, buildQuestion: buildQuestion.turns},
        missed: missed.map((metric) => metric.name),
      }),
    );
    return missed.length > 0 && check ? 1 : 0;
  }

  console.log(`performance baseline (median of ${runs} runs)`);
  for (const metric of metrics) {
    const budget = BUDGETS[metric.name];
    const limit = budget === undefined ? '' : `  (budget ${budget}${metric.unit})`;
    const over = budget !== undefined && (metric.value === null || metric.value > budget) ? '  OVER' : '';
    console.log(`  ${metric.name.padEnd(38)} ${String(metric.value).padStart(8)} ${metric.unit}${limit}${over}`);
  }
  console.log('');
  console.log(`  a build asks the provider: planner ${build.turns.planner}, coder ${build.turns.coder}, ` +
    `reviewer ${build.turns.reviewer}, executor ${build.turns.executor}`);

  if (!check) return 0;
  if (missed.length === 0) return 0;
  for (const metric of missed) console.error(`over budget: ${metric.name} = ${metric.value}${metric.unit}`);
  return 1;
}

process.exitCode = await main();
