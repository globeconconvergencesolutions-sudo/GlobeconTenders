/** GlobeTender Cloud — platform & domain configuration */
export const PLATFORM_PRODUCT_NAME = "GlobeTender Cloud";

/** Production workspace host (custom domain on Netlify) */
export const PLATFORM_WORKSPACE_HOST = "gcstenders.globeconcs.com";

/** Production site's default Netlify address (also serves the app). */
export const PLATFORM_STAGING_HOST =
  process.env.PLATFORM_STAGING_HOST ?? "gcstenders.netlify.app";

/** Default tenant when visiting apex workspace host (no org subdomain) */
export const DEFAULT_ORG_SLUG = "globecon";

/** Query param used on /login to select workspace in single-URL mode */
export const WORKSPACE_LOGIN_PARAM = "workspace";

/** Hosts that serve the workspace app (not marketing/platform-only) */
export const WORKSPACE_HOSTS = [
  PLATFORM_WORKSPACE_HOST,
  PLATFORM_STAGING_HOST,
  "localhost",
  "127.0.0.1",
] as const;

function trimUrl(value: string | undefined): string | null {
  const trimmed = value?.trim().replace(/\/$/, "");
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

/**
 * Public URL of this deployment, for links in emails, redirects and API
 * responses (server side).
 *
 * 1. APP_URL — set it to https://gcstenders.globeconcs.com in production.
 * 2. URL — Netlify sets this to the site's primary domain automatically.
 * 3. The production custom domain.
 *
 * Never localhost in a deployed build. In the browser, prefer
 * `window.location.origin` (see useAppOrigin) because APP_URL isn't
 * available to client code.
 */
export function getPlatformAppUrl(): string {
  return (
    trimUrl(process.env.APP_URL) ??
    trimUrl(process.env.URL) ??
    `https://${PLATFORM_WORKSPACE_HOST}`
  );
}

export function getAppUrlHost(): string | null {
  const configured = trimUrl(process.env.APP_URL) ?? trimUrl(process.env.URL);
  if (!configured) return null;
  return new URL(configured).hostname.toLowerCase();
}

/**
 * Host label for signup/login copy. Server: the configured public URL.
 * Client components should use `useAppOrigin()` so the label matches the
 * address the visitor is actually on.
 */
export function getWorkspaceHostLabel(): string {
  return new URL(getPlatformAppUrl()).host;
}

/**
 * Every origin this deployment may be reached on, for auth trust lists.
 * Includes Netlify's own URLs and any extra hosts in PLATFORM_APEX_HOSTS
 * (comma-separated).
 */
export function getKnownAppOrigins(): string[] {
  const origins = new Set<string>();
  const add = (value: string | undefined) => {
    const origin = trimUrl(value);
    if (origin) origins.add(origin);
  };
  add(process.env.APP_URL);
  add(process.env.BETTER_AUTH_URL);
  add(process.env.AUTH_URL);
  add(process.env.URL);
  add(process.env.DEPLOY_PRIME_URL);
  add(`https://${PLATFORM_WORKSPACE_HOST}`);
  add(`https://${PLATFORM_STAGING_HOST}`);
  for (const host of (process.env.PLATFORM_APEX_HOSTS ?? "").split(",")) {
    const value = host.trim();
    if (!value) continue;
    add(/^https?:\/\//.test(value) ? value : `https://${value}`);
  }
  return [...origins];
}
