/**
 * Command line entry point.
 *
 * Non-interactive subcommands (--version, --help, --check, --list-models,
 * --list-providers, --configure) use Ora for the loading animation. Everything
 * else starts the Ink terminal UI.
 *
 * React, Ink, Ora, the UI and the client are loaded where they are used and
 * nowhere else: the terminal framework is the single heaviest import in the
 * project, and "veronica --version" must not pay for a screen it never draws.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import type {Instance} from 'ink';
import type {LlmClient} from './llm/client.js';
import {
  API_STYLES,
  AUTH_STYLES,
  PROVIDER_DEFAULTS,
  PROVIDERS,
  configExists,
  configPath,
  describeConfig,
  isApiStyle,
  isAuthStyle,
  isProviderId,
  resolveConfig,
  saveStoredConfig,
  type ApiStyle,
  type AuthStyle,
  type ProviderId,
} from './config.js';
import {logger, setLogLevel} from './util/logger.js';
import {readVersion} from './version.js';

export {readVersion};

export interface CliOptions {
  version: boolean;
  help: boolean;
  check: boolean;
  configure: boolean;
  listModels: boolean;
  listProviders: boolean;
  installLauncher: boolean;
  removeLauncher: boolean;
  syncDocs: boolean;
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiStyle?: string;
  authStyle?: string;
  workspace?: string;
  allowHost: string[];
  save: boolean;
  verbose: boolean;
}

export function parseCliArgs(argv: string[]): CliOptions {
  const {values} = parseArgs({
    args: argv,
    options: {
      version: {type: 'boolean', short: 'v', default: false},
      help: {type: 'boolean', short: 'h', default: false},
      check: {type: 'boolean', default: false},
      configure: {type: 'boolean', default: false},
      'list-models': {type: 'boolean', default: false},
      'list-providers': {type: 'boolean', default: false},
      'install-launcher': {type: 'boolean', default: false},
      'remove-launcher': {type: 'boolean', default: false},
      'sync-docs': {type: 'boolean', default: false},
      provider: {type: 'string'},
      'base-url': {type: 'string'},
      model: {type: 'string'},
      'api-style': {type: 'string'},
      'auth-style': {type: 'string'},
      workspace: {type: 'string'},
      'allow-host': {type: 'string', multiple: true, default: []},
      save: {type: 'boolean', default: false},
      verbose: {type: 'boolean', default: false},
    },
    allowPositionals: false,
  });

  return {
    version: Boolean(values.version),
    help: Boolean(values.help),
    check: Boolean(values.check),
    configure: Boolean(values.configure),
    listModels: Boolean(values['list-models']),
    listProviders: Boolean(values['list-providers']),
    installLauncher: Boolean(values['install-launcher']),
    removeLauncher: Boolean(values['remove-launcher']),
    syncDocs: Boolean(values['sync-docs']),
    provider: typeof values.provider === 'string' ? values.provider : undefined,
    baseUrl: typeof values['base-url'] === 'string' ? values['base-url'] : undefined,
    model: typeof values.model === 'string' ? values.model : undefined,
    apiStyle: typeof values['api-style'] === 'string' ? values['api-style'] : undefined,
    authStyle: typeof values['auth-style'] === 'string' ? values['auth-style'] : undefined,
    workspace: typeof values.workspace === 'string' ? values.workspace : undefined,
    allowHost: (values['allow-host'] as string[] | undefined) ?? [],
    save: Boolean(values.save),
    verbose: Boolean(values.verbose),
  };
}

export function helpText(): string {
  return `Veronica Code — terminal AI coding agent
  Planner → Coder → Reviewer → Executor, with a human approval gate.

Usage
  veronica [options]                 start the terminal UI
  veronica --configure               save the settings and exit (no UI)
  veronica --list-models             list the models the provider offers
  veronica --list-providers          show every supported provider preset
  veronica --check                   verify the configuration and the connection
  veronica --sync-docs               update the README from the code (run in the repo)
  veronica --sync-docs --check       only report whether the README is up to date
  veronica --install-launcher        add "Veronica Code" to Spotlight (macOS)

Options
  -v, --version                 print the version
  -h, --help                    print this help
      --install-launcher        write the macOS launcher into ~/Applications
      --remove-launcher         remove that launcher again
      --provider <id>            provider preset (see --list-providers) or "custom"
      --base-url <url>           provider endpoint (OpenAI-compatible APIs included)
      --model <id>              model to use
      --api-style <style>       wire format: openai | anthropic | gemini
      --auth-style <style>      credential: bearer | x-api-key | api-key | query
      --workspace <dir>          directory the agents may touch (default: current)
      --allow-host <host>       acknowledge a host for credential delivery (repeatable)
      --save                    persist the values above to the local config
      --list-models             fetch and print the model catalogue
      --list-providers          print the provider catalogue
      --check                   validate configuration and connectivity
      --verbose                 write a debug log to the local config directory

Slash commands inside the UI
  /help  /skills  /status  /doctor  /context  /history  /clear  /quit
  /api [provider|url]  /key  /setup  /providers  /provider <id|url>  /models  /use <n|id>  /model <id>
  /endpoint  /save  /allowhost <host>  /workspace [path]
  /skill new <name>  /skill install <path|url>  /skill list  /skill remove <name>
  /web <idea>  /site <idea>  /app <idea>  /uiux <focus>  /integrate <api>  /fix <bug>  /init
  /docs  /languages  /lang <id|auto>  /translate-readme [language]
  /files  /read <path>  /diff  /git <args>  /run  /stop  /run <command>  /test
  /plan <task>  /ask <question>  /review  /explain <path>
  /mcp [list | add <name> <command> [args…] | remove <name> | tools <name>]

Keys
  ↑↓ scroll the conversation when the prompt is empty · the mouse wheel scrolls too
  pageup/pagedown scroll · enter sends · shift+tab switches the mode
  ctrl+p opens the command palette · ctrl+g focuses the sidebar · ctrl+c cancels the run

Configuration
  ${configPath()}
  The API key is stored locally with owner-only permissions (0600) and is never
  printed. Environment variables VERONICA_API_KEY, VERONICA_PROVIDER,
  VERONICA_BASE_URL, VERONICA_MODEL, VERONICA_API_STYLE, VERONICA_AUTH_STYLE
  and VERONICA_ALLOW_HOST override the file.
`;
}

function resolveOverrides(options: CliOptions) {
  const provider = options.provider?.trim().toLowerCase();
  if (provider && !isProviderId(provider)) {
    throw new Error(`Unknown provider "${provider}". Run --list-providers to see the supported presets.`);
  }
  const apiStyle = options.apiStyle?.trim().toLowerCase();
  if (apiStyle && !isApiStyle(apiStyle)) {
    throw new Error(`Unknown API style "${apiStyle}". Supported: ${API_STYLES.join(', ')}.`);
  }
  const authStyle = options.authStyle?.trim().toLowerCase();
  if (authStyle && !isAuthStyle(authStyle)) {
    throw new Error(`Unknown auth style "${authStyle}". Supported: ${AUTH_STYLES.join(', ')}.`);
  }
  return {
    ...(provider ? {provider: provider as ProviderId} : {}),
    ...(options.baseUrl ? {baseUrl: options.baseUrl} : {}),
    ...(options.model ? {model: options.model} : {}),
    ...(apiStyle ? {apiStyle: apiStyle as ApiStyle} : {}),
    ...(authStyle ? {authStyle: authStyle as AuthStyle} : {}),
    ...(options.allowHost.length > 0 ? {allowedHosts: options.allowHost} : {}),
  };
}

async function clientFor(config: ReturnType<typeof resolveConfig>): Promise<LlmClient> {
  const {LlmClient} = await import('./llm/client.js');
  return new LlmClient({
    providerId: config.provider,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    style: config.apiStyle,
    auth: config.authStyle,
    allowedHosts: config.allowedHosts,
  });
}

function runListProviders(): number {
  const groups: Array<[string, ProviderId[]]> = [
    ['Hosted', PROVIDERS.filter((id) => PROVIDER_DEFAULTS[id].group === 'hosted')],
    ['Local', PROVIDERS.filter((id) => PROVIDER_DEFAULTS[id].group === 'local')],
    ['Custom', PROVIDERS.filter((id) => PROVIDER_DEFAULTS[id].group === 'custom')],
  ];
  for (const [title, ids] of groups) {
    console.log(`\n${title}`);
    for (const id of ids) {
      const preset = PROVIDER_DEFAULTS[id];
      console.log(`  ${id.padEnd(12)} ${preset.label.padEnd(26)} ${preset.baseUrl || '(your endpoint)'}`);
      console.log(`  ${''.padEnd(12)} ${preset.hint}`);
    }
  }
  console.log('\nUse --provider <id> or --base-url <url> for any other endpoint.');
  return 0;
}

async function runCheck(options: CliOptions): Promise<number> {
  const config = resolveConfig({workspace: options.workspace ?? process.cwd(), overrides: resolveOverrides(options)});
  console.log('Veronica Code configuration');
  console.log('----------------------------');
  for (const line of describeConfig(config)) console.log(line);
  console.log(`config file: ${configExists() ? configPath() : '(not created yet)'}`);
  console.log(`host allow-list: ${config.allowedHosts.length > 0 ? config.allowedHosts.join(', ') : '(built-in providers only)'}`);

  if (!config.apiKey) {
    console.log('\nNo API key is configured. Start the UI to run the setup wizard.');
    return 1;
  }
  if (!config.baseUrl) {
    console.log('\nNo base URL is configured. Use --base-url or /provider custom <url>.');
    return 1;
  }

  const {default: ora} = await import('ora');
  const spinner = ora({text: 'Contacting the provider…', stream: process.stdout}).start();
  try {
    const client = await clientFor(config);
    try {
      const models = await client.listModels();
      spinner.succeed(`Connection OK — ${models.length} model(s) available`);
      for (const model of models.slice(0, 10)) {
        console.log(`  ${model.id}${model.contextLength ? `  (${model.contextLength} ctx)` : ''}`);
      }
      if (models.length > 10) console.log(`  … and ${models.length - 10} more`);
      return 0;
    } catch (error) {
      // A provider without a catalogue is still usable, so fall back to a real
      // completion instead of failing the check.
      const code = (error as {code?: string}).code;
      if (code !== 'no-catalogue') throw error;
      spinner.info('No model catalogue on this endpoint — testing a real completion instead');
      const reply = await client.chat(
        [
          {role: 'system', content: 'Reply with a single word.'},
          {role: 'user', content: 'ping'},
        ],
        {maxTokens: 16},
      );
      spinner.succeed(`Connection OK — the model answered: ${reply.trim().slice(0, 80)}`);
      console.log(`  model: ${config.model}`);
      console.log('  Set the model id with --model or /model <id>.');
      return 0;
    }
  } catch (error) {
    spinner.fail(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runListModels(options: CliOptions): Promise<number> {
  const config = resolveConfig({workspace: options.workspace ?? process.cwd(), overrides: resolveOverrides(options)});
  if (!config.apiKey && config.provider !== 'ollama' && config.provider !== 'lmstudio') {
    console.error('No API key is configured. Set VERONICA_API_KEY or run the setup wizard.');
    return 1;
  }
  const {default: ora} = await import('ora');
  const spinner = ora({text: 'Fetching the model list…', stream: process.stdout}).start();
  try {
    const models = await (await clientFor(config)).listModels();
    if (models.length === 0) {
      spinner.warn('The provider returned an empty model list.');
      return 0;
    }
    spinner.succeed(`${models.length} model(s) available from ${config.baseUrl}`);
    for (const model of models) {
      console.log(`  ${model.id}${model.contextLength ? `  (${model.contextLength} ctx)` : ''}`);
    }
    return 0;
  } catch (error) {
    const code = (error as {code?: string}).code;
    if (code === 'no-catalogue') {
      spinner.warn('This endpoint does not publish a model catalogue.');
      console.log('  Set the model id directly: veronica --model <id>');
      return 0;
    }
    spinner.fail(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function runConfigure(options: CliOptions): number {
  const config = resolveConfig({workspace: options.workspace ?? process.cwd(), overrides: resolveOverrides(options)});
  if (!config.apiKey) {
    console.error('No API key is configured. Set VERONICA_API_KEY or run the setup wizard.');
    return 1;
  }
  if (!config.baseUrl) {
    console.error('No base URL is configured. Use --base-url or --provider <id>.');
    return 1;
  }
  try {
    saveStoredConfig({
      provider: config.provider,
      baseUrl: config.baseUrl,
      model: config.model,
      apiKey: config.apiKey,
      apiStyle: config.apiStyle,
      authStyle: config.authStyle,
      ...(config.allowedHosts.length > 0 ? {allowedHosts: config.allowedHosts} : {}),
    });
    console.log(`Settings saved to ${configPath()}`);
    console.log(`Provider: ${config.provider} · model: ${config.model || '(not set)'}`);
    console.log('Run "veronica" to start the terminal UI.');
    return 0;
  } catch (error) {
    console.error(`Could not save the settings: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function runInteractive(options: CliOptions): Promise<number> {
  const workspace = path.resolve(options.workspace ?? process.cwd());
  if (!fs.existsSync(workspace)) {
    console.error(`The workspace directory does not exist: ${workspace}`);
    return 1;
  }
  // Ink needs raw mode for the interactive UI. Without a terminal (a pipe, a
  // CI job, some IDE run configurations) the honest answer is a readable
  // message, not "Raw mode is not supported" from deep inside Ink.
  if (!process.stdin.isTTY) {
    console.error(
      [
        'Veronica Code needs an interactive terminal (stdin is not a TTY).',
        '',
        'Start it from Terminal.app, iTerm2, Windows Terminal or a real shell tab.',
        'For scripts and CI use the non-interactive commands instead:',
        '  veronica --check          verify the configuration and the connection',
        '  veronica --list-models    print the model catalogue',
        '  veronica --configure      save the settings and exit',
      ].join('\n'),
    );
    return 1;
  }
  const config = resolveConfig({workspace, overrides: resolveOverrides(options)});

  if (options.save) {
    try {
      saveStoredConfig({
        provider: config.provider,
        baseUrl: config.baseUrl,
        model: config.model,
        ...(config.apiKey ? {apiKey: config.apiKey} : {}),
        ...(config.allowedHosts.length > 0 ? {allowedHosts: config.allowedHosts} : {}),
      });
      console.log(`Settings saved to ${configPath()}`);
    } catch (error) {
      console.error(`Could not save the settings: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }

  let instance: Instance | null = null;
  // React, Ink and the UI are imported here and nowhere else. Everything above
  // this line printed and exited without them.
  const [{default: React}, {render}, {App}] = await Promise.all([
    import('react'),
    import('ink'),
    import('./ui/App.js'),
  ]);
  const app = React.createElement(App, {
    config,
    workspace,
    onExit: () => {
      instance?.unmount();
    },
  });
  instance = render(app, {exitOnCtrlC: false});
  await instance.waitUntilExit();
  return 0;
}

/**
 * Write the macOS launcher, so "veronica" finds the app in Spotlight.
 *
 * The bundle only points at this installation — no credential ever goes into
 * it. On a system without Spotlight the command says so and changes nothing.
 */
async function runInstallLauncher(): Promise<number> {
  const {installLauncher, launcherSupported} = await import('./launcher/macApp.js');
  if (!launcherSupported()) {
    console.log('The Spotlight launcher is a macOS application bundle — this system does not use Spotlight.');
    console.log('Start the terminal UI with "veronica" instead.');
    return 0;
  }
  try {
    const result = installLauncher({version: readVersion()});
    console.log(`${result.replaced ? 'Launcher updated' : 'Launcher installed'}: ${result.path}`);
    console.log('Search "veronica" in Spotlight and press enter — Terminal opens with the welcome screen.');
    console.log('Remove it again with: veronica --remove-launcher');
    return 0;
  } catch (error) {
    console.error(`Could not write the launcher: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

/**
 * Update the README of the repository this command is run in.
 *
 * The install commands and the slash-command list are generated from the code,
 * so adding a command and running this once is all it takes to keep the docs
 * honest. Nothing outside the marked blocks is touched.
 */
async function runSyncDocs(options: CliOptions): Promise<number> {
  const {syncWorkspaceDocs, docsVersion} = await import('./docs/syncDocs.js');
  const root = process.cwd();
  const check = options.check;
  const report = syncWorkspaceDocs(root, {check});
  for (const line of report.lines) console.log(line);
  if (report.ok) {
    console.log(`Docs are in step with the code (veronica-code ${docsVersion()}).`);
    return 0;
  }
  if (check) {
    console.error('The README is out of date. Run "veronica --sync-docs" (without --check) to update it.');
  } else {
    console.error('The README was updated, but a translation still misses a command — add it there by hand.');
  }
  return 1;
}

/** Take the macOS launcher away again. */
async function runRemoveLauncher(): Promise<number> {
  const {launcherPath, launcherSupported, removeLauncher} = await import('./launcher/macApp.js');
  if (!launcherSupported()) {
    console.log('There is no Spotlight launcher on this system.');
    return 0;
  }
  try {
    const removed = removeLauncher();
    console.log(removed ? `Launcher removed: ${launcherPath()}` : 'There was no launcher to remove.');
    return 0;
  } catch (error) {
    console.error(`Could not remove the launcher: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

export async function runCli(argv: string[]): Promise<number> {
  const options = parseCliArgs(argv);
  if (options.verbose) setLogLevel('debug');
  logger.debug('veronica-code started', {argv, version: readVersion(), platform: `${process.platform}/${process.arch}`});

  try {
    if (options.version) {
      console.log(`veronica-code ${readVersion()} (node ${process.version}, ${process.platform}/${process.arch})`);
      return 0;
    }
    if (options.help) {
      console.log(helpText());
      return 0;
    }
    if (options.listProviders) return runListProviders();
    if (options.syncDocs) return await runSyncDocs(options);
    if (options.installLauncher) return await runInstallLauncher();
    if (options.removeLauncher) return await runRemoveLauncher();
    if (options.check) return await runCheck(options);
    if (options.listModels) return await runListModels(options);
    if (options.configure) return runConfigure(options);
    return await runInteractive(options);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

export const cliInfo = {
  name: 'veronica-code',
  version: readVersion(),
  platform: `${os.platform()} ${os.arch()}`,
};
