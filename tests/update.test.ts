/**
 * The release check.
 *
 * The check stands between a broken feed and the startup screen, so the two
 * things worth locking down are: the comparison never turns a stray tag into
 * an update (or a downgrade loop), and every lookup failure is simply "no
 * update" rather than something the user has to see.
 */
import assert from 'node:assert/strict';
import React from 'react';
import {renderToString} from 'ink';
import {test} from 'node:test';

const {checkForUpdate, updateFeedUrl, versionNewer} = await import('../src/update.js');
const {Splash, splashPlan} = await import('../src/ui/components/Splash.js');

/** The colour codes Ink writes around the text. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** Run a body with a stubbed global fetch, then put the real one back. */
async function withFetch(
  stub: () => Promise<unknown>,
  body: () => Promise<void>,
): Promise<void> {
  const original = globalThis.fetch;
  globalThis.fetch = stub as unknown as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = original;
  }
}

test('a newer version compares as newer, whatever the leading v', () => {
  assert.equal(versionNewer('0.2.0', '0.1.9'), true);
  assert.equal(versionNewer('v0.2.0', '0.1.0'), true);
  assert.equal(versionNewer('1.0.1', '1.0'), true);
  assert.equal(versionNewer('0.10.0', '0.9.0'), true);
});

test('the same version and an older one are never an update', () => {
  assert.equal(versionNewer('0.1.0', '0.1.0'), false);
  assert.equal(versionNewer('1.0', '1.0.0'), false);
  assert.equal(versionNewer('0.1.9', '0.2.0'), false);
});

test('a version that cannot be read is never an update', () => {
  assert.equal(versionNewer('nonsense', '0.1.0'), false);
  assert.equal(versionNewer('v1.2.x', '0.1.0'), false);
  assert.equal(versionNewer('', '0.1.0'), false);
});

test('the feed follows the mirror override', () => {
  const original = process.env.VERONICA_UPDATE_FEED;
  try {
    delete process.env.VERONICA_UPDATE_FEED;
    assert.match(updateFeedUrl(), /api\.github\.com/);
    process.env.VERONICA_UPDATE_FEED = 'https://mirror.test/latest';
    assert.equal(updateFeedUrl(), 'https://mirror.test/latest');
  } finally {
    if (original === undefined) delete process.env.VERONICA_UPDATE_FEED;
    else process.env.VERONICA_UPDATE_FEED = original;
  }
});

test('a published tag newer than the running version is reported', async () => {
  await withFetch(
    async () => ({ok: true, json: async () => ({tag_name: 'v0.2.0'})}),
    async () => {
      const status = await checkForUpdate({current: '0.1.0', url: 'https://mirror.test/latest'});
      assert.deepEqual(status, {current: '0.1.0', latest: '0.2.0', available: true});
    },
  );
});

test('the release name stands in when there is no tag', async () => {
  await withFetch(
    async () => ({ok: true, json: async () => ({name: '0.3.0'})}),
    async () => {
      const status = await checkForUpdate({current: '0.1.0', url: 'https://mirror.test/latest'});
      assert.equal(status?.latest, '0.3.0');
      assert.equal(status?.available, true);
    },
  );
});

test('every failure is simply no update', async () => {
  await withFetch(
    async () => ({ok: false, json: async () => ({})}),
    async () => {
      assert.equal(await checkForUpdate({current: '0.1.0', url: 'https://mirror.test/latest'}), null);
    },
  );
  await withFetch(
    async () => {
      throw new Error('no network');
    },
    async () => {
      assert.equal(await checkForUpdate({current: '0.1.0', url: 'https://mirror.test/latest'}), null);
    },
  );
  await withFetch(
    async () => ({ok: true, json: async () => ({})}),
    async () => {
      assert.equal(await checkForUpdate({current: '0.1.0', url: 'https://mirror.test/latest'}), null);
    },
  );
});

test('the update hint is a hero line of its own', () => {
  const plain = splashPlan(120, 40, true, false);
  const hinted = splashPlan(120, 40, true, true);
  assert.equal(hinted.heroRows, plain.heroRows + 1, 'the hint earns one extra row');
});

test('the welcome screen draws the update hint under the agent flow', () => {
  const output = renderToString(
    React.createElement(Splash, {
      version: '0.1.0',
      width: 120,
      height: 40,
      api: 'NVIDIA NIM',
      model: 'minimaxai/minimax-m3.1-flash',
      mode: 'Build',
      workspace: '/Users/ankanbayen/projects/demo',
      updateAvailable: '0.2.0',
    }),
    {columns: 120},
  );
  const lines = output.replace(ANSI, '').replace(/\n$/, '').split('\n');
  assert.ok(
    lines.some((line) => line.includes('/update to install v0.2.0')),
    'the /update hint is on the welcome screen',
  );
});
