import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync, statSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseCliArgs, helpText} from '../src/cli.js';
import {
  LAUNCHER_NAME,
  installLauncher,
  launcherPath,
  launcherSupported,
  removeLauncher,
} from '../src/launcher/macApp.js';
import {MASCOT_HEIGHT, MASCOT_WIDTH} from '../src/ui/mascot.js';
import {splashPlan, splashRows} from '../src/ui/components/Splash.js';

/**
 * Round twelve — the welcome screen and the Spotlight launcher.
 *
 * The welcome screen has the mascot at the side, the slash mark in the middle,
 * the frozen VERONICA CODE wordmark below it, and the small facts at the
 * bottom. The Spotlight launcher tests stay the same.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('the welcome box holds the mascot, the wordmark and the facts', () => {
  const plan = splashPlan(120, 40);

  assert.equal(plan.bordered, true, 'the box keeps its border');
  assert.equal(plan.art, 'wide', 'the wide wordmark is drawn on a wide terminal');
  assert.equal(plan.mascot, true, 'the mascot stands at the side');
  assert.equal(plan.slash, true, 'the slash mark is drawn');
  assert.equal(plan.info, true, 'the info line is drawn');
  assert.equal(plan.note, false, 'no note by default');
  assert.equal(plan.credit, true, 'the credit line is drawn');
  assert.equal(plan.rows, 40, 'the box fills the transcript band');
  assert.equal(plan.contentRows, 38, 'content rows match');
  assert.equal(MASCOT_HEIGHT, 18);
  assert.equal(MASCOT_WIDTH, 10);
});

test('the splash never draws more rows than it was given', () => {
  for (const width of [20, 40, 60, 80, 100, 120, 200]) {
    for (const height of [3, 5, 8, 12, 20, 32, 40]) {
      const rows = splashRows(width, height);
      assert.equal(rows, height, `${width}×${height} should fill its band`);
    }
  }
  // Very small terminals get a single line, not the full height
  assert.equal(splashRows(10, 2), 1);
  assert.equal(splashRows(10, 1), 1);
});

test('a short terminal gives up the mascot before the wordmark', () => {
  const tall = splashPlan(120, 40);
  const short = splashPlan(120, 12);
  assert.equal(tall.art, 'wide', 'the tall terminal keeps the wide wordmark');
  assert.equal(tall.mascot, true, 'the tall terminal keeps the mascot');
  assert.equal(short.mascot, false, 'the mascot drops first');
  // The wide wordmark can still fit without the mascot
  assert.equal(short.art, 'wide', 'the wide wordmark fits without the mascot');
  // Mascot goes first in degradation order
  assert.ok(!short.mascot, 'mascot drops before wordmark');
});

test('a narrow terminal stacks the wordmark and keeps the mascot', () => {
  const plan = splashPlan(80, 40);
  assert.equal(plan.art, 'stacked', 'the wordmark is stacked when it cannot be one line');
  assert.equal(plan.mascot, true, 'the mascot is still there');
});

test('the mascot PNG is not published to npm', async () => {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'));
  const files: string[] = manifest.files ?? [];
  assert.ok(!files.includes('assets'), 'the PNG folder is not published');
  assert.ok(!files.includes('assets/veronica-mascot.png'));
  assert.ok(files.includes('dist/src'));
});

test('the launcher is a macOS bundle with the right parts', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'veronica-r12-'));
  try {
    const result = installLauncher({
      version: '0.1.0',
      home,
      nodePath: '/opt/node/bin/node',
      entryPath: '/opt/app/dist/src/index.js',
    });

    assert.equal(result.path, launcherPath(home));
    assert.equal(result.replaced, false, 'there was no launcher before');

    const plist = await readFile(path.join(result.path, 'Contents', 'Info.plist'), 'utf8');
    assert.match(plist, /<string>Veronica Code<\/string>/);
    assert.match(plist, /com\.avecosystem\.veronica-code/);

    const script = path.join(result.path, 'Contents', 'MacOS', LAUNCHER_NAME);
    // Windows has no POSIX permission bits, so the executable bit only means
    // something on the platforms that have one.
    if (process.platform !== 'win32') {
      const mode = statSync(script).mode & 0o777;
      assert.equal(mode, 0o755, 'the launcher can be started');
    }
    const text = await readFile(script, 'utf8');
    assert.match(text, /osascript/, 'the launcher opens Terminal.app');
    assert.match(text, /'\/opt\/node\/bin\/node'/);
    assert.match(text, /'\/opt\/app\/dist\/src\/index\.js'/);

    const apple = await readFile(path.join(result.path, 'Contents', 'Resources', 'launch.applescript'), 'utf8');
    assert.match(apple, /quoted form of/, 'the paths are quoted by AppleScript, not by hand');

    // Nothing secret ever goes into the bundle.
    assert.ok(!/api[_-]?key/i.test(text), 'the launcher holds no credential');

    assert.equal(removeLauncher(home), true, 'the launcher can be taken away again');
    assert.equal(removeLauncher(home), false, 'there is nothing left to remove');
  } finally {
    await rm(home, {recursive: true, force: true});
  }
});

test('the launcher is only offered where Spotlight exists', () => {
  assert.equal(launcherSupported('darwin'), true);
  assert.equal(launcherSupported('linux'), false);
  assert.equal(launcherSupported('win32'), false);
});

test('the CLI knows the launcher commands', () => {
  const install = parseCliArgs(['--install-launcher']);
  assert.equal(install.installLauncher, true);
  assert.equal(install.removeLauncher, false);

  const remove = parseCliArgs(['--remove-launcher']);
  assert.equal(remove.removeLauncher, true);
  assert.equal(remove.installLauncher, false);

  const help = helpText();
  assert.match(help, /--install-launcher/);
  assert.match(help, /--remove-launcher/);
});