/**
 * Turn any thrown value into a sentence a client can read on screen.
 *
 * Database, network and runtime errors carry SQL, parameters (including user
 * ids) and stack details. Those go to the server log, never to the page.
 * Safe to import from both server and client code.
 */

export type FriendlyErrorContext =
  | "generic"
  | "save"
  | "install-source"
  | "sync"
  | "portal";

const DEFAULT_MESSAGES: Record<FriendlyErrorContext, string> = {
  generic: "Something went wrong. Please try again.",
  save: "We couldn't save that just now. Please try again in a moment.",
  "install-source":
    "We couldn't add this source just now. Please try again in a moment.",
  sync: "This source couldn't be synced just now. We'll try again on the next sync.",
  portal:
    "The portal didn't respond properly. It may be busy or down — we'll try again on the next sync.",
};

/** Messages that read like SQL, stack traces, or low-level runtime output. */
const TECHNICAL_PATTERNS: RegExp[] = [
  /failed query/i,
  /\binsert into\b/i,
  /\bselect\b[\s\S]+\bfrom\b/i,
  /\bupdate\b\s+"?\w+"?\s+set\b/i,
  /\bdelete from\b/i,
  /\bparams:/i,
  /\$\d+/,
  /violates .* constraint/i,
  /duplicate key/i,
  /\bconstraint\b/i,
  /\brelation "\w+"/i,
  /\bcolumn "\w+"/i,
  /syntax error at/i,
  /\bE(CONN(RESET|REFUSED|ABORTED)|NOTFOUND|TIMEDOUT|AI_AGAIN|PIPE)\b/,
  /\bUND_ERR_/,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError)\b/,
  /cannot read propert/i,
  /is not a function/i,
  /undefined is not/i,
  /\bat .+\(.+:\d+:\d+\)/,
  /neondb|postgres(ql)?:\/\//i,
  /<\/?(html|body|head)\b/i,
  /unexpected token|is not valid JSON|JSON\.parse/i,
];

export function isTechnicalMessage(message: string): boolean {
  const text = message.trim();
  if (!text) return true;
  if (text.length > 240) return true;
  return TECHNICAL_PATTERNS.some((pattern) => pattern.test(text));
}

type ErrorLike = {
  message?: unknown;
  code?: unknown;
  name?: unknown;
  cause?: unknown;
};

/** Postgres SQLSTATE or Node error code from the error or anything it wraps. */
export function findErrorCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    const candidate = current as ErrorLike;
    if (typeof candidate.code === "string" && candidate.code) {
      return candidate.code;
    }
    current = candidate.cause;
  }
  return null;
}

function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const message = (error as ErrorLike).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function looksLikeNetworkFailure(error: unknown, message: string): boolean {
  const code = findErrorCode(error) ?? "";
  if (
    /^(E(CONN(RESET|REFUSED|ABORTED)|NOTFOUND|TIMEDOUT|AI_AGAIN|PIPE)|UND_ERR_.*)$/.test(
      code,
    )
  ) {
    return true;
  }
  const name = (error as ErrorLike | null)?.name;
  if (name === "AbortError" || name === "TimeoutError") return true;
  return /fetch failed|failed to fetch|load failed|networkerror|network|timed? ?out|socket hang up|aborted/i.test(
    message,
  );
}

function looksLikeDatabaseFailure(error: unknown, message: string): boolean {
  const code = findErrorCode(error);
  if (code && /^[0-9A-Z]{5}$/.test(code)) return true;
  return /failed query|neondb|postgres/i.test(message);
}

export function friendlyErrorMessage(
  error: unknown,
  context: FriendlyErrorContext = "generic",
): string {
  const message = messageOf(error).trim();
  const code = findErrorCode(error);

  if (code === "23505") {
    return context === "install-source"
      ? "This source is already set up in your workspace. Refresh the page to see it."
      : "That already exists in your workspace.";
  }
  if (code === "23503") {
    return "Something this depends on was removed. Refresh the page and try again.";
  }
  if (code === "57014" || code === "40001" || code === "40P01") {
    return "The database was busy. Please try again in a moment.";
  }

  if (looksLikeDatabaseFailure(error, message)) {
    return context === "sync" || context === "portal"
      ? "We fetched the notices but couldn't save them just now. We'll retry on the next sync."
      : DEFAULT_MESSAGES[context === "generic" ? "save" : context];
  }

  if (looksLikeNetworkFailure(error, message)) {
    return context === "sync" || context === "portal" || context === "install-source"
      ? DEFAULT_MESSAGES.portal
      : "We couldn't reach the server. Check your connection and try again.";
  }

  if (/^HTTP \d{3}\b/.test(message) || /\bstatus (code )?\d{3}\b/i.test(message)) {
    return DEFAULT_MESSAGES.portal;
  }

  if (message && !isTechnicalMessage(message)) return message;

  return DEFAULT_MESSAGES[context];
}

/** Log the full error server-side with a scope tag so it can be traced. */
export function logServerError(scope: string, error: unknown): void {
  console.error(`[${scope}]`, error);
}

/**
 * For API responses: log the full error, return something readable.
 * Plain messages we wrote ourselves ("Source not found") pass through.
 */
export function publicErrorMessage(error: unknown, fallback: string): string {
  logServerError(fallback, error);
  const friendly = friendlyErrorMessage(error, "generic");
  return friendly === DEFAULT_MESSAGES.generic
    ? `${fallback.replace(/\.$/, "")}. Please try again.`
    : friendly;
}
