/**
 * The release check.
 *
 * Veronica Code ships from GitHub, so the newest published release is the
 * newest version. The check is advisory: it never blocks the UI, never throws
 * and never touches the disk — it only answers "is a release newer than the
 * one that is running published?".
 *
 * The answer feeds two things: the welcome screen, which draws a
 * `/update to install v…` hint under the wordmark when there is one, and the
 * `/update` skill. A lookup that fails — no network, a proxy, a rate limit, a
 * body in an unexpected shape — is not an error the user has to see. It simply
 * means "no update", so a broken feed can never turn into a startup failure.
 *
 * The feed is the public GitHub releases API of the project. `VERONICA_UPDATE_FEED`
 * points the check at a mirror; it is read here and nowhere else.
 */
import {readVersion} from './version.js';

/** Where the newest release of the project is published. */
const RELEASES_URL = 'https://api.github.com/repos/Avecosystem/VERONICA-CODE/releases/latest';

/** How long the lookup may take before it is abandoned. */
const LOOKUP_TIMEOUT_MS = 8_000;

export interface UpdateStatus {
  /** The version that is running. */
  current: string;
  /** The newest published version, without a leading `v`. */
  latest: string;
  /** Whether `latest` is newer than `current`. */
  available: boolean;
}

/**
 * Whether `latest` is a newer version than `current`.
 *
 * The comparison is deliberately simple: split on `.` and compare the numeric
 * parts, so `0.2.0` is newer than `0.1.9` and `v0.2.0` compares the same as
 * `0.2.0`. Anything that cannot be read as numbers is never newer, so a stray
 * tag can never trigger an update prompt (or a downgrade loop).
 */
export function versionNewer(latest: string, current: string): boolean {
  const parse = (value: string): number[] | null => {
    const parts = value.trim().replace(/^v/i, '').split('.');
    if (parts.length === 0) return null;
    const numbers: number[] = [];
    for (const part of parts) {
      if (!/^\d+$/.test(part)) return null;
      numbers.push(Number(part));
    }
    return numbers;
  };
  const left = parse(latest);
  const right = parse(current);
  if (!left || !right) return false;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}

/** The feed the check asks, honouring the mirror override. */
export function updateFeedUrl(): string {
  const override = process.env.VERONICA_UPDATE_FEED?.trim();
  return override || RELEASES_URL;
}

/**
 * Ask the feed for the newest version.
 *
 * `options.current` overrides the running version and `options.url` overrides
 * the feed — both are for the tests. Every failure resolves to `null`.
 */
export async function checkForUpdate(
  options: {current?: string; url?: string; timeoutMs?: number; signal?: AbortSignal} = {},
): Promise<UpdateStatus | null> {
  const current = (options.current ?? readVersion()).trim();
  const url = options.url ?? updateFeedUrl();
  const timeoutMs = options.timeoutMs ?? LOOKUP_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, {once: true});

  try {
    const response = await fetch(url, {
      headers: {accept: 'application/json', 'user-agent': `veronica-code/${current}`},
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {tag_name?: unknown; name?: unknown};
    const raw = typeof body.tag_name === 'string' ? body.tag_name : body.name;
    const latest = typeof raw === 'string' ? raw.trim().replace(/^v/i, '') : '';
    if (!latest) return null;
    return {current, latest, available: versionNewer(latest, current)};
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
