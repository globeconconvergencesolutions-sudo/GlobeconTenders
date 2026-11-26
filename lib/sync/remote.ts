const TIMEOUT_MS = 12_000;

/**
 * One honest bot identity for every portal. Some portals (AfDB) block
 * fake-browser user agents but allow declared crawlers.
 */
export const SYNC_USER_AGENT =
  "Mozilla/5.0 (compatible; GlobeTenderWatch/2.0; +https://gcstenders.globeconcs.com)";

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const named = error as { name?: string; message?: string; cause?: unknown };
  if (named.name === "TimeoutError" || named.name === "AbortError") return true;
  if (
    typeof named.message === "string" &&
    /aborted due to timeout|the operation was aborted/i.test(named.message)
  ) {
    return true;
  }
  return isTimeoutError(named.cause);
}

/** Always hit the portal. A cached 403 or 429 would make every later sync the same day fail the same way. */
export async function fetchRemote(
  url: string,
  init: RequestInit = {},
  options: { timeoutMs?: number } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) headers.set("User-Agent", SYNC_USER_AGENT);
  try {
    return await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new Error(
        "The source did not respond in time. Wait a few minutes and sync again.",
      );
    }
    throw error;
  }
}

export function portalStatusError(portal: string, status: number): Error {
  if (status === 429) {
    return new Error(
      `${portal} asked us to slow down. Wait a few minutes before syncing again.`,
    );
  }
  if (status === 403) {
    return new Error(
      `${portal} refused the automated read. Notices already saved stay in the list.`,
    );
  }
  if (status >= 500) {
    return new Error(
      `${portal} is having problems right now (error ${status}). We'll try again on the next sync.`,
    );
  }
  if (status === 404) {
    return new Error(
      `${portal} moved or removed this page. Check the source link in your sidebar.`,
    );
  }
  return new Error(
    `${portal} didn't accept the request (error ${status}). We'll try again on the next sync.`,
  );
}
