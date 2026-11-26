import { sql, type SQL } from "drizzle-orm";

import { logServerError } from "@/lib/api/friendly-error";
import { getDb } from "@/lib/db";
import { sharedFetch } from "@/lib/sync/fetch-cache";
import { formatPortalTime } from "@/lib/sync/portal-time";
import {
  DEFAULT_RATE_LIMIT_PAUSE_MS,
  isPortalError,
  PortalError,
} from "@/lib/sync/remote";
import type { AdapterItems, SyncTenderItem } from "@/lib/sync/types";

/**
 * Shared memory of every public portal, across orgs and server instances.
 *
 * - One fetch serves every org for `ttlMs` (no duplicate requests).
 * - When a portal rate-limits us we remember until when, and nobody calls
 *   it again before then.
 * - When a portal is blocked, down or paused, we fall back to the last good
 *   result (up to MAX_SNAPSHOT_AGE_MS old) and say so as a warning, so a
 *   portal hiccup never empties anyone's list.
 *
 * Stored in `portal_snapshots`, created on first use. If the table can't be
 * used, the in-memory cache still works and syncs carry on.
 */

const MAX_SNAPSHOT_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** After a block (403) wait a little before trying that portal again. */
const BLOCK_PAUSE_MS = 15 * 60 * 1000;

export type PortalFetchOutcome = {
  items: SyncTenderItem[];
  /** Served from the shared snapshot instead of a live read. */
  fromSnapshot: boolean;
  fetchedAt: Date;
  /** Something the user should know, though the sync still worked. */
  warning?: string;
};

type SnapshotRow = {
  items: Array<Omit<SyncTenderItem, "deadline"> & { deadline: string }>;
  fetched_at: string | Date | null;
  cooldown_until: string | Date | null;
};

/** Anything that can run a drizzle `sql` query (Neon in the app, PGlite in tests). */
export type SqlExecutor = { execute: (query: SQL) => Promise<unknown> };

let executorOverride: SqlExecutor | null = null;

/** Tests only: run the cache against another database. */
export function setPortalCacheExecutor(executor: SqlExecutor | null): void {
  executorOverride = executor;
  tableReady = null;
}

function executor(): SqlExecutor | null {
  return executorOverride ?? (getDb() as SqlExecutor | null);
}

function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] })?.rows ?? []) as T[];
}

let tableReady: Promise<boolean> | null = null;

function ensureTable(): Promise<boolean> {
  if (tableReady) return tableReady;
  const db = executor();
  if (!db) return Promise.resolve(false);
  tableReady = db
    .execute(
      sql`CREATE TABLE IF NOT EXISTS "portal_snapshots" (
        "key" text PRIMARY KEY NOT NULL,
        "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "fetched_at" timestamptz,
        "cooldown_until" timestamptz,
        "last_error" text,
        "updated_at" timestamptz DEFAULT now() NOT NULL
      )`,
    )
    .then(() => true)
    .catch((error) => {
      logServerError("portal-cache.ensure-table", error);
      tableReady = null; // try again later
      return false;
    });
  return tableReady;
}

async function readSnapshot(key: string): Promise<SnapshotRow | null> {
  if (!(await ensureTable())) return null;
  const db = executor();
  if (!db) return null;
  try {
    const result = await db.execute(
      sql`SELECT "items", "fetched_at", "cooldown_until" FROM "portal_snapshots" WHERE "key" = ${key} LIMIT 1`,
    );
    return rowsOf<SnapshotRow>(result)[0] ?? null;
  } catch (error) {
    logServerError("portal-cache.read", error);
    return null;
  }
}

async function writeSnapshot(
  key: string,
  patch: {
    items?: SyncTenderItem[];
    fetchedAt?: Date;
    cooldownUntil?: Date | null;
    lastError?: string | null;
  },
): Promise<void> {
  if (!(await ensureTable())) return;
  const db = executor();
  if (!db) return;
  const items = patch.items ? JSON.stringify(patch.items) : null;
  const fetchedAt = patch.fetchedAt?.toISOString() ?? null;
  const cooldown =
    patch.cooldownUntil === undefined ? undefined : patch.cooldownUntil?.toISOString() ?? null;
  try {
    await db.execute(sql`
      INSERT INTO "portal_snapshots" ("key", "items", "fetched_at", "cooldown_until", "last_error", "updated_at")
      VALUES (
        ${key},
        coalesce(${items}::jsonb, '[]'::jsonb),
        ${fetchedAt}::timestamptz,
        ${cooldown ?? null}::timestamptz,
        ${patch.lastError ?? null},
        now()
      )
      ON CONFLICT ("key") DO UPDATE SET
        "items" = CASE WHEN ${items}::jsonb IS NULL THEN "portal_snapshots"."items" ELSE ${items}::jsonb END,
        "fetched_at" = coalesce(${fetchedAt}::timestamptz, "portal_snapshots"."fetched_at"),
        "cooldown_until" = CASE WHEN ${cooldown === undefined} THEN "portal_snapshots"."cooldown_until" ELSE ${cooldown ?? null}::timestamptz END,
        "last_error" = ${patch.lastError ?? null},
        "updated_at" = now()
    `);
  } catch (error) {
    logServerError("portal-cache.write", error);
  }
}

function revive(row: SnapshotRow): SyncTenderItem[] {
  return (row.items ?? []).map((item) => ({
    ...item,
    deadline: new Date(item.deadline),
  }));
}

function asDate(value: string | Date | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export { formatPortalTime };

function snapshotUsable(row: SnapshotRow | null, now: number): row is SnapshotRow {
  const fetchedAt = asDate(row?.fetched_at ?? null);
  return Boolean(
    row && fetchedAt && now - fetchedAt.getTime() <= MAX_SNAPSHOT_AGE_MS && row.items?.length,
  );
}

function pausedMessage(portal: string, until: Date): string {
  return `${portal} asked us to pause until ${formatPortalTime(until)}. We'll fetch it again after that.`;
}

/**
 * Read a portal through the shared memory. `load` does the real fetch.
 */
export async function fetchPortalItems(input: {
  key: string;
  portal: string;
  ttlMs: number;
  load: () => Promise<SyncTenderItem[]>;
}): Promise<PortalFetchOutcome> {
  // One in-flight read per portal per server instance.
  return sharedFetch(
    `portal:${input.key}`,
    () => readThrough(input),
    // The in-memory layer only dedupes bursts; freshness is the DB's job.
    30 * 1000,
  );
}

async function readThrough(input: {
  key: string;
  portal: string;
  ttlMs: number;
  load: () => Promise<SyncTenderItem[]>;
}): Promise<PortalFetchOutcome> {
  const now = Date.now();
  const row = await readSnapshot(input.key);
  const fetchedAt = asDate(row?.fetched_at ?? null);
  const cooldown = asDate(row?.cooldown_until ?? null);

  // Fresh enough: someone (any org) read this portal moments ago.
  if (row && fetchedAt && now - fetchedAt.getTime() < input.ttlMs && row.items?.length) {
    return { items: revive(row), fromSnapshot: true, fetchedAt };
  }

  // The portal told us to wait. Don't call it; use what we have.
  if (cooldown && cooldown.getTime() > now) {
    if (snapshotUsable(row, now)) {
      return {
        items: revive(row),
        fromSnapshot: true,
        fetchedAt: fetchedAt!,
        warning: `${pausedMessage(input.portal, cooldown)} Using notices fetched at ${formatPortalTime(fetchedAt!)}.`,
      };
    }
    throw new PortalError({
      kind: "rate_limited",
      portal: input.portal,
      retryAt: cooldown,
      message: pausedMessage(input.portal, cooldown),
    });
  }

  try {
    const items = (await input.load()) as AdapterItems;
    const partial = items.partial;
    await writeSnapshot(input.key, {
      items,
      fetchedAt: new Date(),
      cooldownUntil: partial?.retryAt ?? null,
      lastError: partial?.message ?? null,
    });
    return {
      items,
      fromSnapshot: false,
      fetchedAt: new Date(),
      warning: partial?.message,
    };
  } catch (error) {
    if (!isPortalError(error)) throw error;

    const pauseUntil =
      error.kind === "rate_limited"
        ? error.retryAt ?? new Date(now + DEFAULT_RATE_LIMIT_PAUSE_MS)
        : error.kind === "blocked"
          ? new Date(now + BLOCK_PAUSE_MS)
          : null;
    await writeSnapshot(input.key, {
      cooldownUntil: pauseUntil,
      lastError: error.message,
    });

    const reason =
      error.kind === "rate_limited" && pauseUntil
        ? pausedMessage(input.portal, pauseUntil)
        : error.message;

    if (snapshotUsable(row, now)) {
      return {
        items: revive(row),
        fromSnapshot: true,
        fetchedAt: fetchedAt!,
        warning: `${reason} Using notices fetched at ${formatPortalTime(fetchedAt!)}.`,
      };
    }
    throw new PortalError({
      kind: error.kind,
      portal: input.portal,
      status: error.status,
      retryAt: pauseUntil ?? undefined,
      message:
        error.kind === "rate_limited"
          ? reason
          : `${reason} We'll try again on the next sync.`,
    });
  }
}
