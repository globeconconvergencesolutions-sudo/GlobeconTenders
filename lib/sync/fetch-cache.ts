/**
 * Share portal fetches across orgs.
 *
 * Every org that installs "World Bank" syncs the same public feed. Without
 * sharing, a cron run over 20 orgs fetches it 20 times, which is slow and
 * trips rate limits (Kenya PPIP allows 60 requests a minute per server;
 * one PPIP sync uses about five). Results are kept in memory for five
 * minutes and concurrent callers share one in-flight request.
 *
 * Only successful fetches are cached. Failures are retried on the next call.
 * Matching, scoring and saving still run per org: only the raw notices are
 * shared, and they are public data.
 */

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 50;

type Entry<T> = { value: T; expiresAt: number };

const settled = new Map<string, Entry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

export async function sharedFetch<T>(
  key: string,
  load: () => Promise<T>,
  ttlMs = DEFAULT_TTL_MS,
): Promise<T> {
  const now = Date.now();
  const hit = settled.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;
  if (hit) settled.delete(key);

  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;

  const request = load()
    .then((value) => {
      if (settled.size >= MAX_ENTRIES) {
        const oldest = settled.keys().next().value;
        if (oldest !== undefined) settled.delete(oldest);
      }
      settled.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, request);
  return request;
}

/** For tests and manual refreshes. */
export function clearSharedFetchCache(): void {
  settled.clear();
  inFlight.clear();
}
