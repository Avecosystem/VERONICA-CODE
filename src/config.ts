/**
 * Configuration storage.
 *
 * - The config file lives in the platform-native user config directory.
 * - It is written with owner-only permissions (0600) on POSIX systems.
 * - The API key is stored locally so the tool works after a restart, but it is
 *   never printed, never logged and never written to the debug log.
 * - Environment variables always win over the stored file, which makes it easy
 *   to run against a different provider without touching disk.
 *
 * The provider registry is deliberately wide: every preset below speaks one of
 * the three supported wire formats (OpenAI-compatible, Anthropic Messages or
 * Gemini Generative Language), and `custom` covers every other endpoint. A user
 * only ever has to supply a key.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {logger} from './util/logger.js';

export const API_STYLES = ['openai', 'anthropic', 'gemini'] as const;
export type ApiStyle = (typeof API_STYLES)[number];

export const AUTH_STYLES = ['bearer', 'x-api-key', 'api-key', 'query'] as const;
export type AuthStyle = (typeof AUTH_STYLES)[number];

export const PROVIDERS = [
  'openrouter',
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'groq',
  'together',
  'mistral',
  'fireworks',
  'cerebras',
  'xai',
  'cohere',
  'nvidia',
  'siliconflow',
  'huggingface',
  'github',
  'perplexity',
  'chutes',
  'sambanova',
  'deepinfra',
  'kimi',
  'zhipu',
  'nebius',
  'minimax',
  'ollama',
  'lmstudio',
  'custom',
] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export interface ProviderDefaults {
  id: ProviderId;
  label: string;
  baseUrl: string;
  model: string;
  /** Wire format of the provider API. */
  style: ApiStyle;
  /** How the credential is attached to a request. */
  auth: AuthStyle;
  hint: string;
  /** Group used by the wizard and the `/providers` skill. */
  group: 'hosted' | 'local' | 'custom';
}

export const PROVIDER_DEFAULTS: Record<ProviderId, ProviderDefaults> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    style: 'openai',
    auth: 'bearer',
    hint: 'One key, hundreds of models from many vendors.',
    group: 'hosted',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    style: 'openai',
    auth: 'bearer',
    hint: 'Direct OpenAI Chat Completions API.',
    group: 'hosted',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
    style: 'anthropic',
    auth: 'x-api-key',
    hint: 'Claude models through the Anthropic Messages API.',
    group: 'hosted',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.0-flash',
    style: 'gemini',
    auth: 'x-api-key',
    hint: 'Google Gemini through the Generative Language API.',
    group: 'hosted',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    style: 'openai',
    auth: 'bearer',
    hint: 'DeepSeek chat and reasoning models.',
    group: 'hosted',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    style: 'openai',
    auth: 'bearer',
    hint: 'Very fast inference on open models.',
    group: 'hosted',
  },
  together: {
    id: 'together',
    label: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    style: 'openai',
    auth: 'bearer',
    hint: 'Hosted open models and fine-tunes.',
    group: 'hosted',
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    model: 'mistral-large-latest',
    style: 'openai',
    auth: 'bearer',
    hint: 'Mistral and Codestral models.',
    group: 'hosted',
  },
  fireworks: {
    id: 'fireworks',
    label: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    model: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    style: 'openai',
    auth: 'bearer',
    hint: 'Fast hosted open models.',
    group: 'hosted',
  },
  cerebras: {
    id: 'cerebras',
    label: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    model: 'llama3.1-8b',
    style: 'openai',
    auth: 'bearer',
    hint: 'Cerebras inference cloud.',
    group: 'hosted',
  },
  xai: {
    id: 'xai',
    label: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-2-latest',
    style: 'openai',
    auth: 'bearer',
    hint: 'Grok models from xAI.',
    group: 'hosted',
  },
  cohere: {
    id: 'cohere',
    label: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    model: 'command-r-plus',
    style: 'openai',
    auth: 'bearer',
    hint: 'Command R and Rerank models.',
    group: 'hosted',
  },
  nvidia: {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    model: 'meta/llama-3.1-70b-instruct',
    style: 'openai',
    auth: 'bearer',
    hint: 'NVIDIA-hosted open models.',
    group: 'hosted',
  },
  siliconflow: {
    id: 'siliconflow',
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-Coder-32B-Instruct',
    style: 'openai',
    auth: 'bearer',
    hint: 'Qwen, DeepSeek and Llama models, cheap and fast.',
    group: 'hosted',
  },
  huggingface: {
    id: 'huggingface',
    label: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    model: 'meta-llama/Llama-3.1-8B-Instruct',
    style: 'openai',
    auth: 'bearer',
    hint: 'Inference providers behind the Hugging Face router.',
    group: 'hosted',
  },
  github: {
    id: 'github',
    label: 'GitHub Models',
    baseUrl: 'https://models.github.ai/inference',
    model: 'openai/gpt-4o',
    style: 'openai',
    auth: 'bearer',
    hint: 'Models served by GitHub, for Copilot subscribers.',
    group: 'hosted',
  },
  perplexity: {
    id: 'perplexity',
    label: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    model: 'sonar',
    style: 'openai',
    auth: 'bearer',
    hint: 'Search-grounded answers.',
    group: 'hosted',
  },
  chutes: {
    id: 'chutes',
    label: 'Chutes AI',
    baseUrl: 'https://llm.chutes.ai/v1',
    model: 'Qwen/Qwen3.5-27B-TEE',
    style: 'openai',
    auth: 'bearer',
    hint: 'Open models with a free tier, no card needed.',
    group: 'hosted',
  },
  sambanova: {
    id: 'sambanova',
    label: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    model: 'MiniMax-M3.1-Flash',
    style: 'openai',
    auth: 'bearer',
    hint: 'Fast open models on SambaNova Cloud.',
    group: 'hosted',
  },
  deepinfra: {
    id: 'deepinfra',
    label: 'DeepInfra',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    model: 'Qwen/Qwen3-Coder-480B-A35B-Instruct-Turbo',
    style: 'openai',
    auth: 'bearer',
    hint: 'Many open models, cheap per token.',
    group: 'hosted',
  },
  kimi: {
    id: 'kimi',
    label: 'Kimi (Moonshot)',
    baseUrl: 'https://api.moonshot.ai/v1',
    model: 'kimi-k2-0905-preview',
    style: 'openai',
    auth: 'bearer',
    hint: 'The Kimi models of Moonshot AI.',
    group: 'hosted',
  },
  zhipu: {
    id: 'zhipu',
    label: 'Zhipu GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    style: 'openai',
    auth: 'bearer',
    hint: 'The GLM models of Zhipu, with a free tier.',
    group: 'hosted',
  },
  nebius: {
    id: 'nebius',
    label: 'Nebius AI Studio',
    baseUrl: 'https://api.studio.nebius.ai/v1',
    model: 'meta-llama/Llama-3.1-8B-Instruct',
    style: 'openai',
    auth: 'bearer',
    hint: 'Open models on the Nebius AI Studio.',
    group: 'hosted',
  },
  minimax: {
    id: 'minimax',
    label: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    model: 'MiniMax-M2',
    style: 'openai',
    auth: 'bearer',
    hint: 'The MiniMax models, text and voice.',
    group: 'hosted',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5-coder',
    style: 'openai',
    auth: 'bearer',
    hint: 'Local models on this machine. No key needed.',
    group: 'local',
  },
  lmstudio: {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'local-model',
    style: 'openai',
    auth: 'bearer',
    hint: 'Local models served by LM Studio.',
    group: 'local',
  },
  custom: {
    id: 'custom',
    label: 'Custom / OpenAI-compatible',
    baseUrl: '',
    model: '',
    style: 'openai',
    auth: 'bearer',
    hint: 'Any endpoint that speaks the OpenAI chat-completions format (vLLM, LiteLLM, AIsmith, OpenAI proxies…).',
    group: 'custom',
  },
};

export interface StoredConfig {
  version: 1;
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Wire format for custom endpoints. */
  apiStyle?: ApiStyle;
  /** Credential header for custom endpoints. */
  authStyle?: AuthStyle;
  /** Extra hosts the user explicitly acknowledged for credential delivery. */
  allowedHosts?: string[];
  updatedAt: string;
}

export interface ResolvedConfig {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  apiStyle: ApiStyle;
  authStyle: AuthStyle;
  workspace: string;
  allowedHosts: string[];
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function isApiStyle(value: string): value is ApiStyle {
  return (API_STYLES as readonly string[]).includes(value);
}

export function isAuthStyle(value: string): value is AuthStyle {
  return (AUTH_STYLES as readonly string[]).includes(value);
}

/**
 * Guess the wire format from an endpoint. This is what makes "paste any API
 * URL" work: the user does not have to know whether the endpoint speaks the
 * OpenAI, Anthropic or Gemini dialect.
 */
export function detectApiStyle(baseUrl: string): ApiStyle {
  const url = baseUrl.toLowerCase();
  if (url.includes('generativelanguage.googleapis.com') || url.includes('/v1beta')) return 'gemini';
  if (url.includes('api.anthropic.com') || url.endsWith('/messages')) return 'anthropic';
  return 'openai';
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
    const provider = isProviderId(String(parsed.provider)) ? (parsed.provider as ProviderId) : 'custom';
    const defaults = PROVIDER_DEFAULTS[provider];
    return {
      version: 1,
      provider,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : defaults.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : defaults.model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
      apiStyle: isApiStyle(String(parsed.apiStyle)) ? (parsed.apiStyle as ApiStyle) : defaults.style,
      authStyle: isAuthStyle(String(parsed.authStyle)) ? (parsed.authStyle as AuthStyle) : defaults.auth,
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
    ...(input.apiStyle ? {apiStyle: input.apiStyle} : {}),
    ...(input.authStyle ? {authStyle: input.authStyle} : {}),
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
  saveStoredConfig({
    provider: stored.provider,
    baseUrl: stored.baseUrl,
    model: stored.model,
    ...(stored.apiStyle ? {apiStyle: stored.apiStyle} : {}),
    ...(stored.authStyle ? {authStyle: stored.authStyle} : {}),
  });
}

export interface ResolveOptions {
  workspace: string;
  overrides?: Partial<
    Pick<ResolvedConfig, 'provider' | 'baseUrl' | 'model' | 'apiKey' | 'apiStyle' | 'authStyle' | 'allowedHosts'>
  >;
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
    // Nothing has been chosen yet. Do not pretend the user is on OpenRouter:
    // a fresh install has no API, no endpoint and no model. `/api` is the one
    // command that adds them.
    return 'custom';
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

  const apiStyle: ApiStyle = (() => {
    if (overrides.apiStyle) return overrides.apiStyle;
    const fromEnv = process.env.VERONICA_API_STYLE?.trim().toLowerCase();
    if (fromEnv && isApiStyle(fromEnv)) return fromEnv;
    if (stored?.apiStyle) return stored.apiStyle;
    if (provider === 'custom' && baseUrl) return detectApiStyle(baseUrl);
    return defaults.style;
  })();

  const authStyle: AuthStyle = (() => {
    if (overrides.authStyle) return overrides.authStyle;
    const fromEnv = process.env.VERONICA_AUTH_STYLE?.trim().toLowerCase();
    if (fromEnv && isAuthStyle(fromEnv)) return fromEnv;
    if (stored?.authStyle) return stored.authStyle;
    return defaults.auth;
  })();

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
    apiStyle,
    authStyle,
    workspace: path.resolve(options.workspace),
    allowedHosts: [...new Set(allowedHosts)],
  };
}

export function describeConfig(config: ResolvedConfig): string[] {
  return [
    `provider : ${config.provider} (${PROVIDER_DEFAULTS[config.provider]?.label ?? config.provider})`,
    `base url : ${config.baseUrl || '(not set)'}`,
    `model    : ${config.model || '(not set)'}`,
    `api style: ${config.apiStyle}`,
    `auth     : ${config.authStyle}`,
    `api key  : ${config.apiKey ? `set (${config.apiKey.length} chars, hidden)` : 'missing'}`,
    `workspace: ${config.workspace}`,
  ];
}
