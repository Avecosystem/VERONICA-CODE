/**
 * Skills — the slash commands of the terminal UI.
 *
 * Every skill is a small, self-contained action with a name, a one-line
 * description and a handler. The registry drives three things at once:
 * - the `/` command palette (names + descriptions),
 * - the `/help` output,
 * - the dispatcher in the application shell.
 *
 * A skill never touches the filesystem or runs a command without going through
 * the same safety layer the agents use.
 */
import path from 'node:path';
import {
  API_STYLES,
  AUTH_STYLES,
  PROVIDER_DEFAULTS,
  PROVIDERS,
  configPath,
  detectApiStyle,
  isApiStyle,
  isAuthStyle,
  isProviderId,
  type ApiStyle,
  type AuthStyle,
  type ProviderId,
} from '../config.js';
import type {ApprovalGate, ApprovalRequest, AgentName} from '../agents/types.js';
import type {LlmClient} from '../llm/client.js';
import type {ModelEntry} from '../llm/types.js';
import {checkCommand} from '../safety/commands.js';
import {validateEndpoint} from '../safety/endpoint.js';
import {loadMcpServers, mcpConfigPath, removeMcpServer, upsertMcpServer} from '../mcp/config.js';
import {ensureMcpServer, mcpStatus, stopMcpServer} from '../mcp/registry.js';
import {listWorkspace, resolveWorkspacePath} from '../safety/paths.js';
import {runCommand} from '../tools/exec.js';
import {readTextFile} from '../tools/fsTools.js';
import {detectRunTarget, previewState, startPreview, stopPreview} from '../tools/preview.js';
import {
  createUserSkill,
  installUserSkill,
  loadUserSkills,
  removeUserSkill,
} from './userSkills.js';
import {providerDisplayName, hostOf, apiIsConfigured} from './providerName.js';
import {PRESET_SKILLS} from './skillPacks.js';
import {syncWorkspaceDocs, docsVersion} from '../docs/syncDocs.js';
import {checkForUpdate} from '../update.js';
import {inspectWorkspace} from './workspacePath.js';
import {LANGUAGES, languageById, languageTable} from '../languages/registry.js';
import {README_LANGUAGES, readmeLanguage, translateDocument} from './readmeTranslator.js';
import type {EntryKind} from './types.js';
import type {UiMode} from './theme.js';

export interface SkillSettings {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  apiStyle: ApiStyle;
  authStyle: AuthStyle;
  allowedHosts: string[];
}

export interface SkillFileEntry {
  name: string;
  type: 'file' | 'directory';
  size?: number;
}

export interface SkillContext {
  workspace: string;
  settings: SkillSettings;
  models: ModelEntry[];
  history: string[];
  mode: UiMode;
  client: LlmClient;
  gate: ApprovalGate;
  version: string;
  transcriptChars(): number;
  emit(kind: EntryKind, text: string, label?: string): void;
  setSettings(patch: Partial<SkillSettings>): void;
  setMode(mode: UiMode): void;
  openPalette(): void;
  /** Open the masked key prompt. `autoModel` picks a model right after. */
  requestKey(options?: {autoModel?: boolean; detect?: boolean}): void;
  /** Open the full setup wizard (provider, key, endpoint, model, test). */
  openSetup(): void;
  /** Open the model picker: search the catalogue of the API and pick one. */
  openModelPicker(): void;
  /** Re-read the user's own skills from disk. */
  refreshUserSkills(): void;
  /** Switch the folder every new task will work inside. */
  setWorkspace(workspace: string): void;
  clear(): void;
  exit(): void;
  /** Every session tab: its id, its title and whether it is the active one. */
  sessions(): Array<{id: number; title: string; active: boolean}>;
  /** Open a new empty session tab — the current one stays intact. */
  newSession(): void;
  /** Switch to another tab by 1-based number, id or title. */
  switchSession(target: string): boolean;
  /** Move to the next (+1) or previous (-1) tab. */
  nextSession(delta?: number): void;
  /** Close a tab (the active one when no target is given). */
  closeSession(target?: string): void;
  /** Give the active tab a name. */
  renameSession(title: string): void;
  listModels(): Promise<ModelEntry[]>;
  runPipeline(task: string): Promise<void>;
  runStage(agent: AgentName, task: string): Promise<void>;
  ask(question: string, contextText?: string): Promise<string>;
  /** Translate a text into a language (used by the README translator). */
  translate(text: string, languageName: string): Promise<string>;
  /** The language the user wants the agents to use, e.g. "rust". */
  preferredLanguage: string;
  /** Choose the language the agents use for the next tasks. */
  setPreferredLanguage(id: string): void;
  /** Write a file into the workspace — the user approves it first. */
  writeWorkspaceFile(
    relative: string,
    content: string,
    options?: {title?: string; detail?: string},
  ): Promise<{ok: boolean; reason?: string}>;
  saveConfig(includeKey: boolean, allowedHosts?: string[]): void;
  readWorkspaceFile(relative: string): {ok: boolean; text?: string; reason?: string};
  listWorkspaceDir(relative: string): {ok: boolean; entries?: SkillFileEntry[]; reason?: string};
}

export type SkillCategory = 'session' | 'provider' | 'workspace' | 'agent' | 'user';

export interface Skill {
  name: string;
  description: string;
  usage?: string;
  category: SkillCategory;
  run(context: SkillContext, argument: string): Promise<void> | void;
}

const MAX_EXPLAIN_CHARS = 12_000;

function line(context: SkillContext, text: string): void {
  context.emit('system', text);
}

/** A short, plain answer for a session that has not chosen an API yet. */
const NO_API_MESSAGE = 'No API is configured. Type /api to add your key — the models are fetched for you.';

/** The message shown when a model is needed before an API is ready. */
function needsApi(context: SkillContext): boolean {
  if (apiIsConfigured(context.settings)) return false;
  line(context, NO_API_MESSAGE);
  return true;
}

async function executeCommand(
  context: SkillContext,
  command: string,
  options: {approve?: boolean} = {},
): Promise<string> {
  const policy = checkCommand(command, context.workspace);
  if (!policy.allowed || !policy.command) {
    const reason = policy.reason ?? 'the command is not allowed';
    context.emit('error', `BLOCKED: ${reason}`);
    return `BLOCKED: ${reason}`;
  }

  if (options.approve !== false) {
    const request: ApprovalRequest = {
      id: `skill-${Date.now()}`,
      kind: 'command',
      title: 'Run a command',
      detail: 'A skill proposed this command.',
      command,
      preview: [`cwd: ${context.workspace}`],
    };
    const approved = await context.gate.request(request);
    if (!approved) {
      context.emit('approval', 'DENIED: the command was declined.');
      return 'DENIED';
    }
  }

  const result = await runCommand(policy.command.program, policy.command.args, {
    cwd: context.workspace,
    timeoutMs: 120_000,
    onOutput: (chunk) => context.emit('tool', chunk.replace(/\s+$/, '')),
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  const status = result.timedOut ? 'TIMED OUT' : result.aborted ? 'CANCELLED' : `exit code ${result.code ?? 'unknown'}`;
  context.emit('tool', `$ ${command} → ${status} (${result.durationMs}ms)`);
  if (output.trim()) context.emit('tool', output.trim());
  return output;
}

function detectTestCommand(context: SkillContext): string | null {
  const packageJson = path.join(context.workspace, 'package.json');
  try {
    const raw = readTextFile(packageJson);
    if (!raw.ok || !raw.content) return null;
    const parsed = JSON.parse(raw.content) as {scripts?: Record<string, string>};
    if (parsed.scripts?.test) return 'npm test';
  } catch {
    return null;
  }
  return null;
}

/**
 * Point the session at another API.
 *
 * The settings are written to disk right away — a provider that only lives in
 * memory is gone after the next restart — and the model of the old API is
 * dropped, because a model id belongs to the API that published it. The new
 * model list is fetched by the application as soon as the endpoint changes.
 */
function switchApi(context: SkillContext, patch: Partial<SkillSettings>, message: string): void {
  const current = context.settings;
  const next = {...current, ...patch};
  const endpointChanged =
    next.baseUrl !== current.baseUrl ||
    next.apiStyle !== current.apiStyle ||
    next.authStyle !== current.authStyle;
  context.setSettings(endpointChanged && patch.model === undefined ? {...next, model: ''} : next);
  context.saveConfig(true);
  line(context, message);
}

/** Split "openai bearer" into the parts a provider command understands. */
function parseStyleArguments(parts: string[]): {style?: ApiStyle; auth?: AuthStyle} {
  const style = parts.find((part) => isApiStyle(part.toLowerCase()));
  const auth = parts.find((part) => isAuthStyle(part.toLowerCase()));
  return {
    ...(style ? {style: style.toLowerCase() as ApiStyle} : {}),
    ...(auth ? {auth: auth.toLowerCase() as AuthStyle} : {}),
  };
}

export const SKILLS: Skill[] = [
  {
    name: 'help',
    description: 'List every skill with a short description',
    category: 'session',
    run(context) {
      const groups: Array<[string, SkillCategory]> = [
        ['Session', 'session'],
        ['Provider', 'provider'],
        ['Workspace', 'workspace'],
        ['Agents', 'agent'],
        ['Your skills', 'user'],
      ];
      for (const [title, category] of groups) {
        const skills = allSkills().filter((entry) => entry.category === category);
        if (skills.length === 0) continue;
        line(context, `── ${title} ──`);
        for (const skill of skills) {
          line(context, `  /${skill.name.padEnd(10, ' ')} ${skill.description}${skill.usage ? `  (${skill.usage})` : ''}`);
        }
      }
      line(context, 'Type / in the prompt to open the palette, or ctrl+p.');
    },
  },
  {
    name: 'docs',
    description: 'Update the README from the code — install commands and slash list',
    usage: '[--check]',
    category: 'session',
    run(context, argument) {
      const check = argument.trim() === '--check';
      const report = syncWorkspaceDocs(context.workspace, {check});
      for (const entry of report.lines) line(context, entry);
      if (report.ok) {
        line(context, `Docs are in step with the code (veronica-code ${docsVersion()}).`);
        return;
      }
      line(context, 'Run /docs (without --check) to rewrite the generated blocks.');
    },
  },
  {
    name: 'skills',
    description: 'Open the command palette',
    category: 'session',
    run(context) {
      context.openPalette();
    },
  },
  {
    name: 'status',
    description: 'Show provider, model, endpoint and workspace',
    category: 'session',
    run(context) {
      const hasEndpoint = Boolean(context.settings.baseUrl.trim());
      line(
        context,
        hasEndpoint
          ? `provider : ${providerDisplayName(context.settings.provider, context.settings.baseUrl)} (${context.settings.provider})`
          : 'provider : not configured — type /api to add your key',
      );
      line(context, `model    : ${context.settings.model || '(not set)'}`);
      line(context, `endpoint : ${context.settings.baseUrl || '(not set)'}`);
      line(context, `style    : ${context.settings.apiStyle} · auth ${context.settings.authStyle}`);
      line(context, `api key  : ${context.settings.apiKey ? 'configured' : 'missing'}`);
      line(context, `mode     : ${context.mode}`);
      line(context, `workspace: ${context.workspace}`);
      line(context, `config   : ${configPath()}`);
    },
  },
  {
    name: 'workspace',
    description: 'Show or switch the folder the agents work in',
    usage: '/workspace [path]',
    category: 'workspace',
    run(context, argument) {
      const wanted = argument.trim();
      if (!wanted) {
        line(context, `folder: ${context.workspace}`);
        line(context, 'switch with: /workspace <path> · or start veronica with --workspace <dir>');
        return;
      }
      const checked = inspectWorkspace(wanted);
      if (checked.ok) {
        context.setWorkspace(checked.absolute);
        return;
      }
      if (checked.missing) {
        context.emit(
          'error',
          `${checked.absolute} does not exist. Create it first, then switch to it.`,
        );
        return;
      }
      context.emit('error', checked.reason ?? `${checked.absolute} cannot be used as a workspace.`);
    },
  },
  {
    name: 'doctor',
    description: 'Diagnose the configuration and the connection',
    category: 'session',
    async run(context) {
      const hasEndpoint = Boolean(context.settings.baseUrl.trim());
      line(context, '── Veronica Code doctor ──');
      line(context, `config file : ${configPath()}`);
      line(context, `api key     : ${context.settings.apiKey ? `configured (${context.settings.apiKey.length} chars, hidden)` : 'missing'}`);
      line(
        context,
        `provider    : ${
          hasEndpoint
            ? `${providerDisplayName(context.settings.provider, context.settings.baseUrl)} (${context.settings.provider})`
            : 'not configured'
        }`,
      );
      line(context, `endpoint    : ${context.settings.baseUrl || '(not set)'}`);
      if (hasEndpoint) {
        const trust = validateEndpoint(context.settings.baseUrl, []);
        line(context, `host trust  : ${trust.ok ? `ok (${trust.host})` : trust.reason ?? 'not trusted'}`);
      } else {
        line(context, 'host trust  : not checked — no endpoint yet');
      }
      line(context, `api style   : ${context.settings.apiStyle} · auth ${context.settings.authStyle}`);
      line(context, `model       : ${context.settings.model || '(not set)'}`);
      if (!apiIsConfigured(context.settings)) {
        line(context, 'catalogue   : not checked — type /api to add your key');
        return;
      }
      try {
        const models = await context.listModels();
        line(context, `catalogue   : ${models.length} model(s) available`);
      } catch (error) {
        const code = (error as {code?: string}).code;
        line(
          context,
          `catalogue   : ${
            code === 'no-catalogue'
              ? 'not published by this endpoint — set the model with /model <id>'
              : error instanceof Error
                ? error.message
                : String(error)
          }`,
        );
      }
    },
  },
  {
    name: 'context',
    description: 'Show the estimated context used by this session',
    category: 'session',
    run(context) {
      const chars = context.transcriptChars();
      const tokens = Math.round(chars / 4);
      line(context, `transcript : ${chars.toLocaleString()} characters`);
      line(context, `estimate   : ~${tokens.toLocaleString()} tokens`);
      line(context, `prompts    : ${context.history.length}`);
    },
  },
  {
    name: 'history',
    description: 'Show the recent prompts of this session',
    category: 'session',
    run(context) {
      if (context.history.length === 0) {
        line(context, 'No prompts yet.');
        return;
      }
      context.history.slice(-20).forEach((entry, index) => {
        line(context, `${String(index + 1).padStart(3, ' ')}. ${entry}`);
      });
    },
  },
  {
    name: 'clear',
    description: 'Clear the transcript',
    category: 'session',
    run(context) {
      context.clear();
    },
  },
  {
    name: 'session',
    description: 'Switch, create, rename or close session tabs — each tab keeps its own conversation',
    usage: '[new | next | prev | <n> | rename <title> | close [n]]',
    category: 'session',
    run(context, argument) {
      const raw = argument.trim();
      const [command = '', ...rest] = raw.split(/\s+/);
      const value = rest.join(' ').trim();
      const list = context.sessions();
      if (!command || command === 'list') {
        list.forEach((session, index) => {
          const mark = session.active ? '●' : ' ';
          line(context, `${mark} ${index + 1}. ${session.title}${session.active ? '  (active)' : ''}`);
        });
        line(context, 'ctrl+t opens a new session · ctrl+n switches · /session <n> jumps to a tab');
        return;
      }
      if (command === 'new') {
        context.newSession();
        return;
      }
      if (command === 'next') {
        context.nextSession(1);
        return;
      }
      if (command === 'prev' || command === 'previous') {
        context.nextSession(-1);
        return;
      }
      if (command === 'close') {
        context.closeSession(value || undefined);
        return;
      }
      if (command === 'rename') {
        if (!value) {
          line(context, 'Usage: /session rename <title>');
          return;
        }
        context.renameSession(value);
        return;
      }
      if (!context.switchSession(raw)) {
        context.emit('error', `No session "${raw}". Use /session to see the open sessions.`);
      }
    },
  },
  {
    name: 'quit',
    description: 'Leave Veronica Code',
    category: 'session',
    run(context) {
      context.exit();
    },
  },
  {
    name: 'version',
    description: 'Show the version and the runtime',
    category: 'session',
    run(context) {
      line(context, `veronica-code ${context.version}`);
      line(context, `node ${process.version} · ${process.platform}/${process.arch}`);
    },
  },
  {
    name: 'update',
    description: 'Check for a newer release and show how to install it',
    category: 'session',
    async run(context) {
      line(context, 'Checking for a newer release…');
      const status = await checkForUpdate({current: context.version});
      if (!status) {
        line(context, 'Could not reach the release feed — check the network and try again.');
        return;
      }
      if (!status.available) {
        line(context, `Already on the latest version (v${status.current}).`);
        return;
      }
      line(context, `Update available: v${status.latest} — you are running v${status.current}.`);
      line(context, 'In your Veronica Code folder, then restart veronica:');
      line(context, '  git pull');
      line(context, '  ./install.sh');
    },
  },
  {
    name: 'providers',
    description: 'List every supported provider preset',
    category: 'provider',
    run(context) {
      for (const id of PROVIDERS) {
        const preset = PROVIDER_DEFAULTS[id];
        line(context, `${id.padEnd(12)} ${preset.label.padEnd(26)} ${preset.baseUrl || '(your endpoint)'}`);
      }
      line(context, 'Switch with /provider <id>, or point at any endpoint with /provider <url>.');
    },
  },
  {
    name: 'provider',
    description: 'Switch provider, endpoint or wire format',
    usage: '<id|url> [style] [auth]',
    category: 'provider',
    run(context, argument) {
      if (!argument.trim()) {
        line(context, 'Usage: /provider <id|url> [style] [auth]');
        line(context, `Presets: ${PROVIDERS.join(', ')}`);
        line(context, `Styles: ${API_STYLES.join(', ')} · Auth: ${AUTH_STYLES.join(', ')}`);
        line(context, 'Any API works: /provider https://your-gateway.example/v1');
        return;
      }
      const [head = '', ...rest] = argument.trim().split(/\s+/);
      const {style, auth} = parseStyleArguments(rest);
      const lower = head.toLowerCase();

      if (lower === 'custom') {
        // `custom` is a container, not an endpoint: it needs the URL. The CLI
        // help already tells the user `/provider custom <url>`; make that
        // spelling work instead of silently clearing the endpoint.
        const url = rest.find((part) => /^https?:\/\//i.test(part))?.trim() ?? '';
        if (!url) {
          line(context, 'Usage: /provider custom <url> [style] [auth]');
          line(context, 'Example: /provider custom https://api.example.com/v1');
          return;
        }
        const detected = detectApiStyle(url);
        switchApi(
          context,
          {
            provider: 'custom',
            baseUrl: url,
            apiStyle: style ?? detected,
            authStyle: auth ?? 'bearer',
          },
          `endpoint set to ${url} (${style ?? detected} style)`,
        );
        line(context, 'The model list of this API is fetched now — /models shows it.');
        line(context, 'If the host is not a known provider, acknowledge it once: /allowhost <host>');
        return;
      }

      if (isProviderId(lower)) {
        const preset = PROVIDER_DEFAULTS[lower];
        switchApi(
          context,
          {
            provider: preset.id,
            baseUrl: preset.baseUrl,
            model: preset.model,
            apiStyle: style ?? preset.style,
            authStyle: auth ?? preset.auth,
          },
          `provider set to ${preset.label}${preset.baseUrl ? ` (${preset.baseUrl})` : ''}`,
        );
        line(context, 'The model list of this API is fetched now — /models shows it.');
        return;
      }

      if (/^https?:\/\//i.test(head)) {
        const detected = detectApiStyle(head);
        switchApi(
          context,
          {
            provider: 'custom',
            baseUrl: head,
            apiStyle: style ?? detected,
            authStyle: auth ?? 'bearer',
          },
          `endpoint set to ${head} (${style ?? detected} style)`,
        );
        line(context, 'The model list of this API is fetched now — /models shows it.');
        line(context, 'If the host is not a known provider, acknowledge it once: /allowhost <host>');
        return;
      }

      line(context, `ERROR: unknown provider "${head}". Use /providers for the presets, or paste an API URL.`);
    },
  },
  {
    name: 'endpoint',
    description: 'Show or set the API endpoint',
    usage: '[url]',
    category: 'provider',
    run(context, argument) {
      if (!argument.trim()) {
        line(context, `endpoint: ${context.settings.baseUrl || '(not set)'}`);
        line(context, `style: ${context.settings.apiStyle} · auth: ${context.settings.authStyle}`);
        line(context, `API    : ${providerDisplayName(context.settings.provider, context.settings.baseUrl)}`);
        return;
      }
      const url = argument.trim();
      switchApi(
        context,
        {provider: 'custom', baseUrl: url, apiStyle: detectApiStyle(url)},
        `endpoint set to ${url} (${detectApiStyle(url)} style)`,
      );
      line(context, 'The model list of this API is fetched now — /models shows it.');
    },
  },
  {
    name: 'models',
    description: 'Search the model catalogue of the API and pick one',
    category: 'provider',
    async run(context) {
      if (needsApi(context)) return;
      try {
        const models = await context.listModels();
        if (models.length === 0) {
          line(context, 'The provider returned an empty model list.');
          return;
        }
        line(
          context,
          `${models.length} model(s) available — search and pick one below.`,
        );
        context.openModelPicker();
      } catch (error) {
        const code = (error as {code?: string}).code;
        line(
          context,
          code === 'no-catalogue'
            ? 'This endpoint does not publish a model catalogue — set the model with /model <id>.'
            : `ERROR: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  },
  {
    name: 'use',
    description: 'Switch to a model from the catalogue',
    usage: '<number|id>',
    category: 'provider',
    run(context, argument) {
      const value = argument.trim();
      if (!value) {
        line(context, 'Usage: /use <number|model-id>');
        return;
      }
      const index = Number.parseInt(value, 10);
      const selected =
        Number.isFinite(index) && index >= 1 && index <= context.models.length
          ? context.models[index - 1]
          : context.models.find((model) => model.id === value);
      if (!selected) {
        line(context, `ERROR: "${value}" is not in the model list. Run /models first.`);
        return;
      }
      context.setSettings({model: selected.id});
      context.saveConfig(true);
      line(context, `model set to ${selected.id}`);
    },
  },
  {
    name: 'model',
    description: 'Change the model — pick one from the catalogue or type an id',
    usage: '[id]',
    category: 'provider',
    run(context, argument) {
      const value = argument.trim();
      if (!value) {
        if (needsApi(context)) return;
        line(context, `model: ${context.settings.model || '(not set)'}`);
        line(context, 'Opening the catalogue — type to search, enter to select.');
        context.openModelPicker();
        return;
      }
      context.setSettings({model: value});
      context.saveConfig(true);
      line(context, `model set to ${value}`);
    },
  },
  {
    name: 'key',
    description: 'Set the API key (stored locally, never printed)',
    category: 'provider',
    run(context) {
      context.requestKey({detect: true});
    },
  },
  {
    name: 'setup',
    description: 'Open the setup wizard — provider, key, endpoint, model, test',
    category: 'provider',
    run(context) {
      context.openSetup();
    },
  },
  {
    name: 'api',
    description: 'Add or replace the API key — any API works, a model is picked for you',
    usage: '[provider|url]',
    category: 'provider',
    run(context, argument) {
      const value = argument.trim();
      const [head = '', ...rest] = value.split(/\s+/);
      const {style, auth} = parseStyleArguments(rest);
      // An explicit API was named: the key belongs to that one, so the app
      // does not read the API out of the key.
      let detect = true;

      if (head) {
        const lower = head.toLowerCase();
        if (lower === 'custom') {
          const url = rest.find((part) => /^https?:\/\//i.test(part))?.trim() ?? '';
          if (!url) {
            line(context, 'Usage: /api custom <url>');
            line(context, 'Example: /api custom https://api.example.com/v1');
            return;
          }
          const detected = detectApiStyle(url);
          switchApi(
            context,
            {
              provider: 'custom',
              baseUrl: url,
              apiStyle: style ?? detected,
              authStyle: auth ?? 'bearer',
            },
            `API set to ${url} (${style ?? detected} style)`,
          );
          detect = false;
          line(context, 'If the host is not a known provider, acknowledge it once: /allowhost <host>');
        } else if (isProviderId(lower)) {
          const preset = PROVIDER_DEFAULTS[lower];
          switchApi(
            context,
            {
              provider: preset.id,
              baseUrl: preset.baseUrl,
              model: preset.model,
              apiStyle: style ?? preset.style,
              authStyle: auth ?? preset.auth,
            },
            `API set to ${preset.label} (${preset.baseUrl || 'your endpoint'})`,
          );
          detect = false;
        } else if (/^https?:\/\//i.test(head)) {
          const detected = detectApiStyle(head);
          switchApi(
            context,
            {
              provider: 'custom',
              baseUrl: head,
              apiStyle: style ?? detected,
              authStyle: auth ?? 'bearer',
            },
            `API set to ${head} (${style ?? detected} style)`,
          );
          detect = false;
          line(context, 'If the host is not a known provider, acknowledge it once: /allowhost <host>');
        } else if (/^(sk-|nvapi-|gsk_|hf_|ghp_|gho_|ghu_|github_pat_|csk-|xai-|pplx-|aiza)/i.test(head)) {
          // Never echo or store a key that was typed on the command line: the
          // masked prompt is the only place a key belongs.
          line(
            context,
            'Do not type the API key after /api — it would be printed in the transcript. Opening the masked prompt instead.',
          );
        } else {
          line(context, `Unknown provider "${head}" — use a preset id or a full API URL.`);
          line(context, 'The key prompt still opens, the API is unchanged.');
        }
      }

      line(
        context,
        detect
          ? 'Paste your API key. It is masked while you type, stored locally and never printed.'
          : 'Paste the key of this API. It is masked while you type, stored locally and never printed.',
      );
      context.requestKey({autoModel: true, detect});
    },
  },
  {
    name: 'skill',
    description: 'Create, install or remove your own skills',
    usage: 'new <name> | install <path|url> | list | remove <name>',
    category: 'session',
    async run(context, argument) {
      const [verb = 'list', ...rest] = argument.trim().split(/\s+/);
      const value = rest.join(' ').trim();

      if (verb === 'new') {
        if (!value) {
          line(context, 'Usage: /skill new <name>');
          return;
        }
        try {
          const created = createUserSkill(value, context.workspace);
          context.refreshUserSkills();
          line(context, `created ${created.source}`);
          line(context, `Edit the file, then run it with /${created.name}.`);
        } catch (error) {
          line(context, `ERROR: ${error instanceof Error ? error.message : String(error)}`);
        }
        return;
      }

      if (verb === 'install') {
        if (!value) {
          line(context, 'Usage: /skill install <path-to-file | https-url>');
          return;
        }
        try {
          const installed = await installUserSkill(value, context.workspace);
          context.refreshUserSkills();
          line(context, `installed /${installed.name} from ${installed.source}`);
          line(context, `Run it with /${installed.name}.`);
        } catch (error) {
          line(context, `ERROR: ${error instanceof Error ? error.message : String(error)}`);
        }
        return;
      }

      if (verb === 'remove') {
        if (!value) {
          line(context, 'Usage: /skill remove <name>');
          return;
        }
        const result = removeUserSkill(value, context.workspace);
        context.refreshUserSkills();
        line(
          context,
          result.removed ? `removed /${value}` : `ERROR: ${result.reason ?? 'no such skill'}`,
        );
        return;
      }

      const skills = loadUserSkills(context.workspace);
      if (skills.length === 0) {
        line(context, 'You have no skills of your own yet.');
        line(context, 'Create one: /skill new my-skill   ·   install one: /skill install <path|url>');
        return;
      }
      for (const skill of skills) {
        line(context, `  /${skill.name.padEnd(14)} ${skill.description || '(no description)'}`);
        line(context, `  ${' '.repeat(16)}${skill.source}`);
      }
    },
  },
  {
    name: 'save',
    description: 'Save provider, endpoint and model locally',
    category: 'provider',
    run(context) {
      context.saveConfig(true);
      line(context, `settings saved to ${configPath()}`);
    },
  },
  {
    name: 'allowhost',
    description: 'Acknowledge a host so the key may be sent to it',
    usage: '<host>',
    category: 'provider',
    run(context, argument) {
      const host = hostOf(argument.trim()).toLowerCase();
      if (!host) {
        line(context, `Usage: /allowhost <host>`);
        line(context, `acknowledged: ${context.settings.allowedHosts.join(', ') || '(none)'}`);
        return;
      }
      const allowed = [...new Set([...context.settings.allowedHosts, host])];
      context.setSettings({allowedHosts: allowed});
      context.saveConfig(true, allowed);
      line(context, `${host} acknowledged — the key may be sent to it`);
    },
  },
  {
    name: 'files',
    description: 'List the files of the workspace',
    usage: '[dir]',
    category: 'workspace',
    run(context, argument) {
      const target = argument.trim() || '.';
      const result = context.listWorkspaceDir(target);
      if (!result.ok || !result.entries) {
        line(context, `ERROR: ${result.reason ?? 'the directory could not be listed'}`);
        return;
      }
      if (result.entries.length === 0) {
        line(context, `${target} is empty.`);
        return;
      }
      for (const entry of result.entries) {
        line(context, `${entry.type === 'directory' ? '▸' : ' '} ${entry.name}${entry.size ? `  ${entry.size} B` : ''}`);
      }
    },
  },
  {
    name: 'read',
    description: 'Show a file from the workspace',
    usage: '<path>',
    category: 'workspace',
    run(context, argument) {
      const target = argument.trim();
      if (!target) {
        line(context, 'Usage: /read <path>');
        return;
      }
      const result = context.readWorkspaceFile(target);
      if (!result.ok || result.text === undefined) {
        line(context, `ERROR: ${result.reason ?? 'the file could not be read'}`);
        return;
      }
      for (const textLine of result.text.split(/\r?\n/).slice(0, 200)) {
        line(context, textLine);
      }
    },
  },
  {
    name: 'diff',
    description: 'Show the uncommitted changes (read-only git)',
    category: 'workspace',
    async run(context) {
      await executeCommand(context, 'git diff --stat', {approve: false});
    },
  },
  {
    name: 'git',
    description: 'Run a read-only git command',
    usage: '<args>',
    category: 'workspace',
    async run(context, argument) {
      const value = argument.trim();
      if (!value) {
        line(context, 'Usage: /git status | diff | log | show | ls-files');
        return;
      }
      await executeCommand(context, `git ${value}`, {approve: false});
    },
  },
  {
    name: 'run',
    description: 'Run the project locally — a website gets a real address',
    usage: '[command]',
    category: 'workspace',
    async run(context, argument) {
      const value = argument.trim();
      if (value) {
        // A command of the user: the allow-listed one (tests, linters, git).
        await executeCommand(context, value, {approve: true});
        return;
      }

      const target = detectRunTarget(context.workspace);
      if (!target) {
        line(context, 'Nothing to start was found in this folder.');
        line(context, 'A website needs an index.html, a project needs a package.json with a "dev" or "start" script.');
        line(context, 'You can always run an allowed command yourself: /run npm test');
        return;
      }

      const request: ApprovalRequest = {
        id: `run-${Date.now()}`,
        kind: 'command',
        title: 'Start the project locally',
        detail: target.detail,
        command: target.command,
        preview: [`$ ${target.command}`, `cwd: ${context.workspace}`],
      };
      const approved = await context.gate.request(request);
      if (!approved) {
        context.emit('approval', 'DENIED: the project was not started.');
        return;
      }

      line(context, `starting: ${target.command}`);
      const result = await startPreview(context.workspace, target, (chunk) => {
        for (const textLine of chunk.split(/\r?\n/)) {
          if (textLine.trim()) context.emit('tool', textLine);
        }
      });
      if (!result.ok) {
        line(context, `ERROR: ${result.reason ?? 'the project could not be started'}`);
        return;
      }
      const state = previewState();
      const url = result.url || state?.url || '';
      if (url) {
        line(context, `the project is running at ${url}`);
        line(context, 'Open it in your browser — /stop ends the server.');
      } else {
        line(context, 'the project was started — its output is below; /stop ends it.');
      }
    },
  },
  {
    name: 'stop',
    description: 'Stop the local preview',
    category: 'workspace',
    run(context) {
      const result = stopPreview();
      if (result.ok) {
        line(context, `stopped: ${result.reason ?? 'the preview'}`);
        return;
      }
      line(context, result.reason ?? 'nothing is running.');
    },
  },
  {
    name: 'test',
    description: 'Run the project test command after approval',
    category: 'workspace',
    async run(context) {
      const command = detectTestCommand(context);
      if (!command) {
        line(context, 'No test command found in package.json. Use /run <command> instead.');
        return;
      }
      await executeCommand(context, command, {approve: true});
    },
  },
  {
    name: 'plan',
    description: 'Run the Planner agent only — no writes',
    usage: '<task>',
    category: 'agent',
    async run(context, argument) {
      const task = argument.trim();
      if (!task) {
        line(context, 'Usage: /plan <task>');
        return;
      }
      await context.runStage('planner', task);
    },
  },
  {
    name: 'ask',
    description: 'Ask the model a question — no tools, no changes',
    usage: '<question>',
    category: 'agent',
    async run(context, argument) {
      const question = argument.trim();
      if (!question) {
        line(context, 'Usage: /ask <question>');
        return;
      }
      const answer = await context.ask(question);
      for (const textLine of answer.split(/\r?\n/)) {
        context.emit('agent', textLine, 'answer');
      }
    },
  },
  {
    name: 'review',
    description: 'Run the Reviewer agent over the current workspace',
    usage: '[task]',
    category: 'agent',
    async run(context, argument) {
      const task = argument.trim() || context.history.at(-1) || 'Review the current state of the workspace.';
      await context.runStage('reviewer', task);
    },
  },
  {
    name: 'explain',
    description: 'Explain a file in the workspace',
    usage: '<path>',
    category: 'agent',
    async run(context, argument) {
      const target = argument.trim();
      if (!target) {
        line(context, 'Usage: /explain <path>');
        return;
      }
      const result = context.readWorkspaceFile(target);
      if (!result.ok || result.text === undefined) {
        line(context, `ERROR: ${result.reason ?? 'the file could not be read'}`);
        return;
      }
      const body = result.text.slice(0, MAX_EXPLAIN_CHARS);
      const answer = await context.ask(`Explain this file: ${target}`, body);
      for (const textLine of answer.split(/\r?\n/)) {
        context.emit('agent', textLine, 'answer');
      }
    },
  },
  {
    name: 'languages',
    description: 'List every language the agents can write',
    category: 'agent',
    run(context) {
      line(context, '── Languages ──');
      for (const row of languageTable()) line(context, row);
      line(context, 'Pin one with /lang <id> — for example /lang rust.');
      if (context.preferredLanguage) {
        line(context, `current preference: ${context.preferredLanguage}`);
      }
    },
  },
  {
    name: 'lang',
    description: 'Choose the language the agents use for the next tasks',
    usage: '<id|auto>',
    category: 'agent',
    run(context, argument) {
      const wanted = argument.trim();
      if (!wanted) {
        line(
          context,
          context.preferredLanguage
            ? `current language: ${context.preferredLanguage}`
            : 'No language is pinned — the agents follow the project.',
        );
        line(context, 'Set one with /lang <id>, e.g. /lang rust. /lang auto clears it.');
        return;
      }
      if (wanted.toLowerCase() === 'off' || wanted.toLowerCase() === 'auto') {
        context.setPreferredLanguage('');
        line(context, 'the language is free again — the agents follow the project');
        return;
      }
      const language = languageById(wanted);
      if (!language) {
        line(context, `ERROR: "${wanted}" is not a known language. Try /languages.`);
        return;
      }
      context.setPreferredLanguage(language.id);
      line(context, `language set to ${language.label} — ${language.rule}`);
    },
  },
  {
    name: 'translate-readme',
    description: 'Translate the README of this workspace',
    usage: '[language]',
    category: 'workspace',
    async run(context, argument) {
      const wanted = argument.trim() || 'zh-CN';
      const language = readmeLanguage(wanted);
      if (!language) {
        line(context, `ERROR: "${wanted}" is not a known language.`);
        line(context, `Available: ${README_LANGUAGES.map((entry) => entry.code).join(', ')}`);
        return;
      }
      const source = context.readWorkspaceFile('README.md');
      if (!source.ok || source.text === undefined) {
        line(context, `ERROR: ${source.reason ?? 'README.md could not be read'}`);
        return;
      }
      line(context, `translating README.md into ${language.label}…`);
      try {
        const translated = await translateDocument(
          context.translate,
          source.text,
          language.name,
          (done, total) => {
            if (done < total) context.emit('tool', `translated ${done}/${total} chunk(s)`);
          },
        );
        const result = await context.writeWorkspaceFile(language.file, translated, {
          title: 'Write the translated README',
          detail: `${language.file} — ${translated.length} characters`,
        });
        if (!result.ok) {
          line(context, `ERROR: ${result.reason ?? 'the file was not written'}`);
          return;
        }
        line(context, `wrote ${language.file}`);
      } catch (error) {
        line(context, `ERROR: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  },
  {
    name: 'mcp',
    description: 'Manage MCP servers — the agent can use a browser this way',
    usage: '[list | add <name> <command> [args…] | remove <name> | tools <name>]',
    category: 'agent',
    async run(context, argument) {
      const value = argument.trim();
      const [head = '', ...rest] = value.split(/\s+/);

      if (!head || head === 'list') {
        const servers = mcpStatus();
        if (servers.length === 0) {
          line(context, 'No MCP server is configured.');
          line(context, 'Add a browser with: /mcp add browser npx -y @playwright/mcp@latest');
          line(context, 'Every tool call is still shown to you for approval.');
          return;
        }
        line(context, '── MCP servers ──');
        for (const server of servers) {
          const state = server.running ? 'running' : server.error ? `error: ${server.error}` : 'stopped';
          const tools = server.tools.length ? ` · ${server.tools.length} tool(s)` : '';
          line(context, `${server.name.padEnd(14)} ${state}${tools}`);
        }
        line(context, 'The tools of one server: /mcp tools <name>');
        return;
      }

      if (head === 'add') {
        const [name = '', command = '', ...args] = rest;
        if (!name || !command) {
          line(context, 'Usage: /mcp add <name> <command> [args…]');
          line(context, 'Example: /mcp add browser npx -y @playwright/mcp@latest');
          return;
        }
        const request: ApprovalRequest = {
          id: `mcp-add-${Date.now()}`,
          kind: 'file',
          title: `Add the MCP server "${name}"`,
          detail:
            'The server is a program on this machine and runs with your rights. It starts only when the agent needs it.',
          path: mcpConfigPath(),
          preview: [`${name}: ${[command, ...args].join(' ')}`, `file: ${mcpConfigPath()}`],
        };
        const approved = await context.gate.request(request);
        if (!approved) {
          line(context, 'DENIED: the MCP server was not added.');
          return;
        }
        upsertMcpServer({name, command, args});
        line(context, `added the MCP server "${name}" — ${[command, ...args].join(' ')}`);
        line(context, 'The agent may use its tools now; every call is still shown to you for approval.');
        return;
      }

      if (head === 'remove') {
        const name = rest[0] ?? '';
        if (!name) {
          line(context, 'Usage: /mcp remove <name>');
          return;
        }
        const request: ApprovalRequest = {
          id: `mcp-remove-${Date.now()}`,
          kind: 'file',
          title: `Remove the MCP server "${name}"`,
          detail: 'The configuration file of the MCP servers is changed.',
          path: mcpConfigPath(),
          preview: [`file: ${mcpConfigPath()}`],
        };
        const approved = await context.gate.request(request);
        if (!approved) {
          line(context, 'DENIED: nothing was removed.');
          return;
        }
        const removed = removeMcpServer(name);
        await stopMcpServer(name);
        line(
          context,
          removed ? `removed the MCP server "${name}".` : `there was no MCP server called "${name}".`,
        );
        return;
      }

      if (head === 'tools') {
        const name = rest[0] ?? '';
        if (!name) {
          line(context, 'Usage: /mcp tools <name>');
          return;
        }
        const config = loadMcpServers()[name];
        if (!config) {
          line(context, `There is no MCP server called "${name}".`);
          line(context, 'Add one with /mcp add <name> <command> [args…].');
          return;
        }
        line(context, `starting "${name}"…`);
        try {
          const client = await ensureMcpServer(config);
          const tools = client.availableTools;
          if (tools.length === 0) {
            line(context, `The server "${name}" has no tools.`);
            return;
          }
          line(context, `── ${name}: ${tools.length} tool(s) ──`);
          for (const tool of tools) {
            line(context, `${tool.name}${tool.description ? ` — ${tool.description}` : ''}`);
          }
        } catch (error) {
          line(context, `ERROR: ${error instanceof Error ? error.message : String(error)}`);
        }
        return;
      }

      line(context, 'Usage: /mcp [list | add <name> <command> [args…] | remove <name> | tools <name>]');
    },
  },
];

/**
 * Skills the user wrote or installed.
 *
 * They are read from disk at startup and registered here, so they appear in
 * the palette, in `/help` and can be run by their name — exactly like the
 * built-in ones.
 */
let userSkills: Skill[] = [];

/** Replace the registered user skills (called whenever the files change). */
export function registerUserSkills(skills: readonly Skill[]): void {
  userSkills = [...skills];
}

/** Every skill that can be run right now. */
export function allSkills(): Skill[] {
  return [...SKILLS, ...PRESET_SKILLS, ...userSkills];
}

/** Names the user may type that mean another command. */
const ALIASES: Record<string, string> = {
  api: 'api',
  apikey: 'api',
  'api-key': 'api',
  apikeys: 'api',
  keys: 'key',
};

export function findSkill(name: string): Skill | undefined {
  const key = name.trim().toLowerCase();
  const target = ALIASES[key] ?? key;
  return allSkills().find((skill) => skill.name === target);
}

/** Filter the palette by the text typed after the slash. */
export function filterSkills(query: string): Skill[] {
  const value = query.trim().toLowerCase();
  if (!value) return allSkills();
  return allSkills().filter(
    (skill) =>
      skill.name.startsWith(value) ||
      skill.name.includes(value) ||
      skill.description.toLowerCase().includes(value),
  );
}

/** The names of every skill, for the help text and the tests. */
export function skillNames(): string[] {
  return allSkills().map((skill) => skill.name);
}

export {executeCommand};
