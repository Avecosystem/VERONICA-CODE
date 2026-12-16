/**
 * Which API a key belongs to.
 *
 * A key carries the name of the service that issued it: NVIDIA writes
 * `nvapi-`, OpenRouter writes `sk-or-v1-`, Groq writes `gsk_`, GitHub writes
 * `ghp_`. The prefix is read here, on this machine, so the app can point
 * itself at the right API as soon as the key is pasted — the key is never
 * sent anywhere to find out.
 *
 * Some prefixes are shared by several services: `sk-` is used by OpenAI,
 * Moonshot, DeepSeek, SiliconFlow, xAI and others. Those are **not**
 * detected, because guessing would send the key to the wrong service. The app
 * asks the user instead — the provider picker is one keystroke away.
 */
import type {ProviderId} from '../config.js';

/** The prefix a service writes at the start of its keys, and the API behind it. */
export const KEY_PREFIXES: ReadonlyArray<{prefix: string; provider: ProviderId}> = [
  {prefix: 'nvapi-', provider: 'nvidia'},
  {prefix: 'sk-or-v1-', provider: 'openrouter'},
  {prefix: 'sk-ant-', provider: 'anthropic'},
  {prefix: 'sk-proj-', provider: 'openai'},
  {prefix: 'sk-svcacct-', provider: 'openai'},
  {prefix: 'gsk_', provider: 'groq'},
  {prefix: 'hf_', provider: 'huggingface'},
  {prefix: 'ghp_', provider: 'github'},
  {prefix: 'gho_', provider: 'github'},
  {prefix: 'ghu_', provider: 'github'},
  {prefix: 'github_pat_', provider: 'github'},
  {prefix: 'csk-', provider: 'cerebras'},
  {prefix: 'xai-', provider: 'xai'},
  {prefix: 'pplx-', provider: 'perplexity'},
  {prefix: 'aiza', provider: 'gemini'},
];

/**
 * The API a key was issued by, or `null` when the key does not say.
 *
 * `null` is not a failure: it means the app has to ask which API the key
 * belongs to instead of guessing.
 */
export function detectProviderFromKey(key: string): ProviderId | null {
  const value = key.trim().toLowerCase();
  if (!value) return null;
  for (const entry of KEY_PREFIXES) {
    if (value.startsWith(entry.prefix)) return entry.provider;
  }
  return null;
}
