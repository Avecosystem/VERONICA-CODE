/**
 * The name of the API the user is talking to.
 *
 * The wire format ("openai", "anthropic", "gemini") is an implementation
 * detail of the request builder. Showing it next to the model made it look
 * like the app was hard-wired to OpenAI, so the UI shows the real API
 * instead.
 *
 * "The real API" is decided by the **endpoint**, not by the id that happens
 * to be stored: a user who points Veronica Code at another gateway and leaves
 * the old provider id in the configuration must see the new API's name, not
 * the label of the id. The endpoint is therefore matched against every
 * known preset, and the host of an unknown endpoint is shown as it is.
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

/** The identity of the API a session is talking to. */
export interface ApiIdentity {
  /** The name the user knows the API by, e.g. "OpenRouter". */
  name: string;
  /** The host the credential is sent to, e.g. "openrouter.ai". */
  host: string;
  /** The preset the endpoint belongs to — set when the host is known. */
  preset?: ProviderId;
  /** True when the endpoint does not belong to any known preset. */
  custom: boolean;
}

/**
 * Work out which API the session really uses.
 *
 * The endpoint wins: the name of the preset whose host matches the endpoint
 * is the real API name, no matter which provider id is stored. An endpoint
 * that belongs to no preset is shown by its host.
 */
export function apiIdentity(provider: string, baseUrl: string): ApiIdentity {
  const host = hostOf(baseUrl).toLowerCase();

  if (host) {
    for (const preset of Object.values(PROVIDER_DEFAULTS)) {
      if (!preset.baseUrl) continue;
      if (hostOf(preset.baseUrl).toLowerCase() === host) {
        return {name: preset.label, host, preset: preset.id, custom: preset.id === 'custom'};
      }
    }
  }

  // No host (nothing configured yet): fall back to the label of the id.
  const preset = PROVIDER_DEFAULTS[provider as ProviderId];
  if (preset?.label && provider !== 'custom') {
    return {name: preset.label, host, ...(preset.id ? {preset: preset.id} : {}), custom: false};
  }

  return {name: host || 'Custom API', host, custom: true};
}

/** A human name for the provider the session is configured for.
 *
 * - a known endpoint → the label of the preset that owns the host;
 * - an unknown endpoint → its host, e.g. "api.example.com";
 * - nothing at all → "Custom API".
 */
export function providerDisplayName(provider: string, baseUrl: string): string {
  return apiIdentity(provider, baseUrl).name;
}

/** A local API runs on this machine and does not need a key. */
export function isLocalProvider(provider: string): boolean {
  return provider === 'ollama' || provider === 'lmstudio';
}

/** The smallest part of the settings needed to know whether an API is ready. */
export interface ApiState {
  provider: string;
  baseUrl: string;
  apiKey: string;
}

/**
 * Whether an API is ready to be used.
 *
 * A fresh install is deliberately **not** ready: there is no endpoint and no
 * key, so the app must not contact a provider or show one as if the user had
 * chosen it. A local API is ready with an endpoint alone.
 */
export function apiIsConfigured(state: ApiState): boolean {
  if (!state.baseUrl.trim()) return false;
  return Boolean(state.apiKey.trim()) || isLocalProvider(state.provider);
}

/** The API name to show in the interface, or an empty string when none is set. */
export function apiDisplayName(state: ApiState): string {
  return apiIsConfigured(state) ? providerDisplayName(state.provider, state.baseUrl) : '';
}

/**
 * The label of the masked key prompt.
 *
 * The user must know which API the key belongs to while they paste it: a key
 * is issued by one API and rejected by every other one. When no API has been
 * chosen yet, the label stays generic — the app asks which API the key belongs
 * to after it is pasted.
 */
export function apiKeyLabel(provider: string, baseUrl: string): string {
  const identity = apiIdentity(provider, baseUrl);
  return identity.host ? `API key for ${identity.name}: ` : 'API key: ';
}

