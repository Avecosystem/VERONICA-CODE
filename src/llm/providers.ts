/**
 * Provider adapters.
 *
 * Every adapter is a pure translation layer: build the HTTP request, parse the
 * HTTP response. Retry, timeout and error handling live in the client so all
 * providers behave exactly the same way.
 */
import type {ChatMessage, HttpRequest, ModelEntry, ProviderAdapter} from './types.js';

function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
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

/** OpenAI-compatible chat-completions format (OpenAI, OpenRouter, Groq, Ollama, LM Studio, vLLM…). */
export const openAiCompatibleAdapter: ProviderAdapter = {
  id: 'openai-compatible',
  label: 'OpenAI-compatible',
  buildChatRequest(baseUrl, apiKey, model, messages, options): HttpRequest {
    const body: Record<string, unknown> = {model, messages};
    if (typeof options.temperature === 'number') body.temperature = options.temperature;
    if (typeof options.maxTokens === 'number') body.max_tokens = options.maxTokens;
    return {
      url: `${trimSlash(baseUrl)}/chat/completions`,
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
          accept: 'application/json',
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
    throw new Error('The provider response did not contain any message content.');
  },
  buildModelsRequest(baseUrl, apiKey): HttpRequest {
    return {
      url: `${trimSlash(baseUrl)}/models`,
      init: {
        method: 'GET',
        headers: {authorization: `Bearer ${apiKey}`, accept: 'application/json'},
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
      const id = readString(entry.id) ?? readString(entry.name) ?? readString(entry.model);
      if (!id) continue;
      models.push({
        id,
        label: readString(entry.name) ?? readString(entry.display_name),
        contextLength: readNumber(entry.context_length) ?? readNumber(entry.context_window) ?? readNumber(entry.max_context_length),
      });
    }
    return models;
  },
};

/** Anthropic Messages API. */
export const anthropicAdapter: ProviderAdapter = {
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
    return {
      url: `${trimSlash(baseUrl)}/messages`,
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
      },
    };
  },
  parseChatResponse(body): string {
    const record = asRecord(body);
    const content = record?.content;
    if (!Array.isArray(content)) throw new Error('The Anthropic response did not contain any content blocks.');
    const text = content
      .map((block) => readString(asRecord(block)?.text) ?? '')
      .join('')
      .trim();
    if (!text) throw new Error('The Anthropic response was empty.');
    return text;
  },
  buildModelsRequest(baseUrl, apiKey): HttpRequest {
    return {
      url: `${trimSlash(baseUrl)}/models`,
      init: {
        method: 'GET',
        headers: {'x-api-key': apiKey, 'anthropic-version': '2023-06-01', accept: 'application/json'},
      },
    };
  },
  parseModelsResponse(body): ModelEntry[] {
    const record = asRecord(body);
    const list = Array.isArray(record?.data) ? (record?.data as unknown[]) : [];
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

/** Google Gemini Generative Language API. */
export const geminiAdapter: ProviderAdapter = {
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
    return {
      url: `${trimSlash(baseUrl)}/models/${encodeURIComponent(modelName)}:generateContent`,
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
          accept: 'application/json',
        },
        body: JSON.stringify(body),
      },
    };
  },
  parseChatResponse(body): string {
    const record = asRecord(body);
    const candidates = record?.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) {
      const first = Array.isArray(candidates) ? asRecord(candidates[0]) : null;
      const blockReason = readString(first?.finishReason);
      throw new Error(
        blockReason
          ? `Gemini returned no content (finish reason: ${blockReason}).`
          : 'Gemini returned no candidates.',
      );
    }
    const firstCandidate = asRecord(candidates[0]);
    const parts = asRecord(firstCandidate?.content)?.parts;
    if (!Array.isArray(parts)) throw new Error('Gemini returned no content parts.');
    const text = parts.map((part) => readString(asRecord(part)?.text) ?? '').join('').trim();
    if (!text) throw new Error('Gemini returned an empty response.');
    return text;
  },
  buildModelsRequest(baseUrl, apiKey): HttpRequest {
    return {
      url: `${trimSlash(baseUrl)}/models`,
      init: {
        method: 'GET',
        headers: {'x-goog-api-key': apiKey, accept: 'application/json'},
      },
    };
  },
  parseModelsResponse(body): ModelEntry[] {
    const record = asRecord(body);
    const list = Array.isArray(record?.models) ? (record?.models as unknown[]) : [];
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

const ADAPTERS: Record<string, ProviderAdapter> = {
  openrouter: openAiCompatibleAdapter,
  openai: openAiCompatibleAdapter,
  custom: openAiCompatibleAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
};

export function adapterFor(providerId: string): ProviderAdapter {
  return ADAPTERS[providerId] ?? openAiCompatibleAdapter;
}
