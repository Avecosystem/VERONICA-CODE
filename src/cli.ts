/**
 * Command line entry point.
 *
 * Non-interactive subcommands (--version, --help, --check, --list-models) use
 * Ora for the loading animation. Everything else starts the Ink terminal UI.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import React from 'react';
import {render, type Instance} from 'ink';
import ora from 'ora';
import {App} from './ui/App.js';
import {
  configExists,
  configPath,
  describeConfig,
  isProviderId,
  resolveConfig,
  saveStoredConfig,
  type ProviderId,
} from './config.js';
import {LlmClient} from './llm/client.js';
import {logger, setLogLevel} from './util/logger.js';

export interface CliOptions {
  version: boolean;
  help: boolean;
  check: boolean;
  listModels: boolean;
  provider?: string;
  baseUrl?: string;
  model?: string;
  workspace?: string;
  allowHost: string[];
  save: boolean;
  verbose: boolean;
}

export function readVersion(): string {
  // The compiled entry point lives in dist/src, and npm installs the package
  // with the same layout, so the manifest is found by walking up until a
  // package.json for this package shows up.
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, 'package.json');
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {name?: string; version?: string};
        if (parsed.name === 'veronica-code' && parsed.version) return parsed.version;
      }
    } catch {
      // Keep walking; a broken manifest must not crash the CLI.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '0.0.0';
}

export function parseCliArgs(argv: string[]): CliOptions {
  const {values} = parseArgs({
    args: argv,
    options: {
      version: {type: 'boolean', short: 'v', default: false},
      help: {type: 'boolean', short: 'h', default: false},
      check: {type: 'boolean', default: false},
      'list-models': {type: 'boolean', default: false},
      provider: {type: 'string'},
      'base-url': {type: 'string'},
      model: {type: 'string'},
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
    listModels: Boolean(values['list-models']),
    provider: typeof values.provider === 'string' ? values.provider : undefined,
    baseUrl: typeof values['base-url'] === 'string' ? values['base-url'] : undefined,
    model: typeof values.model === 'string' ? values.model : undefined,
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
  vero [options]                 start the terminal UI
  vero --list-models             list the models the provider offers
  vero --check                   verify the configuration and the connection

Options
  -v, --version                 print the version
  -h, --help                    print this help
      --provider <id>            openrouter | openai | anthropic | gemini | custom
      --base-url <url>           provider endpoint (OpenAI-compatible APIs included)
      --model <id>              model to use
      --workspace <dir>          directory the agents may touch (default: current)
      --allow-host <host>       acknowledge a host for credential delivery (repeatable)
      --save                    persist the values above to the local config
      --list-models             fetch and print the model catalogue
      --check                   validate configuration and connectivity
      --verbose                 write a debug log to the local config directory

Slash commands inside the UI
  /help  /status  /models  /use <n|id>  /model <id>  /provider <id> [url]
  /save  /clear  /quit

Configuration
  ${configPath()}
  The API key is stored locally with owner-only permissions (0600) and is never
  printed. Environment variables VERONICA_API_KEY, VERONICA_PROVIDER,
  VERONICA_BASE_URL, VERONICA_MODEL and VERONICA_ALLOW_HOST override the file.
`;
}

function resolveOverrides(options: CliOptions) {
  const provider = options.provider?.trim().toLowerCase();
  if (provider && !isProviderId(provider)) {
    throw new Error(`Unknown provider "${provider}". Known providers: openrouter, openai, anthropic, gemini, custom.`);
  }
  return {
    ...(provider ? {provider: provider as ProviderId} : {}),
    ...(options.baseUrl ? {baseUrl: options.baseUrl} : {}),
    ...(options.model ? {model: options.model} : {}),
    ...(options.allowHost.length > 0 ? {allowedHosts: options.allowHost} : {}),
  };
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

  const spinner = ora({text: 'Contacting the provider…', stream: process.stdout}).start();
  try {
    const client = new LlmClient({
      providerId: config.provider,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      allowedHosts: config.allowedHosts,
    });
    const models = await client.listModels();
    spinner.succeed(`Connection OK — ${models.length} model(s) available`);
    for (const model of models.slice(0, 10)) {
      console.log(`  ${model.id}${model.contextLength ? `  (${model.contextLength} ctx)` : ''}`);
    }
    if (models.length > 10) console.log(`  … and ${models.length - 10} more`);
    return 0;
  } catch (error) {
    spinner.fail(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runListModels(options: CliOptions): Promise<number> {
  const config = resolveConfig({workspace: options.workspace ?? process.cwd(), overrides: resolveOverrides(options)});
  if (!config.apiKey) {
    console.error('No API key is configured. Set VERONICA_API_KEY or run the setup wizard.');
    return 1;
  }
  const spinner = ora({text: 'Fetching the model list…', stream: process.stdout}).start();
  try {
    const client = new LlmClient({
      providerId: config.provider,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      allowedHosts: config.allowedHosts,
    });
    const models = await client.listModels();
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
    spinner.fail(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runInteractive(options: CliOptions): Promise<number> {
  const workspace = path.resolve(options.workspace ?? process.cwd());
  if (!fs.existsSync(workspace)) {
    console.error(`The workspace directory does not exist: ${workspace}`);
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

  const needsSetup = !config.apiKey || !config.baseUrl;
  let instance: Instance | null = null;
  const app = React.createElement(App, {
    config,
    workspace,
    needsSetup,
    onExit: () => {
      instance?.unmount();
    },
  });
  instance = render(app, {exitOnCtrlC: false});
  await instance.waitUntilExit();
  return 0;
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
    if (options.check) return await runCheck(options);
    if (options.listModels) return await runListModels(options);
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
