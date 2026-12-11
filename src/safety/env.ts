/**
 * Environment hygiene for child processes.
 *
 * Only a small allow-list of variables is forwarded to commands that the agent
 * runs. This keeps API keys, tokens and other secrets in the parent process
 * and out of the environment of every test/build command.
 */
import os from 'node:os';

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
  'SystemRoot',
  'SYSTEMROOT',
  'SystemDrive',
  'SYSTEMDRIVE',
  'ComSpec',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'HOMEDRIVE',
  'HOMEPATH',
]);

const SECRET_NAME = /(key|token|secret|password|passwd|credential|authorization|auth|session|cookie)/i;

/** Build a minimal environment for a child process. */
export function buildChildEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (SECRET_NAME.test(name)) continue;
    if (!ALLOWED_VARIABLES.has(name)) continue;
    env[name] = value;
  }
  if (!env.PATH && !env.Path) {
    env.PATH = '/usr/local/bin:/usr/bin:/bin';
  }
  if (!env.HOME) env.HOME = os.homedir();
  if (!env.TMPDIR && process.platform !== 'win32') env.TMPDIR = os.tmpdir();
  for (const [name, value] of Object.entries(extra)) {
    if (value === undefined) continue;
    env[name] = value;
  }
  return env;
}
