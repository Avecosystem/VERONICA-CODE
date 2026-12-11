/**
 * Configuration storage.
 *
 * - The config file lives in the platform-native user config directory.
 * - It is written with owner-only permissions (0600) on POSIX systems.
 * - The API key is stored locally so the tool works after a restart, but it is
 *   never printed, never logged and never written to the debug log.
 * - Environment variables always win over the stored file, which makes it easy
 *   to run against a different provider without touching disk.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {logger} from './util/logger.js';

export const PROVIDERS = ['openrouter', 'openai', 'anthropic', 'gemini', 'custom'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export interface ProviderDefaults {
  id: ProviderId;
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
}

export const PROVIDER_DEFAULTS: Record<ProviderId, ProviderDefaults> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    hint: 'One key, hundreds of models. Works with the OpenAI-compatible API.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: 'Direct OpenAI Chat Completions API.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
    hint: 'Claude models through the Anthropic Messages API.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.0-flash',
    hint: 'Google Gemini through the Generative Language API.',
  },
  custom: {
    id: 'custom',
    label: 'Custom / OpenAI-compatible',
    baseUrl: '',
    model: '',
    hint: 'Any endpoint that speaks the OpenAI chat-completions format (Ollama, LM Studio, vLLM, Together, Groq…).',
  },
};

export interface StoredConfig {
  version: 1;
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Extra hosts the user explicitly acknowledged for credential delivery. */
  allowedHosts?: string[];
  updatedAt: string;
}

export interface ResolvedConfig {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  workspace: string;
  allowedHosts: string[];
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function configDir(): string {
  if (process.platform === 'win32') {
    const base = process.env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'veronica-code');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'veronica-code');
  }
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return path.join(xdg || path.join(os.homedir(), '.config'), 'veronica-code');
}

export function configPath(): string {
  return path.join(configDir(), 'config.json');
}

export function configExists(): boolean {
  try {
    return fs.existsSync(configPath());
  } catch {
    return false;
  }
}

export function loadStoredConfig(): StoredConfig | null {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    const provider = isProviderId(String(parsed.provider)) ? (parsed.provider as ProviderId) : 'openrouter';
    return {
      version: 1,
      provider,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : PROVIDER_DEFAULTS[provider].baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : PROVIDER_DEFAULTS[provider].model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
      allowedHosts: Array.isArray(parsed.allowedHosts)
        ? parsed.allowedHosts.filter((host): host is string => typeof host === 'string')
        : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
    };
  } catch (error) {
    logger.warn('could not read config file', error);
    return null;
  }
}

/**
 * Persist the configuration. The file is created with mode 0600 and the
 * permission is re-applied afterwards so pre-existing loose files are tightened.
 */
export function saveStoredConfig(input: Omit<StoredConfig, 'version' | 'updatedAt'>): StoredConfig {
  const record: StoredConfig = {
    version: 1,
    provider: input.provider,
    baseUrl: input.baseUrl.trim(),
    model: input.model.trim(),
    ...(input.apiKey ? {apiKey: input.apiKey} : {}),
    updatedAt: new Date().toISOString(),
  };
  const dir = configDir();
  fs.mkdirSync(dir, {recursive: true});
  const file = configPath();
  const tmp = path.join(dir, `.config.${process.pid}.tmp`);
  fs.writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, {mode: 0o600});
  if (process.platform !== 'win32') {
    fs.chmodSync(tmp, 0o600);
  }
  fs.renameSync(tmp, file);
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o600);
  }
  logger.info('configuration saved', {provider: record.provider, model: record.model});
  return record;
}

export function clearStoredApiKey(): void {
  const stored = loadStoredConfig();
  if (!stored) return;
  saveStoredConfig({provider: stored.provider, baseUrl: stored.baseUrl, model: stored.model});
}

export interface ResolveOptions {
  workspace: string;
  overrides?: Partial<Pick<ResolvedConfig, 'provider' | 'baseUrl' | 'model' | 'apiKey' | 'allowedHosts'>>;
}

/**
 * Merge stored configuration with environment variables and CLI overrides.
 * Precedence: CLI override > environment variable > stored file > provider default.
 */
export function resolveConfig(options: ResolveOptions): ResolvedConfig {
  const stored = loadStoredConfig();
  const overrides = options.overrides ?? {};

  const provider: ProviderId = (() => {
    const fromOverride = overrides.provider;
    if (fromOverride && isProviderId(fromOverride)) return fromOverride;
    const fromEnv = process.env.VERONICA_PROVIDER?.trim().toLowerCase();
    if (fromEnv && isProviderId(fromEnv)) return fromEnv;
    if (stored && isProviderId(stored.provider)) return stored.provider;
    return 'openrouter';
  })();

  const defaults = PROVIDER_DEFAULTS[provider];

  const baseUrl = (
    overrides.baseUrl ??
    process.env.VERONICA_BASE_URL ??
    stored?.baseUrl ??
    defaults.baseUrl
  ).trim();

  const model = (overrides.model ?? process.env.VERONICA_MODEL ?? stored?.model ?? defaults.model).trim();

  const apiKey = (
    overrides.apiKey ??
    process.env.VERONICA_API_KEY ??
    stored?.apiKey ??
    ''
  ).trim();

  const allowedHosts = [
    ...(overrides.allowedHosts ?? []),
    ...(process.env.VERONICA_ALLOW_HOST?.split(',') ?? []),
    ...(stored?.allowedHosts ?? []),
  ]
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

  return {
    provider,
    baseUrl,
    model,
    apiKey,
    workspace: path.resolve(options.workspace),
    allowedHosts: [...new Set(allowedHosts)],
  };
}

export function describeConfig(config: ResolvedConfig): string[] {
  return [
    `provider : ${config.provider}`,
    `base url : ${config.baseUrl || '(not set)'}`,
    `model    : ${config.model || '(not set)'}`,
    `api key  : ${config.apiKey ? `set (${config.apiKey.length} chars, hidden)` : 'missing'}`,
    `workspace: ${config.workspace}`,
  ];
}
