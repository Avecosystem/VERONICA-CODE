/**
 * Which model survives a provider change.
 *
 * A model id belongs to the API that published it, so a new endpoint means the
 * old model is dropped and a new one is chosen from the catalogue of that
 * endpoint. When the endpoint stays the same — the user only comes back to
 * add the key again — the model they chose is kept: nothing about it changed.
 */

/** The parts of the settings that decide where the requests go. */
export interface ProviderTarget {
  baseUrl: string;
  apiStyle: string;
  authStyle: string;
  model: string;
}

/**
 * Did the endpoint really change?
 *
 * The provider id alone does not count: two ids can point at the same URL, and
 * the same provider can be reached through a different URL.
 */
export function endpointChanged(current: ProviderTarget, next: ProviderTarget): boolean {
  return (
    next.baseUrl !== current.baseUrl ||
    next.apiStyle !== current.apiStyle ||
    next.authStyle !== current.authStyle
  );
}

/**
 * The model that is kept after a provider switch.
 *
 * The saved model wins when the endpoint did not change, so re-adding the same
 * API never silently replaces what the user picked. A changed endpoint starts
 * from the model of the new provider.
 */
export function modelAfterSwitch(current: ProviderTarget, next: ProviderTarget): string {
  if (!endpointChanged(current, next) && current.model) return current.model;
  return next.model;
}
