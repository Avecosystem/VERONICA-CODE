export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ModelEntry {
  id: string;
  label?: string;
  contextLength?: number;
}

export interface RetryInfo {
  attempt: number;
  delayMs: number;
  reason: string;
  status?: number;
}

export interface LlmRequestOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onRetry?: (info: RetryInfo) => void;
  /** Overrides the client timeout for this request only. */
  timeoutMs?: number;
  /** Overrides the number of retries for this request only. */
  retries?: number;
}

export interface HttpRequest {
  url: string;
  init: RequestInit;
}

/**
 * A provider adapter translates the internal chat format into the wire format
 * of a specific API and back. Anything that speaks the OpenAI chat-completions
 * format can be used by pointing the `custom` provider at it.
 */
export interface ProviderAdapter {
  id: string;
  label: string;
  buildChatRequest(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: ChatMessage[],
    options: {temperature?: number; maxTokens?: number},
  ): HttpRequest;
  parseChatResponse(body: unknown): string;
  buildModelsRequest(baseUrl: string, apiKey: string): HttpRequest | null;
  parseModelsResponse(body: unknown): ModelEntry[];
}

export class LlmError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  readonly providerId: string;
  /** Machine readable reason, e.g. `no-catalogue` when /models is not exposed. */
  readonly code?: string;
  /** How long the server asked us to wait before retrying (`Retry-After`). */
  retryAfterMs?: number;

  constructor(
    message: string,
    options: {status?: number; retryable?: boolean; providerId?: string; code?: string} = {},
  ) {
    super(message);
    this.name = 'LlmError';
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.providerId = options.providerId ?? 'unknown';
    this.code = options.code;
  }
}

export class UserAbortError extends Error {
  constructor(message = 'The request was cancelled.') {
    super(message);
    this.name = 'UserAbortError';
  }
}
