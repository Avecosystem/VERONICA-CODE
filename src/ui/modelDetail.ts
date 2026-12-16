/**
 * What the provider says about the model.
 *
 * A model catalogue carries more than an id: OpenRouter and the other
 * providers describe their models ("fastest", "default", a context window).
 * The interface shows whatever the provider actually publishes and nothing at
 * all when it publishes nothing — a made-up description would be a lie.
 */
import type {ModelEntry} from '../llm/types.js';

/**
 * The note under the model, or an empty string.
 *
 * The label is skipped when it only repeats the id, and the context length is
 * only shown when the provider published one.
 */
export function modelDetail(models: readonly ModelEntry[], id: string): string {
  const wanted = (id ?? '').trim();
  if (!wanted) return '';
  const entry = models.find((model) => model.id === wanted);
  if (!entry) return '';

  const parts: string[] = [];
  const label = (entry.label ?? '').trim();
  if (label && label !== wanted && label !== entry.id) parts.push(label);
  const context = entry.contextLength;
  if (typeof context === 'number' && context > 0) {
    parts.push(`${Math.max(1, Math.round(context / 1024))}k ctx`);
  }
  return parts.join(' · ');
}
