/**
 * Provider adapters.
 *
 * Every adapter is a pure translation layer: build the HTTP request, parse the
 * HTTP response. Retry, timeout and error handling live in the client so all
 * providers behave exactly the same way.
 *
 * Three wire formats are supported:
 * - `openai`     — chat-completions (OpenAI, OpenRouter, Groq, DeepSeek, vLLM, …)
 * - `anthropic`  — Messages API (Claude)
 * - `gemini`     — Generative Language API
 *
 * The credential can be attached in four ways, because gateways differ:
 * `bearer`, `x-api-key`, `api-key` and `query`.
 */
import type {ApiStyle, AuthStyle} from '../config.js';
import type {ChatMessage, HttpRequest, ModelEntry, ProviderAdapter} from './types.js';

function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * Remove a trailing operation path from a pasted endpoint, so
 * `https://api.example.com/v1/chat/completions` behaves like
 * `https://api.example.com/v1`.
 */
export function normaliseBaseUrl(baseUrl: string): string {
  let value = trimSlash(baseUrl.trim());
  value = value.replace(/\/(chat\/completions|completions|messages|generateContent)$/i, '');
  return trimSlash(value);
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

/** Attach the credential to a request according to the chosen auth style. */
export function applyAuth(
  url: string,
  auth: AuthStyle,
  apiKey: string,
  headerName = 'x-api-key',
): {url: string; headers: Record<string, string>} {
  switch (auth) {
    case 'bearer':
      return {url, headers: {authorization: `Bearer ${apiKey}`}};
    case 'api-key':
      return {url, headers: {'api-key': apiKey}};
    case 'query': {
      const separator = url.includes('?') ? '&' : '?';
      return {url: `${url}${separator}key=${encodeURIComponent(apiKey)}`, headers: {}};
    }
    case 'x-api-key':
    default:
      return {url, headers: {[headerName]: apiKey}};
  }
}

function withAuth(
  url: string,
  auth: AuthStyle,
  apiKey: string,
  headerName?: string,
): {url: string; headers: Record<string, string>} {
  return applyAuth(url, auth, apiKey, headerName);
}

/** OpenAI-compatible chat-completions format (OpenAI, OpenRouter, Groq, Ollama, LM Studio, vLLM…). */
export function createOpenAiAdapter(auth: AuthStyle = 'bearer'): ProviderAdapter {
  return {
    id: 'openai-compatible',
    label: 'OpenAI-compatible',
    buildChatRequest(baseUrl, apiKey, model, messages, options): HttpRequest {
      const body: Record<string, unknown> = {model, messages};
      if (typeof options.temperature === 'number') body.temperature = options.temperature;
      if (typeof options.maxTokens === 'number') body.max_tokens = options.maxTokens;
      const target = withAuth(`${normaliseBaseUrl(baseUrl)}/chat/completions`, auth, apiKey);
      return {
        url: target.url,
        init: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            ...target.headers,
          },
          body: JSON.stringify(body),
        },
      };
    },
    parseChatResponse(body): string {
      const record = asRecord(body);
      const choices = record?.choices;
      if (!Array.isArray(choices) || choices.length === 0) {
        throw new Error('The provider response did not contain any choices.');
      }
      const first = asRecord(choices[0]);
      const message = asRecord(first?.message);
      const content = message?.content;
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        const joined = content
          .map((part) => {
            const record2 = asRecord(part);
            return readString(record2?.text) ?? '';
          })
          .join('');
        if (joined) return joined;
      }
      const fallback = readString(first?.text);
      if (fallback) return fallback;
      const error = asRecord(record?.error);
      const detail = readString(error?.message) ?? readString(record?.message);
      throw new Error(detail ? `The provider returned an error: ${detail}` : 'The provider response did not contain any message content.');
    },
    buildModelsRequest(baseUrl, apiKey): HttpRequest {
      const target = withAuth(`${normaliseBaseUrl(baseUrl)}/models`, auth, apiKey);
      return {
        url: target.url,
        init: {
          method: 'GET',
          headers: {accept: 'application/json', ...target.headers},
        },
      };
    },
    parseModelsResponse(body): ModelEntry[] {
      const record = asRecord(body);
      const list = Array.isArray(body)
        ? body
        : Array.isArray(record?.data)
          ? (record?.data as unknown[])
          : Array.isArray(record?.models)
            ? (record?.models as unknown[])
            : [];
      const models: ModelEntry[] = [];
      for (const item of list) {
        const entry = asRecord(item);
        if (!entry) continue;
        const id = readString(entry.id) ?? readString(entry.name) ?? readString(entry.model);
        if (!id) continue;
        models.push({
          id,
          label: readString(entry.name) ?? readString(entry.display_name),
          contextLength:
            readNumber(entry.context_length) ??
            readNumber(entry.context_window) ??
            readNumber(entry.max_context_length) ??
            readNumber(entry.max_model_len),
        });
      }
      return models;
    },
  };
}

/** Anthropic Messages API. */
export function createAnthropicAdapter(auth: AuthStyle = 'x-api-key'): ProviderAdapter {
  return {
    id: 'anthropic',
    label: 'Anthropic',
    buildChatRequest(baseUrl, apiKey, model, messages, options): HttpRequest {
      const system = messages
        .filter((message) => message.role === 'system')
        .map((message) => message.content)
        .join('\n\n');
      const conversation = messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content}));
      const body: Record<string, unknown> = {
        model,
        max_tokens: options.maxTokens ?? 4096,
        messages: conversation,
      };
      if (system) body.system = system;
      if (typeof options.temperature === 'number') body.temperature = options.temperature;
      const target = withAuth(`${normaliseBaseUrl(baseUrl)}/messages`, auth, apiKey);
      return {
        url: target.url,
        init: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'anthropic-version': '2023-06-01',
            accept: 'application/json',
            ...target.headers,
          },
          body: JSON.stringify(body),
        },
      };
    },
    parseChatResponse(body): string {
      const record = asRecord(body);
      const content = record?.content;
      if (!Array.isArray(content)) {
        const error = asRecord(record?.error);
        const detail = readString(error?.message);
        throw new Error(detail ? `The provider returned an error: ${detail}` : 'The Anthropic response did not contain any content blocks.');
      }
      const text = content
        .map((block) => readString(asRecord(block)?.text) ?? '')
        .join('')
        .trim();
      if (!text) throw new Error('The Anthropic response was empty.');
      return text;
    },
    buildModelsRequest(baseUrl, apiKey): HttpRequest {
      const target = withAuth(`${normaliseBaseUrl(baseUrl)}/models`, auth, apiKey);
      return {
        url: target.url,
        init: {
          method: 'GET',
          headers: {'anthropic-version': '2023-06-01', accept: 'application/json', ...target.headers},
        },
      };
    },
    parseModelsResponse(body): ModelEntry[] {
      const record = asRecord(body);
      const list = Array.isArray(body) ? body : Array.isArray(record?.data) ? (record?.data as unknown[]) : [];
      const models: ModelEntry[] = [];
      for (const item of list) {
        const entry = asRecord(item);
        if (!entry) continue;
        const id = readString(entry.id) ?? readString(entry.display_name);
        if (!id) continue;
        const label = readString(entry.display_name);
        models.push(label ? {id, label} : {id});
      }
      return models;
    },
  };
}

/** Google Gemini Generative Language API. */
export function createGeminiAdapter(auth: AuthStyle = 'x-api-key'): ProviderAdapter {
  return {
    id: 'gemini',
    label: 'Google Gemini',
    buildChatRequest(baseUrl, apiKey, model, messages, options): HttpRequest {
      const system = messages
        .filter((message) => message.role === 'system')
        .map((message) => message.content)
        .join('\n\n');
      const contents = messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{text: message.content}],
        }));
      const generationConfig: Record<string, unknown> = {};
      if (typeof options.temperature === 'number') generationConfig.temperature = options.temperature;
      if (typeof options.maxTokens === 'number') generationConfig.maxOutputTokens = options.maxTokens;
      const body: Record<string, unknown> = {contents};
      if (system) body.systemInstruction = {parts: [{text: system}]};
      if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;
      const modelName = model.replace(/^models\//, '');
      const target = withAuth(
        `${normaliseBaseUrl(baseUrl)}/models/${encodeURIComponent(modelName)}:generateContent`,
        auth,
        apiKey,
        'x-goog-api-key',
      );
      return {
        url: target.url,
        init: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            ...target.headers,
          },
          body: JSON.stringify(body),
        },
      };
    },
    parseChatResponse(body): string {
      const record = asRecord(body);
      const candidates = record?.candidates;
      if (!Array.isArray(candidates) || candidates.length === 0) {
        const error = asRecord(record?.error);
        const detail = readString(error?.message);
        throw new Error(detail ? `The provider returned an error: ${detail}` : 'Gemini returned no candidates.');
      }
      const firstCandidate = asRecord(candidates[0]);
      const blockReason = readString(firstCandidate?.finishReason);
      const parts = asRecord(firstCandidate?.content)?.parts;
      if (!Array.isArray(parts)) {
        throw new Error(
          blockReason ? `Gemini returned no content (finish reason: ${blockReason}).` : 'Gemini returned no content parts.',
        );
      }
      const text = parts.map((part) => readString(asRecord(part)?.text) ?? '').join('').trim();
      if (!text) throw new Error('Gemini returned an empty response.');
      return text;
    },
    buildModelsRequest(baseUrl, apiKey): HttpRequest {
      const target = withAuth(`${normaliseBaseUrl(baseUrl)}/models`, auth, apiKey, 'x-goog-api-key');
      return {
        url: target.url,
        init: {
          method: 'GET',
          headers: {accept: 'application/json', ...target.headers},
        },
      };
    },
    parseModelsResponse(body): ModelEntry[] {
      const record = asRecord(body);
      const list = Array.isArray(body) ? body : Array.isArray(record?.models) ? (record?.models as unknown[]) : [];
      const models: ModelEntry[] = [];
      for (const item of list) {
        const entry = asRecord(item);
        if (!entry) continue;
        const rawName = readString(entry.name);
        if (!rawName) continue;
        const methods = entry.supportedGenerationMethods;
        if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
        const id = rawName.replace(/^models\//, '');
        models.push({
          id,
          label: readString(entry.displayName),
          contextLength: readNumber(entry.inputTokenLimit),
        });
      }
      return models;
    },
  };
}

export const openAiCompatibleAdapter = createOpenAiAdapter('bearer');
export const anthropicAdapter = createAnthropicAdapter('x-api-key');
export const geminiAdapter = createGeminiAdapter('x-api-key');

/** Build the adapter for an explicit wire format. */
export function adapterForStyle(style: ApiStyle, auth?: AuthStyle): ProviderAdapter {
  switch (style) {
    case 'anthropic':
      return createAnthropicAdapter(auth ?? 'x-api-key');
    case 'gemini':
      return createGeminiAdapter(auth ?? 'x-api-key');
    case 'openai':
    default:
      return createOpenAiAdapter(auth ?? 'bearer');
  }
}

/**
 * Backwards-compatible lookup by provider id. Provider ids that name a wire
 * format (`openai`, `anthropic`, `gemini`) map to that format; every other
 * provider speaks the OpenAI-compatible format.
 */
export function adapterFor(providerId: string, auth?: AuthStyle): ProviderAdapter {
  if (providerId === 'anthropic') return createAnthropicAdapter(auth ?? 'x-api-key');
  if (providerId === 'gemini') return createGeminiAdapter(auth ?? 'x-api-key');
  return createOpenAiAdapter(auth ?? 'bearer');
}
