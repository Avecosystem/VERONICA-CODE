/**
 * Environment hygiene for child processes.
 *
 * Only a small allow-list of variables is forwarded to commands that the agent
 * runs. This keeps API keys, tokens and other secrets in the parent process
 * and out of the environment of every test/build command.
 */
import os from 'node:os';

/**
 * The variables a child process may see.
 *
 * The names are compared without case, because Windows spells them
 * differently: the path is `Path` there and `PATH` everywhere else. The
 * original spelling is kept when the environment is handed to the child, so
 * Windows finds the same variable it would find in any other process.
 */
const ALLOWED_VARIABLES = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'USERNAME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'NODE_ENV',
  'NODE_OPTIONS',
  'CI',
  'TERM',
  'COLORTERM',
  'NO_COLOR',
  'FORCE_COLOR',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'HOMEDRIVE',
  'HOMEPATH',
].map((name) => name.toLowerCase()));

const SECRET_NAME = /(key|token|secret|password|passwd|credential|authorization|auth|session|cookie)/i;

/** The value of the path variable, whatever it is called. */
function pathOf(env: NodeJS.ProcessEnv): string | undefined {
  for (const [name, value] of Object.entries(env)) {
    if (name.toLowerCase() === 'path') return value;
  }
  return undefined;
}

/** Build a minimal environment for a child process. */
export function buildChildEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (SECRET_NAME.test(name)) continue;
    if (!ALLOWED_VARIABLES.has(name.toLowerCase())) continue;
    // The original name is kept: Windows needs "Path", the rest "PATH".
    env[name] = value;
  }
  if (!pathOf(env)) {
    env.PATH = process.platform === 'win32' ? 'C:\\Windows\\System32;C:\\Windows' : '/usr/local/bin:/usr/bin:/bin';
  }
  if (!env.HOME) env.HOME = os.homedir();
  if (!env.TMPDIR && process.platform !== 'win32') env.TMPDIR = os.tmpdir();
  for (const [name, value] of Object.entries(extra)) {
    if (value === undefined) continue;
    env[name] = value;
  }
  return env;
}
