/**
 * The name of the API the user is talking to.
 *
 * The wire format ("openai", "anthropic", "gemini") is an implementation
 * detail of the request builder. Showing it next to the model made it look
 * like the app was hard-wired to OpenAI, so the UI shows the real API
 * instead: the preset label ("OpenRouter", "Anthropic", "Google Gemini") or,
 * for a custom endpoint, the host the key is actually sent to.
 */
import {PROVIDER_DEFAULTS, type ProviderId} from '../config.js';

/**
 * The host of an endpoint, without the scheme and without a trailing path.
 *
 * `https://api.together.xyz/v1` → `api.together.xyz`
 */
export function hostOf(baseUrl: string): string {
  const value = baseUrl.trim();
  if (!value) return '';
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    return url.host;
  } catch {
    return value.replace(/^https?:\/\//i, '').split('/')[0] ?? '';
  }
}

/**
 * A human name for the provider the session is configured for.
 *
 * - a known preset → its label, e.g. "OpenRouter";
 * - a custom endpoint → its host, e.g. "api.example.com";
 * - nothing at all → "Custom API".
 */
export function providerDisplayName(provider: string, baseUrl: string): string {
  if (provider && provider !== 'custom') {
    const preset = PROVIDER_DEFAULTS[provider as ProviderId];
    if (preset?.label) return preset.label;
  }
  return hostOf(baseUrl) || 'Custom API';
}
