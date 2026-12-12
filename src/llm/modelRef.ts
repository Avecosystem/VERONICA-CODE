/**
 * Model references.
 *
 * A model id can be a plain name (`gpt-4o-mini`) or a namespaced one
 * (`openai/gpt-4o-mini`). Splitting the two apart lets the UI show the
 * short name while the full id is what gets sent to the API.
 *
 * Adapted from opencode — `packages/tui/src/util/model.ts` (MIT).
 * Copyright (c) 2025 opencode. See THIRD_PARTY_NOTICES.md.
 */

export interface ModelRef {
  /** The vendor or provider part, e.g. "openai". Empty for a plain id. */
  providerID: string;
  /** The model part, e.g. "gpt-4o-mini". */
  modelID: string;
}

/**
 * Split `vendor/model` into its two parts.
 *
 * A plain id without a slash is a model without a vendor.
 */
export function parseModelRef(value: string): ModelRef {
  const index = value.indexOf('/');
  if (index === -1) return {providerID: '', modelID: value};
  return {providerID: value.slice(0, index), modelID: value.slice(index + 1)};
}

/** Put the two parts back together. */
export function formatModelRef(ref: ModelRef): string {
  return ref.providerID ? `${ref.providerID}/${ref.modelID}` : ref.modelID;
}

/**
 * The short name of a model, without its vendor prefix.
 *
 * `openai/gpt-4o-mini` → `gpt-4o-mini`
 */
export function modelDisplayName(id: string): string {
  const ref = parseModelRef(id);
  return ref.modelID || id;
}

/**
 * The vendor of a model, without its name.
 *
 * `openai/gpt-4o-mini` → `openai`
 */
export function modelVendorName(id: string): string {
  return parseModelRef(id).providerID;
}
