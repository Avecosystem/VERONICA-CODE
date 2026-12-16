/**
 * Choosing a model for the user.
 *
 * The user should not have to know the id of a model to get started: when the
 * key is added, the catalogue is fetched and a sensible default is picked
 * automatically. They can still change it at any time with `/models` + `/use`
 * or `/model <id>`.
 */
import type {ModelEntry} from './types.js';

/**
 * Ids that are cheap, fast and good enough for coding work. The order is the
 * preference order — the first match wins.
 */
const PREFERRED_MODEL_PATTERNS = [
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gpt-4o',
  'claude-3-5-haiku',
  'claude-3.5-haiku',
  'claude-sonnet-4',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'llama-3.1-8b',
  'llama-3.2-3b',
  'mistral-small',
  'deepseek-chat',
  'qwen2.5-coder',
  'qwen/qwen2.5-coder',
];

export interface PickModelOptions {
  /** The provider the catalogue came from. */
  provider?: string;
  /** The model that is configured right now. */
  current?: string;
}

/**
 * Search the catalogue.
 *
 * The query is matched against the full id and the label, so both
 * `gpt-4o` and `openai/gpt-4o` find the same model.
 */
export function filterModels(models: readonly ModelEntry[], query: string): ModelEntry[] {
  const value = query.trim().toLowerCase();
  if (!value) return [...models];
  return models.filter(
    (model) =>
      model.id.toLowerCase().includes(value) ||
      (model.label ?? '').toLowerCase().includes(value),
  );
}

/**
 * Pick the model that should be used by default.
 *
 * The order is:
 *  1. the model that is already configured, if the provider still offers it,
 *  2. the first well-known coding model in the catalogue,
 *  3. a model that publishes a context window,
 *  4. the first model of the catalogue.
 *
 * Returns `null` for an empty catalogue.
 */
export function pickDefaultModel(
  models: readonly ModelEntry[],
  options: PickModelOptions = {},
): string | null {
  if (models.length === 0) return null;

  const current = options.current?.trim();
  if (current && models.some((model) => model.id === current)) return current;

  const ids = models.map((model) => model.id.toLowerCase());
  for (const pattern of PREFERRED_MODEL_PATTERNS) {
    const index = ids.findIndex((id) => id.includes(pattern));
    if (index >= 0) {
      const picked = models[index];
      if (picked) return picked.id;
    }
  }

  const withContext = models.find((model) => (model.contextLength ?? 0) > 0);
  if (withContext) return withContext.id;

  return models[0]?.id ?? null;
}
