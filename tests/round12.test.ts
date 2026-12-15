import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync, statSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseCliArgs, helpText} from '../src/cli.js';
import {
  LAUNCHER_NAME,
  installLauncher,
  launcherPath,
  launcherSupported,
  removeLauncher,
} from '../src/launcher/macApp.js';
import {MASCOT_HEIGHT, MASCOT_ROWS, MASCOT_WIDTH} from '../src/ui/mascot.js';
import {splashPlan, splashRows} from '../src/ui/components/Splash.js';

/**
 * Round twelve — the welcome screen and the Spotlight launcher.
 *
 * The user asked for three things:
 * - a box in the style of the other coding CLIs, with the mascot at its side,
 *   the slash mark in the middle, the big VERONICA CODE wordmark below it and
 *   the small facts — the API, the model and the mode — inside the box;
 * - "veronica" has to be findable in Spotlight, and the splash has to come up
 *   when it is launched;
 * - the assistant has to ask inside the dashboard before it starts a build.
 *
 * The third one is proved by the pseudo-terminal regression; these tests lock
 * the first two down.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('the welcome box holds the mascot, the slash, the wordmark and the facts', () => {
  const plan = splashPlan(120, 40);

  assert.equal(plan.art, 'wide', 'the big wordmark is drawn on a wide terminal');
  assert.equal(plan.mascot, true, 'the mascot stands at the side of the box');
  assert.equal(plan.slash, true, 'the slash mark is drawn');
  assert.equal(plan.info, true, 'the facts are drawn inside the box');
  assert.equal(plan.credit, true, 'the credit is drawn inside the box');
  assert.equal(plan.rows, plan.contentRows + 2, 'the border takes two rows');
  assert.ok(plan.contentRows >= MASCOT_HEIGHT, 'the mascot fits in the box');
});

test('the splash never draws more rows than it was given', () => {
  for (const width of [20, 40, 60, 80, 100, 120, 200]) {
    for (const height of [3, 5, 8, 12, 20, 32, 40]) {
      const rows = splashRows(width, height);
      assert.ok(rows <= height, `${width}×${height} asked for ${rows} rows`);
      if (height > 2) {
        assert.ok(rows > 0, `${width}×${height} drew nothing at all`);
      }
    }
  }
});

test('a short terminal gives up the mascot before the wordmark', () => {
  // The mascot is the tallest part of the box, so it goes first.
  const tall = splashPlan(120, 40);
  const short = splashPlan(120, 12);
  assert.equal(tall.mascot, true);
  assert.equal(short.mascot, false, 'the mascot does not fit into twelve rows');
  assert.equal(short.art, 'wide', 'the wordmark stays');
  assert.equal(short.slash, true, 'the slash stays');
});

test('a narrow terminal stacks the wordmark and keeps the mascot', () => {
  const plan = splashPlan(80, 40);
  assert.equal(plan.art, 'stacked', 'the wordmark is stacked when it does not fit');
  assert.equal(plan.mascot, true, 'the mascot is still there');
});

test('the mascot is a grid of half blocks with real colours', () => {
  assert.equal(MASCOT_ROWS.length, MASCOT_HEIGHT);
  for (const row of MASCOT_ROWS) {
    assert.equal(row.length, MASCOT_WIDTH);
    for (const cell of row) {
      assert.ok(['▀', '▄', ' '].includes(cell.char), `unexpected block ${cell.char}`);
      for (const colour of [cell.fg, cell.bg]) {
        if (colour === undefined) continue;
        assert.match(colour, /^#[0-9A-F]{6}$/, `the colour ${colour} is not a colour`);
      }
    }
  }
});

test('the committed mascot is exactly what the renderer produces', async () => {
  const renderer = await import(
    pathToFileURL(path.join(repoRoot, 'scripts', 'render-mascot.mjs')).href
  );
  const image = renderer.decodePng(readFileSync(path.join(repoRoot, 'assets', 'veronica-mascot.png')));
  const mascot = renderer.renderMascot(image, MASCOT_WIDTH);
  const committed = await readFile(path.join(repoRoot, 'src', 'ui', 'mascot.ts'), 'utf8');

  // The line endings are normalised first: a checkout on Windows may carry
  // CRLF, and the drawing itself is what has to match.
  const normalise = (value: string): string => value.replace(/\r\n/g, '\n');

  assert.equal(
    normalise(renderer.moduleSource(mascot)),
    normalise(committed),
    'run "node scripts/render-mascot.mjs assets/veronica-mascot.png 10" to bring the drawing back in line',
  );
});

test('the artwork stays out of the npm package', async () => {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'));
  const files: string[] = manifest.files ?? [];
  assert.ok(!files.includes('assets'), 'the PNG is not published');
  assert.ok(!files.includes('assets/veronica-mascot.png'));
  // The drawing itself is published — it is part of the program.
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
