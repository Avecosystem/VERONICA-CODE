/**
 * HTTP client for the LLM providers.
 *
 * Responsibilities:
 * - never block the UI thread (plain async/await, no sync I/O);
 * - time out slow providers instead of hanging forever;
 * - retry transient failures (network errors, 408/429/5xx) with exponential
 *   backoff and jitter, honouring `Retry-After`;
 * - turn every failure into a readable message instead of a crash;
 * - work with *any* endpoint the user points at: the wire format and the
 *   credential header are configurable, and a missing `/v1` segment or a
 *   missing model catalogue does not stop the tool.
 */
import {adapterForStyle, normaliseBaseUrl} from './providers.js';
import {
  modelCatalogueBases,
  normalizeModelEntries,
  probeModelCatalogue,
  type CatalogueProbe,
} from './router.js';
import type {
  ChatMessage,
  HttpRequest,
  LlmError,
  LlmRequestOptions,
  ModelEntry,
  ProviderAdapter,
  RetryInfo,
  UserAbortError,
} from './types.js';
import {LlmError as LlmErrorClass, UserAbortError as UserAbortErrorClass} from './types.js';
import {validateEndpoint} from '../safety/endpoint.js';
import type {ApiStyle, AuthStyle} from '../config.js';
import {logger} from '../util/logger.js';

export interface LlmClientOptions {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Wire format: `openai`, `anthropic` or `gemini`. */
  style?: ApiStyle;
  /** How the credential is attached to a request. */
  auth?: AuthStyle;
  timeoutMs?: number;
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  allowedHosts?: string[];
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 522, 524]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UserAbortErrorClass());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new UserAbortErrorClass());
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 60_000);
  return undefined;
}

function friendlyStatusMessage(status: number, body: string): string {
  const detail = body.replace(/\s+/g, ' ').trim().slice(0, 400);
  switch (status) {
    case 400:
      return `The provider rejected the request (400 Bad Request). ${detail}`;
    case 401:
      return `Authentication failed (401). The provider did not accept the key — paste a valid one with /api. ${detail}`;
    case 403:
      return `Access denied (403). The key is valid but not allowed to use this model or endpoint. ${detail}`;
    case 404:
      return `Endpoint or model not found (404). Check the base URL and the model name. ${detail}`;
    case 413:
      return `The request was too large (413). Try a smaller task or a model with a bigger context window.`;
    case 429:
      return `Rate limited (429). The request will be retried with backoff. ${detail}`;
    default:
      if (status >= 500) return `The provider is unavailable (${status}). ${detail}`;
      return `The provider returned HTTP ${status}. ${detail}`;
  }
}

export class LlmClient {
  readonly providerId: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly style: ApiStyle;
  readonly auth: AuthStyle;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly allowedHosts: string[];

  constructor(options: LlmClientOptions) {
    this.providerId = options.providerId;
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.style = options.style ?? 'openai';
    this.auth = options.auth ?? 'bearer';
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.retries = options.retries ?? 3;
    this.baseDelayMs = options.baseDelayMs ?? 1200;
    this.maxDelayMs = options.maxDelayMs ?? 20_000;
    this.allowedHosts = options.allowedHosts ?? [];
  }

  get adapter(): ProviderAdapter {
    return adapterForStyle(this.style, this.auth);
  }

  /**
   * Refuse to build a request without an endpoint.
   *
   * `fetch` would otherwise turn an empty base URL into a confusing
   * "Failed to parse URL" error. A fresh install has no endpoint until `/api`
   * is used, so this is a normal state, not a crash.
   */
  private assertEndpoint(): void {
    if (!this.baseUrl.trim()) {
      throw new LlmErrorClass('No API is configured. Type /api to add your key and choose the API.', {
        providerId: this.providerId,
        code: 'no-api',
      });
    }
  }

  withModel(model: string): LlmClient {
    return new LlmClient({
      providerId: this.providerId,
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      model,
      style: this.style,
      auth: this.auth,
      timeoutMs: this.timeoutMs,
      retries: this.retries,
      baseDelayMs: this.baseDelayMs,
      maxDelayMs: this.maxDelayMs,
      allowedHosts: this.allowedHosts,
    });
  }

  /**
   * Candidate base URLs for the endpoint.
   *
   * A lot of providers publish `https://host/v1` while others publish
   * `https://host`. If the first form answers with 404 the second is tried, so
   * a pasted URL works either way.
   */
  baseUrlCandidates(): string[] {
    const base = normaliseBaseUrl(this.baseUrl);
    if (!base) return [base];
    const candidates = [base];
    if (!/\/v\d+(beta\d*)?$/i.test(base)) candidates.push(`${base}/v1`);
    return candidates;
  }

  async chat(messages: ChatMessage[], options: LlmRequestOptions = {}): Promise<string> {
    this.assertEndpoint();
    const model = options.model ?? this.model;
    if (!model.trim()) {
      throw new LlmErrorClass('No model is configured. Type /model to choose one.', {
        providerId: this.providerId,
        code: 'no-model',
      });
    }
    const candidates = this.baseUrlCandidates();
    let lastError: LlmError | undefined;

    for (const base of candidates) {
      const request = this.adapter.buildChatRequest(
        base,
        this.apiKey,
        options.model ?? this.model,
        messages,
        {temperature: options.temperature, maxTokens: options.maxTokens},
      );
      let body: unknown;
      try {
        body = await this.send(request, options);
      } catch (error) {
        if (error instanceof LlmErrorClass && error.status === 404 && base !== candidates.at(-1)) {
          lastError = error;
          logger.debug('endpoint shape did not match, trying the next candidate', {base});
          continue;
        }
        throw error;
      }
      try {
        return this.adapter.parseChatResponse(body);
      } catch (error) {
        throw new LlmErrorClass(error instanceof Error ? error.message : String(error), {providerId: this.providerId});
      }
    }

    throw (
      lastError ??
      new LlmErrorClass('The provider could not be reached with the configured endpoint.', {providerId: this.providerId})
    );
  }

  async listModels(options: {signal?: AbortSignal; onRetry?: (info: RetryInfo) => void} = {}): Promise<ModelEntry[]> {
    this.assertEndpoint();
    // The catalogue is read through the router: every base URL is asked for at
    // the same time and the first answer that carries models wins. A provider
    // that publishes `/v1/models` is not made to wait for a `/models` attempt
    // to fail first.
    let probe: CatalogueProbe;
    try {
      probe = await probeModelCatalogue({
        bases: modelCatalogueBases(this.baseUrl),
        send: async (base) => {
          const request = this.adapter.buildModelsRequest(base, this.apiKey);
          if (!request) {
            throw new LlmErrorClass('This provider does not expose a model catalogue endpoint.', {
              providerId: this.providerId,
              code: 'no-catalogue',
            });
          }
          return this.send(request, options);
        },
        parse: (payload) => {
          // The adapter knows its own format; the shared normaliser catches the
          // providers that write their catalogue in a different shape.
          const models = this.adapter.parseModelsResponse(payload);
          return models.length > 0 ? models : normalizeModelEntries(payload);
        },
      });
    } catch (error) {
      if (error instanceof LlmErrorClass && error.code === 'no-catalogue') throw error;
      const status = (error as {status?: number} | undefined)?.status;
      if (status === 404) {
        throw new LlmErrorClass(
          'This endpoint does not publish a model catalogue. Set the model id directly with /model <id>.',
          {providerId: this.providerId, status: 404, code: 'no-catalogue'},
        );
      }
      if (error instanceof Error) throw error;
      throw new LlmErrorClass('The model catalogue could not be read.', {providerId: this.providerId, code: 'no-catalogue'});
    }

    const seen = new Set<string>();
    const unique: ModelEntry[] = [];
    for (const model of probe.models) {
      if (!model.id || seen.has(model.id)) continue;
      seen.add(model.id);
      unique.push(model);
    }
    unique.sort((a, b) => a.id.localeCompare(b.id));
    return unique;
  }

  /** Perform the request with retries. Returns the parsed JSON body. */
  private async send(
    request: HttpRequest,
    options: {signal?: AbortSignal; onRetry?: (info: RetryInfo) => void; timeoutMs?: number; retries?: number},
  ): Promise<unknown> {
    const endpoint = validateEndpoint(request.url, this.allowedHosts);
    if (!endpoint.ok) {
      throw new LlmErrorClass(endpoint.reason ?? 'The endpoint is not trusted.', {providerId: this.providerId});
    }

    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const maxRetries = options.retries ?? this.retries;
    let attempt = 0;
    let lastError: LlmError | undefined;

    while (attempt <= maxRetries) {
      if (options.signal?.aborted) throw new UserAbortErrorClass();
      try {
        return await this.attempt(request, options.signal, timeoutMs);
      } catch (error) {
        if (error instanceof UserAbortErrorClass) throw error;
        const llmError =
          error instanceof LlmErrorClass
            ? error
            : new LlmErrorClass(error instanceof Error ? error.message : String(error), {providerId: this.providerId});
        lastError = llmError;
        const canRetry = llmError.retryable && attempt < maxRetries;
        if (!canRetry) throw llmError;

        const retryAfter = llmError.retryAfterMs;
        const backoff = Math.min(this.baseDelayMs * 2 ** attempt, this.maxDelayMs);
        const jitter = Math.floor(Math.random() * Math.max(backoff * 0.25, 1));
        const delayMs = Math.min(retryAfter ?? backoff + jitter, this.maxDelayMs);
        attempt += 1;
        logger.warn(`retrying request (attempt ${attempt})`, {reason: llmError.message, delayMs});
        options.onRetry?.({attempt, delayMs, reason: llmError.message, status: llmError.status});
        await sleep(delayMs, options.signal);
      }
    }

    throw lastError ?? new LlmErrorClass('The request failed.', {providerId: this.providerId});
  }

  private async attempt(request: HttpRequest, externalSignal?: AbortSignal, timeoutMs = this.timeoutMs): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, {once: true});

    try {
      const response = await fetch(request.url, {...request.init, signal: controller.signal});
      const text = await response.text();
      if (!response.ok) {
        const error = new LlmErrorClass(friendlyStatusMessage(response.status, text), {
          status: response.status,
          retryable: RETRYABLE_STATUS.has(response.status),
          providerId: this.providerId,
        });
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        if (retryAfter !== undefined) error.retryAfterMs = retryAfter;
        throw error;
      }
      if (!text.trim()) {
        throw new LlmErrorClass('The provider returned an empty response.', {
          status: response.status,
          retryable: true,
          providerId: this.providerId,
        });
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new LlmErrorClass('The provider returned a response that is not valid JSON.', {
          status: response.status,
          retryable: false,
          providerId: this.providerId,
        });
      }
    } catch (error) {
      if (error instanceof LlmErrorClass) throw error;
      if (externalSignal?.aborted) throw new UserAbortErrorClass();
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError' || name === 'TimeoutError') {
        throw new LlmErrorClass(
          `The provider did not answer within ${Math.round(timeoutMs / 1000)}s. It may be overloaded or unreachable.`,
          {retryable: true, providerId: this.providerId},
        );
      }
      throw new LlmErrorClass(
        `Could not reach the provider (${error instanceof Error ? error.message : String(error)}).`,
        {retryable: true, providerId: this.providerId},
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

export type {LlmError, UserAbortError};
