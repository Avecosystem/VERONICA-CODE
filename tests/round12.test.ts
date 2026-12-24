import assert from 'node:assert/strict';
import {test} from 'node:test';
import {existsSync, statSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseCliArgs, helpText} from '../src/cli.js';
import {
  LAUNCHER_COLUMNS,
  LAUNCHER_NAME,
  LAUNCHER_ROWS,
  installLauncher,
  launcherPath,
  launcherSupported,
  removeLauncher,
} from '../src/launcher/macApp.js';
import {splashPlan, splashRows} from '../src/ui/components/Splash.js';

/**
 * Round twelve — the welcome screen and the Spotlight launcher.
 *
 * The welcome screen carries the VERONICA title above two cards — session
 * and commands — with a one-line hint underneath.
 * There is no picture of any kind. The Spotlight launcher tests stay the same.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('the welcome box holds the wordmark and the two cards', () => {
  const plan = splashPlan(120, 40);

  assert.equal(plan.bordered, true, 'the box keeps its border');
  assert.equal(plan.hero, 'wide', 'the wordmark is drawn on a wide terminal');
  assert.equal(plan.cards, 2, 'session + commands cards fit');
  assert.equal(plan.footer, true, 'the one-line hint is drawn');
  assert.equal(plan.rows, 40, 'the box fills the transcript band');
  assert.equal(plan.columns, 120);
  assert.equal(plan.heroRows + plan.cardRows + plan.footerRows + 2, 40, 'the rows add up');
});

test('the splash never draws more rows than it was given', () => {
  for (const width of [20, 40, 60, 80, 100, 120, 200]) {
    for (const height of [3, 5, 8, 12, 20, 32, 40]) {
      const rows = splashRows(width, height);
      assert.equal(rows, height, `${width}×${height} should fill its band`);
    }
  }
  // A band smaller than the border is still filled line for line.
  assert.equal(splashRows(10, 2), 2);
  assert.equal(splashRows(10, 1), 1);
});

test('a short terminal keeps the cards and shrinks the hero', () => {
  const tall = splashPlan(120, 40);
  const short = splashPlan(120, 12);
  assert.equal(tall.hero, 'wide', 'the tall terminal keeps the wide wordmark');
  assert.equal(tall.cards, 2, 'the tall terminal keeps session + commands cards');
  assert.equal(short.hero, 'plain', 'the big hero is the first thing to go');
  assert.equal(short.cards, 2, 'the cards survive a short terminal');
});

test('a medium terminal stacks the wordmark', () => {
  const plan = splashPlan(60, 40);
  assert.equal(plan.hero, 'stacked', 'the wordmark stacks when one line is too wide');
  assert.equal(plan.cards, 2, 'two cards fit');
});

test('the mascot artwork is gone', () => {
  assert.ok(!existsSync(path.join(repoRoot, 'src/ui/mascot.ts')), 'the grid module is deleted');
  assert.ok(
    !existsSync(path.join(repoRoot, 'src/ui/components/Mascot.tsx')),
    'the mascot component is deleted',
  );
  assert.ok(!existsSync(path.join(repoRoot, 'assets/veronica-mascot.png')), 'the picture is deleted');
  assert.ok(
    !existsSync(path.join(repoRoot, 'scripts/render-mascot.mjs')),
    'the renderer is deleted',
  );
});

test('nothing under assets/ is published to npm', async () => {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'));
  const files: string[] = manifest.files ?? [];
  assert.ok(!files.includes('assets'), 'the assets folder is not published');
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
    assert.equal(LAUNCHER_COLUMNS, 150, 'the launcher opens a wider window than the 120-column stock profile');
    assert.equal(LAUNCHER_ROWS, 40);
    assert.match(
      apple,
      /set number of columns of tabRef to 150/,
      'the launcher widens the Terminal tab so the prompt box gets more room',
    );
    assert.match(apple, /set number of rows of tabRef to 40/);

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
