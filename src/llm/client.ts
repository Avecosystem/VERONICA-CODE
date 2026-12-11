/**
 * HTTP client for the LLM providers.
 *
 * Responsibilities:
 * - never block the UI thread (plain async/await, no sync I/O);
 * - time out slow providers instead of hanging forever;
 * - retry transient failures (network errors, 408/429/5xx) with exponential
 *   backoff and jitter, honouring `Retry-After`;
 * - turn every failure into a readable message instead of a crash.
 */
import {adapterFor} from './providers.js';
import type {
  ChatMessage,
  HttpRequest,
  LlmError,
  LlmRequestOptions,
  ModelEntry,
  RetryInfo,
  UserAbortError,
} from './types.js';
import {LlmError as LlmErrorClass, UserAbortError as UserAbortErrorClass} from './types.js';
import {validateEndpoint} from '../safety/endpoint.js';
import {logger} from '../util/logger.js';

export interface LlmClientOptions {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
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
      return `Authentication failed (401). Check the API key for this provider. ${detail}`;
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
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.retries = options.retries ?? 3;
    this.baseDelayMs = options.baseDelayMs ?? 1200;
    this.maxDelayMs = options.maxDelayMs ?? 20_000;
    this.allowedHosts = options.allowedHosts ?? [];
  }

  get adapter() {
    return adapterFor(this.providerId);
  }

  withModel(model: string): LlmClient {
    return new LlmClient({
      providerId: this.providerId,
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      model,
      timeoutMs: this.timeoutMs,
      retries: this.retries,
      baseDelayMs: this.baseDelayMs,
      maxDelayMs: this.maxDelayMs,
      allowedHosts: this.allowedHosts,
    });
  }

  async chat(messages: ChatMessage[], options: LlmRequestOptions = {}): Promise<string> {
    const request = this.adapter.buildChatRequest(
      this.baseUrl,
      this.apiKey,
      options.model ?? this.model,
      messages,
      {temperature: options.temperature, maxTokens: options.maxTokens},
    );
    const body = await this.send(request, options);
    try {
      return this.adapter.parseChatResponse(body);
    } catch (error) {
      throw new LlmErrorClass(error instanceof Error ? error.message : String(error), {providerId: this.providerId});
    }
  }

  async listModels(options: {signal?: AbortSignal; onRetry?: (info: RetryInfo) => void} = {}): Promise<ModelEntry[]> {
    const request = this.adapter.buildModelsRequest(this.baseUrl, this.apiKey);
    if (!request) {
      throw new LlmErrorClass('This provider does not expose a model catalogue endpoint.', {
        providerId: this.providerId,
      });
    }
    const body = await this.send(request, options);
    const models = this.adapter.parseModelsResponse(body);
    const seen = new Set<string>();
    const unique: ModelEntry[] = [];
    for (const model of models) {
      if (!model.id || seen.has(model.id)) continue;
      seen.add(model.id);
      unique.push(model);
    }
    unique.sort((a, b) => a.id.localeCompare(b.id));
    return unique;
  }

  /** Perform the request with retries. Returns the parsed JSON body. */
  private async send(request: HttpRequest, options: {signal?: AbortSignal; onRetry?: (info: RetryInfo) => void}): Promise<unknown> {
    const endpoint = validateEndpoint(this.baseUrl, this.allowedHosts);
    if (!endpoint.ok) {
      throw new LlmErrorClass(endpoint.reason ?? 'The endpoint is not trusted.', {providerId: this.providerId});
    }

    let attempt = 0;
    let lastError: LlmError | undefined;

    while (attempt <= this.retries) {
      if (options.signal?.aborted) throw new UserAbortErrorClass();
      try {
        return await this.attempt(request, options.signal);
      } catch (error) {
        if (error instanceof UserAbortErrorClass) throw error;
        const llmError =
          error instanceof LlmErrorClass
            ? error
            : new LlmErrorClass(error instanceof Error ? error.message : String(error), {providerId: this.providerId});
        lastError = llmError;
        const canRetry = llmError.retryable && attempt < this.retries;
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

  private async attempt(request: HttpRequest, externalSignal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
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
          `The provider did not answer within ${Math.round(this.timeoutMs / 1000)}s. It may be overloaded or unreachable.`,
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
