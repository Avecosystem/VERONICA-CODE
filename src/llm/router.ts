/**
 * The LLM router.
 *
 * One module that decides **where** a request goes and **how** the answer is
 * read back. It is pure and in-memory: there is no database, no cache on disk
 * and no state that survives the process.
 *
 * - **Key inspection.** A key usually names the service that issued it:
 *   NVIDIA writes `nvapi-`, Anthropic writes `sk-ant-`, OpenRouter writes
 *   `sk-or-v1-`. The prefix is read here, on this machine, and turned into a
 *   route: the base URL, the wire format and the header the credential goes
 *   into. Nothing is sent anywhere to find out.
 * - **Fallback.** A key that does not name its service is assumed to be
 *   OpenAI-compatible and is **verified against the endpoint the user chose**:
 *   the router pings the catalogue (`/models` and `/v1/models`) and takes the
 *   first answer that carries models. A key is never sprayed across a list of
 *   hosts to see who answers — one endpoint, the one in use.
 * - **Parallel fetch.** The two catalogue shapes of an endpoint are asked for
 *   at the same time, so a provider that publishes `/v1/models` is not made to
 *   wait for a `/models` attempt to fail first.
 * - **Normalisation.** Providers describe their catalogue differently:
 *   `data`, `models`, `result`, `items`, a bare array, `models/<id>` names,
 *   context windows under different names. Every answer ends up as the same
 *   list of model entries, so the picker never has to know who published it.
 */
import {PROVIDER_DEFAULTS, detectApiStyle, type ApiStyle, type AuthStyle, type ProviderId} from '../config.js';
import {KEY_PREFIXES} from './keyVendor.js';
import {normaliseBaseUrl} from './providers.js';
import type {ModelEntry} from './types.js';

/** Where a route came from. */
export type RouteSource = 'prefix' | 'explicit' | 'fallback';

/** A resolved route: the API to talk to and how to talk to it. */
export interface ProviderRoute {
  /** The provider id — a preset id, or `custom` for a hand-written endpoint. */
  id: string;
  /** The name shown to the user. */
  label: string;
  /** The base URL of the API. */
  baseUrl: string;
  /** The wire format: `openai`, `anthropic` or `gemini`. */
  apiStyle: ApiStyle;
  /** How the credential is attached to a request. */
  authStyle: AuthStyle;
  /** The header the credential goes into, when the style names one. */
  headerName?: string;
  /** How the route was found. */
  source: RouteSource;
}

/** The registry: a key prefix and everything the router needs to talk to it. */
export interface KeyRoute extends ProviderRoute {
  /** The prefix the service writes at the start of its keys. */
  prefix: string;
}

/** The header a credential goes into, per wire format and credential style. */
export function headerForStyle(style: ApiStyle, auth: AuthStyle): string | undefined {
  switch (auth) {
    case 'bearer':
      return 'authorization';
    case 'api-key':
      return 'api-key';
    case 'x-api-key':
      return style === 'gemini' ? 'x-goog-api-key' : 'x-api-key';
    case 'query':
    default:
      return undefined;
  }
}

/** The credential style that belongs to a wire format. */
export function defaultAuthForStyle(style: ApiStyle): AuthStyle {
  return style === 'openai' ? 'bearer' : 'x-api-key';
}

function presetRoute(provider: ProviderId, source: RouteSource): ProviderRoute {
  const preset = PROVIDER_DEFAULTS[provider];
  return {
    id: preset.id,
    label: preset.label,
    baseUrl: preset.baseUrl,
    apiStyle: preset.style,
    authStyle: preset.auth,
    headerName: headerForStyle(preset.style, preset.auth),
    source,
  };
}

/**
 * The prefix registry.
 *
 * The prefixes live in `keyVendor.ts` and the endpoints in `config.ts`; this
 * table is where the two meet, so there is exactly one answer to "which host
 * does this key belong to".
 */
export const KEY_ROUTES: readonly KeyRoute[] = KEY_PREFIXES.map((entry) => ({
  ...presetRoute(entry.provider, 'prefix'),
  prefix: entry.prefix,
}));

/**
 * The route a key names, or `null` when the key does not say.
 *
 * `null` is not a failure: it means the app has to ask which API the key
 * belongs to — or verify it against the endpoint that is already in use.
 */
export function routeForKey(key: string): ProviderRoute | null {
  const value = key.trim().toLowerCase();
  if (!value) return null;
  for (const route of KEY_ROUTES) {
    if (value.startsWith(route.prefix)) return {...route};
  }
  return null;
}

export interface RouteInput {
  /** The key that is being used. */
  key?: string;
  /** The endpoint the user chose — an explicit choice always wins. */
  baseUrl?: string;
  /** The provider the user chose. */
  provider?: string;
  /** The wire format the user chose. */
  apiStyle?: ApiStyle;
  /** The credential style the user chose. */
  authStyle?: AuthStyle;
}

/**
 * The route to use.
 *
 * The order is the order of trust: an endpoint the user typed, then the
 * service the key names, then the provider that is configured. When nothing
 * is known the router answers `null` — the app asks instead of guessing.
 */
export function resolveRoute(input: RouteInput): ProviderRoute | null {
  const explicitBase = input.baseUrl?.trim();
  if (explicitBase) {
    const style = input.apiStyle ?? detectApiStyle(explicitBase);
    const auth = input.authStyle ?? defaultAuthForStyle(style);
    const known = input.provider && input.provider in PROVIDER_DEFAULTS ? PROVIDER_DEFAULTS[input.provider as ProviderId] : undefined;
    return {
      id: known?.id ?? 'custom',
      label: known?.label ?? 'the chosen endpoint',
      baseUrl: explicitBase,
      apiStyle: style,
      authStyle: auth,
      headerName: headerForStyle(style, auth),
      source: 'explicit',
    };
  }

  const named = input.key ? routeForKey(input.key) : null;
  if (named) return named;

  if (input.provider && input.provider in PROVIDER_DEFAULTS) {
    return presetRoute(input.provider as ProviderId, 'fallback');
  }
  return null;
}

/**
 * The base URLs a catalogue can live under.
 *
 * A lot of providers publish `https://host/v1`, others publish `https://host`.
 * Both are asked for at the same time, so a pasted URL works either way.
 */
export function modelCatalogueBases(baseUrl: string): string[] {
  const base = normaliseBaseUrl(baseUrl);
  if (!base) return [];
  const bases = [base];
  if (!/\/v\d+(beta\d*)?$/i.test(base)) bases.push(`${base}/v1`);
  return bases;
}

/** The URLs the catalogue probe asks for — what the user would type by hand. */
export function modelCatalogueUrls(baseUrl: string): string[] {
  return modelCatalogueBases(baseUrl).map((base) => `${base}/models`);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The keys a provider may use for its list of models. */
const LIST_KEYS = ['data', 'models', 'result', 'items', 'model_list'] as const;

function listFrom(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);
  if (!record) return [];
  for (const key of LIST_KEYS) {
    const value = record[key];
    if (Array.isArray(value)) return value;
  }
  // Some gateways wrap the list one level deeper: `{result: {data: [...]}}`.
  for (const key of LIST_KEYS) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    for (const inner of LIST_KEYS) {
      const value = nested[inner];
      if (Array.isArray(value)) return value;
    }
  }
  return [];
}

function idFrom(item: unknown): string | undefined {
  if (typeof item === 'string') return item.trim() || undefined;
  const record = asRecord(item);
  if (!record) return undefined;
  const raw =
    readString(record.id) ??
    readString(record.name) ??
    readString(record.model) ??
    readString(record.slug) ??
    readString(record.model_id);
  if (!raw) return undefined;
  // Gemini writes `models/gemini-…`; the id is the part after the slash.
  return raw.replace(/^models\//, '').trim() || undefined;
}

/**
 * Every model of an answer, in one shape.
 *
 * The id is what the API is called with, the label is what the provider calls
 * it, and the context length is the number the provider publishes — nothing
 * is invented when a provider says nothing.
 */
export function normalizeModelEntries(payload: unknown): ModelEntry[] {
  const list = listFrom(payload);
  const entries: ModelEntry[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const record = asRecord(item);
    // Gemini also lists the models it can only embed with; they cannot answer.
    const methods = record?.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
    const id = idFrom(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label =
      readString(record?.display_name) ??
      readString(record?.displayName) ??
      (readString(record?.name) === id ? undefined : readString(record?.name));
    const contextLength =
      readNumber(record?.context_length) ??
      readNumber(record?.context_window) ??
      readNumber(record?.max_context_length) ??
      readNumber(record?.max_model_len) ??
      readNumber(record?.inputTokenLimit);
    entries.push({
      id,
      ...(label ? {label} : {}),
      ...(contextLength !== undefined ? {contextLength} : {}),
    });
  }
  return entries;
}

/** The model ids of an answer — the plain list. */
export function normalizeModelIds(payload: unknown): string[] {
  return normalizeModelEntries(payload).map((entry) => entry.id);
}

/** The answer of a catalogue probe. */
export interface CatalogueProbe {
  /** The models, in the shape the picker uses. */
  models: ModelEntry[];
  /** The base URL that answered, or `null` when nothing did. */
  base: string | null;
}

class EmptyCatalogue extends Error {
  constructor(readonly base: string) {
    super(`The catalogue at ${base} is empty.`);
    this.name = 'EmptyCatalogue';
  }
}

function statusOf(error: unknown): number | undefined {
  const status = (error as {status?: number} | undefined)?.status;
  return typeof status === 'number' ? status : undefined;
}

/**
 * The error worth showing.
 *
 * A rejected key (401/403) says more than a missing endpoint (404), and a
 * missing endpoint says more than a network hiccup — so the clearest one
 * wins.
 */
function bestError(errors: unknown[]): unknown {
  const withStatus = errors.filter((error) => statusOf(error) !== undefined);
  const byPreference = (wanted: number): unknown =>
    withStatus.find((error) => statusOf(error) === wanted) ?? undefined;
  return byPreference(401) ?? byPreference(403) ?? byPreference(404) ?? withStatus[0] ?? errors[0] ?? new Error('The catalogue could not be read.');
}

/**
 * Read a catalogue from an endpoint.
 *
 * Every base is asked for **at the same time**; the first answer that carries
 * models wins. An endpoint that answers with an empty list is kept aside, so
 * a provider that publishes an empty catalogue is not mistaken for a failure,
 * and an endpoint that answers with nothing at all does not hide the one that
 * works.
 */
export async function probeModelCatalogue(options: {
  /** The base URLs to ask. */
  bases: string[];
  /** Performs the request for one base and returns the parsed body. */
  send: (base: string) => Promise<unknown>;
  /** Reads the models out of the body. */
  parse?: (payload: unknown) => ModelEntry[];
}): Promise<CatalogueProbe> {
  const parse = options.parse ?? normalizeModelEntries;
  if (options.bases.length === 0) {
    throw new Error('There is no endpoint to read a model list from.');
  }

  let emptyAnswer: {models: ModelEntry[]; base: string} | undefined;
  const errors: unknown[] = [];

  const attempts = options.bases.map((base) =>
    options.send(base).then(
      (payload) => {
        const models = parse(payload);
        if (models.length === 0) {
          if (!emptyAnswer) emptyAnswer = {models, base};
          throw new EmptyCatalogue(base);
        }
        return {models, base};
      },
      (error: unknown) => {
        errors.push(error);
        throw error;
      },
    ),
  );

  try {
    const winner = await Promise.any(attempts);
    return winner;
  } catch {
    if (emptyAnswer) return emptyAnswer;
    throw bestError(errors);
  }
}
