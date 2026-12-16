import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const temporaryHome = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-home-'));
process.env.HOME = temporaryHome;
process.env.USERPROFILE = temporaryHome;
process.env.APPDATA = path.join(temporaryHome, 'AppData', 'Roaming');
process.env.XDG_CONFIG_HOME = path.join(temporaryHome, '.config');

const {configDir, configPath, loadStoredConfig, resolveConfig, saveStoredConfig} = await import('../src/config.js');
const {redact} = await import('../src/util/logger.js');

test('the config directory follows the platform convention', () => {
  const dir = configDir();
  assert.ok(path.isAbsolute(dir));
  assert.ok(dir.endsWith(path.join('veronica-code')));
});

test('the saved configuration round-trips', () => {
  saveStoredConfig({
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-4.5',
    apiKey: 'sk-test-value',
  });
  const stored = loadStoredConfig();
  assert.ok(stored);
  assert.equal(stored.provider, 'openrouter');
  assert.equal(stored.model, 'anthropic/claude-sonnet-4.5');
  assert.equal(stored.apiKey, 'sk-test-value');
});

test('the config file is owner-only on POSIX', {skip: process.platform === 'win32'}, () => {
  const stats = fs.statSync(configPath());
  assert.equal(stats.mode & 0o777, 0o600);
});

test('a fresh install has no API, no endpoint and no model', () => {
  // Nothing has been chosen yet: the app must not fall back to OpenRouter or
  // to any other preset, because the interface would then name an API the
  // user never configured.
  fs.rmSync(configPath(), {force: true});
  for (const name of [
    'VERONICA_API_KEY',
    'VERONICA_MODEL',
    'VERONICA_BASE_URL',
    'VERONICA_PROVIDER',
    'VERONICA_API_STYLE',
    'VERONICA_AUTH_STYLE',
  ]) {
    delete process.env[name];
  }
  const config = resolveConfig({workspace: '/tmp'});
  assert.equal(config.provider, 'custom');
  assert.equal(config.baseUrl, '');
  assert.equal(config.model, '');
  assert.equal(config.apiKey, '');
  assert.equal(config.apiStyle, 'openai');
  assert.equal(config.authStyle, 'bearer');
});

test('environment variables override the stored configuration', () => {
  process.env.VERONICA_API_KEY = 'sk-from-env';
  process.env.VERONICA_MODEL = 'model-from-env';
  const config = resolveConfig({workspace: '/tmp'});
  assert.equal(config.apiKey, 'sk-from-env');
  assert.equal(config.model, 'model-from-env');
  delete process.env.VERONICA_API_KEY;
  delete process.env.VERONICA_MODEL;
});

test('CLI overrides win over everything else', () => {
  const config = resolveConfig({
    workspace: '/tmp',
    overrides: {model: 'model-from-cli', allowedHosts: ['example.com']},
  });
  assert.equal(config.model, 'model-from-cli');
  assert.deepEqual(config.allowedHosts, ['example.com']);
});

test('credentials are redacted before they reach a log line', () => {
  assert.equal(redact('key sk-abcdefghijklmnopqrstuvwxyz'), 'key [REDACTED]');
  assert.equal(redact('AIzaSyA1234567890abcdefghijklmnopqrstuv'), '[REDACTED]');
  assert.equal(redact('nothing secret here'), 'nothing secret here');
});
