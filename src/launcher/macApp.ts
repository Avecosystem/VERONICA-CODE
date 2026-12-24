/**
 * The macOS launcher.
 *
 * The user asked for one thing above all: typing "veronica" into Spotlight and
 * pressing enter has to bring up the big VERONICA CODE welcome screen. A
 * terminal program cannot be found by Spotlight on its own, so this module
 * writes a small macOS application bundle into the user's own `Applications`
 * folder. Launching it opens Terminal.app with the terminal UI — the same
 * welcome screen, the same pipeline, the same approval gate.
 *
 * The bundle never contains a credential: it only points at the Node binary and
 * at the entry script of the installation it was created from. Nothing is
 * installed silently — the user has to run `veronica --install-launcher`, and
 * `veronica --remove-launcher` takes it away again.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The name of the application bundle. */
export const LAUNCHER_NAME = 'Veronica Code';

/** The bundle identifier of the launcher. */
export const LAUNCHER_IDENTIFIER = 'com.avecosystem.veronica-code';

/**
 * The size of the Terminal window the launcher opens.
 *
 * Terminal.app's stock profile is 120 columns wide. At that width the prompt
 * box fills the window and still feels tight, so the launcher opens a wider
 * window (and a few more rows) for the terminal UI. The app follows the window
 * live through SIGWINCH, so the prompt card grows with it.
 */
export const LAUNCHER_COLUMNS = 150;
export const LAUNCHER_ROWS = 40;

/** Where the launcher is written. */
export function launcherPath(home: string = os.homedir()): string {
  return path.join(home, 'Applications', `${LAUNCHER_NAME}.app`);
}

/** Whether this system can show a Spotlight launcher. */
export function launcherSupported(platform: string = process.platform): boolean {
  return platform === 'darwin';
}

/** The AppleScript that opens Terminal.app with the command. */
function appleScript(): string {
  return `on run argv
	set homePath to item 1 of argv
	set nodePath to item 2 of argv
	set entryPath to item 3 of argv
	tell application "Terminal"
		activate
		set tabRef to do script "cd " & quoted form of homePath & " && " & quoted form of nodePath & " " & quoted form of entryPath
		set number of columns of tabRef to ${LAUNCHER_COLUMNS}
		set number of rows of tabRef to ${LAUNCHER_ROWS}
	end tell
end run
`;
}

/** The Info.plist of the bundle. */
function infoPlist(version: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key>
	<string>${LAUNCHER_NAME}</string>
	<key>CFBundleDisplayName</key>
	<string>${LAUNCHER_NAME}</string>
	<key>CFBundleExecutable</key>
	<string>${LAUNCHER_NAME}</string>
	<key>CFBundleIdentifier</key>
	<string>${LAUNCHER_IDENTIFIER}</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>${version}</string>
	<key>CFBundleVersion</key>
	<string>${version}</string>
	<key>LSUIElement</key>
	<true/>
	<key>NSHighResolutionCapable</key>
	<true/>
</dict>
</plist>
`;
}

/** Put a value in single quotes for the shell. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/** The shell script inside the bundle — it starts the terminal UI. */
function executable(nodePath: string, entryPath: string): string {
  return `#!/bin/sh
# Veronica Code — opens the terminal UI in Terminal.app.
# Written by "veronica --install-launcher"; remove it with
# "veronica --remove-launcher".
DIR="$(cd "$(dirname "$0")" && pwd)"
exec osascript "$DIR/../Resources/launch.applescript" "$HOME" ${shellQuote(nodePath)} ${shellQuote(entryPath)}
`;
}

export interface LauncherOptions {
  /** The version of the installation. */
  version: string;
  /** The Node binary that runs the app. */
  nodePath?: string;
  /** The entry script of the app. */
  entryPath?: string;
  /** The home folder the launcher lives in. */
  home?: string;
}

export interface LauncherResult {
  /** Where the bundle was written. */
  path: string;
  /** The command the bundle runs. */
  command: string;
  /** True when a bundle was already there and has been replaced. */
  replaced: boolean;
}

/**
 * The entry script of this installation.
 *
 * The path of the running script is used, so the launcher always starts the
 * very build the user installed — not a copy of it.
 */
export function entryScriptPath(argv: string[] = process.argv): string {
  const candidate = argv[1];
  if (!candidate) return path.join(process.cwd(), 'dist', 'src', 'index.js');
  return path.resolve(candidate);
}

/**
 * Write the launcher.
 *
 * The bundle is written into the user's own `Applications` folder — the place
 * macOS indexes for Spotlight. The write is explicit: the user ran the command.
 */
export function installLauncher(options: LauncherOptions): LauncherResult {
  const home = options.home ?? os.homedir();
  const nodePath = options.nodePath ?? process.execPath;
  const entryPath = options.entryPath ?? entryScriptPath();
  const root = launcherPath(home);
  const contents = path.join(root, 'Contents');
  const macOs = path.join(contents, 'MacOS');
  const resources = path.join(contents, 'Resources');

  const existed = fs.existsSync(root);
  fs.mkdirSync(macOs, {recursive: true});
  fs.mkdirSync(resources, {recursive: true});

  fs.writeFileSync(path.join(contents, 'Info.plist'), infoPlist(options.version), 'utf8');
  fs.writeFileSync(path.join(resources, 'launch.applescript'), appleScript(), 'utf8');
  const script = path.join(macOs, LAUNCHER_NAME);
  fs.writeFileSync(script, executable(nodePath, entryPath), {encoding: 'utf8', mode: 0o755});
  // The mode is set again, because an existing file keeps its old one.
  fs.chmodSync(script, 0o755);

  return {
    path: root,
    command: `${nodePath} ${entryPath}`,
    replaced: existed,
  };
}

/**
 * Remove the launcher.
 *
 * Returns true when there was a bundle to remove.
 */
export function removeLauncher(home: string = os.homedir()): boolean {
  const root = launcherPath(home);
  if (!fs.existsSync(root)) return false;
  fs.rmSync(root, {recursive: true, force: true});
  return true;
}
