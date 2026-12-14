/**
 * Endpoint trust policy.
 *
 * The API credential is only ever sent to a host the user knows about:
 * - the built-in providers are trusted by default;
 * - loopback endpoints are trusted (local models such as Ollama);
 * - any other host must be acknowledged explicitly with `--allow-host <host>`,
 *   the `VERONICA_ALLOW_HOST` environment variable or the saved configuration.
 *
 * Plain HTTP is refused for everything except loopback.
 */

export const BUILTIN_TRUSTED_HOSTS = [
  'api.openai.com',
  'openrouter.ai',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'api.deepseek.com',
  'api.groq.com',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.mistral.ai',
  'api.cohere.ai',
  'api.x.ai',
  'api.cerebras.ai',
  'api.siliconflow.cn',
  'router.huggingface.co',
  'models.github.ai',
  'api.perplexity.ai',
  'integrate.api.nvidia.com',
  'api-inference.huggingface.co',
  'llm.chutes.ai',
  'api.sambanova.ai',
  'api.deepinfra.com',
  'api.moonshot.ai',
  'open.bigmodel.cn',
  'api.studio.nebius.ai',
  'api.minimax.io',
];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

export interface EndpointCheck {
  ok: boolean;
  host: string;
  reason?: string;
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

export function hostOf(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Validate the endpoint before a credential is attached to a request. */
export function validateEndpoint(baseUrl: string, allowedHosts: string[] = []): EndpointCheck {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return {ok: false, host: '', reason: 'The base URL is not a valid URL.'};
  }

  const host = url.hostname.toLowerCase();
  const protocol = url.protocol.toLowerCase();

  if (protocol === 'http:' && !isLoopbackHost(host)) {
    return {
      ok: false,
      host,
      reason: `Plain HTTP is refused for "${host}". Use HTTPS, or point the endpoint at a loopback address for a local model.`,
    };
  }

  if (protocol !== 'http:' && protocol !== 'https:') {
    return {ok: false, host, reason: `Unsupported URL scheme "${url.protocol}".`};
  }

  const allowed = allowedHosts.map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  const trusted = BUILTIN_TRUSTED_HOSTS.includes(host) || isLoopbackHost(host) || allowed.includes(host);

  if (!trusted) {
    return {
      ok: false,
      host,
      reason: `Refusing to send the API credential to "${host}". Acknowledge the host once with --allow-host ${host} (or VERONICA_ALLOW_HOST=${host}).`,
    };
  }

  return {ok: true, host};
}
