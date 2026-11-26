const TIMEOUT_MS = 15_000;

/**
 * One honest bot identity for every portal. Some portals (AfDB) block
 * fake-browser user agents but allow declared crawlers.
 */
export const SYNC_USER_AGENT =
  "Mozilla/5.0 (compatible; GlobeTenderWatch/2.0; +https://gcstenders.globeconcs.com)";

/** Why a portal read failed, so the sync can react (pause, fall back, retry). */
export type PortalErrorKind =
  | "rate_limited"
  | "blocked"
  | "unavailable"
  | "timeout"
  | "not_found"
  | "empty";

/** Default pause after a 429 when the portal doesn't say how long. */
export const DEFAULT_RATE_LIMIT_PAUSE_MS = 10 * 60 * 1000;
/** Longest pause we'll honour, in case a portal sends a silly reset time. */
const MAX_PAUSE_MS = 60 * 60 * 1000;

export class PortalError extends Error {
  readonly kind: PortalErrorKind;
  readonly portal: string;
  readonly status?: number;
  /** When the portal says we may try again (rate limits). */
  readonly retryAt?: Date;

  constructor(input: {
    kind: PortalErrorKind;
    portal: string;
    message: string;
    status?: number;
    retryAt?: Date;
  }) {
    super(input.message);
    this.name = "PortalError";
    this.kind = input.kind;
    this.portal = input.portal;
    this.status = input.status;
    this.retryAt = input.retryAt;
  }
}

export function isPortalError(error: unknown): error is PortalError {
  return error instanceof PortalError;
}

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetch a portal page. Always hits the network (a cached 403 or 429 would
 * repeat itself). Retries once after a short wait on network errors and
 * 502/503/504, which are usually momentary. Never retries 403 or 429:
 * retrying a block or a rate limit only makes it worse.
 */
export async function fetchRemote(
  url: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; portal?: string; retries?: number } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) headers.set("User-Agent", SYNC_USER_AGENT);
  const retries = options.retries ?? 1;
  const portal = options.portal ?? "The source";

  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
      });
      if (
        attempt < retries &&
        (response.status === 502 || response.status === 503 || response.status === 504)
      ) {
        await sleep(1500);
        continue;
      }
      return response;
    } catch (error) {
      if (attempt < retries) {
        await sleep(1500);
        continue;
      }
      if (isTimeoutError(error)) {
        throw new PortalError({
          kind: "timeout",
          portal,
          message: `${portal} didn't respond in time. We'll try again on the next sync.`,
        });
      }
      throw new PortalError({
        kind: "unavailable",
        portal,
        message: `We couldn't reach ${portal}. It may be down — we'll try again on the next sync.`,
      });
    }
  }
}

/** When a rate-limited response says we may come back. */
export function retryAtFromResponse(response: Response, now = Date.now()): Date {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return new Date(now + Math.min(seconds * 1000, MAX_PAUSE_MS));
    }
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) {
      return new Date(Math.min(Math.max(date, now), now + MAX_PAUSE_MS));
    }
  }
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  if (Number.isFinite(reset) && reset > 0) {
    // Either an epoch timestamp (seconds) or seconds-from-now.
    const resetMs = reset > 1_000_000_000 ? reset * 1000 : now + reset * 1000;
    if (resetMs > now) return new Date(Math.min(resetMs, now + MAX_PAUSE_MS));
  }
  return new Date(now + DEFAULT_RATE_LIMIT_PAUSE_MS);
}

export function portalStatusError(
  portal: string,
  status: number,
  response?: Response,
): PortalError {
  if (status === 429) {
    return new PortalError({
      kind: "rate_limited",
      portal,
      status,
      retryAt: response ? retryAtFromResponse(response) : undefined,
      message: `${portal} asked us to slow down.`,
    });
  }
  if (status === 403 || status === 401) {
    return new PortalError({
      kind: "blocked",
      portal,
      status,
      message: `${portal} refused the automated read.`,
    });
  }
  if (status === 404 || status === 410) {
    return new PortalError({
      kind: "not_found",
      portal,
      status,
      message: `${portal} moved or removed this page.`,
    });
  }
  return new PortalError({
    kind: "unavailable",
    portal,
    status,
    message:
      status >= 500
        ? `${portal} is having problems right now (error ${status}).`
        : `${portal} didn't accept the request (error ${status}).`,
  });
}
