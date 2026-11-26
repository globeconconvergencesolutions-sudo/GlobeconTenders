import { and, eq } from "drizzle-orm";

import {
  catalogSlugFor,
  getCatalogSource,
  SOURCE_CATALOG,
  type CatalogSource,
} from "@/lib/catalog/source-catalog";
import { friendlyErrorMessage, logServerError } from "@/lib/api/friendly-error";
import { getDb } from "@/lib/db";
import { sources } from "@/lib/db/schema";
import { assertCanAddSource, PlanLimitError } from "@/lib/platform/limits";
import { slugify } from "@/lib/matching";
import { syncSource } from "@/lib/sync/engine";

export type InstallResult = {
  catalogId: string;
  status: "installed" | "exists" | "skipped" | "failed";
  sourceId?: number;
  sourceName?: string;
  sync?: {
    inserted: number;
    updated: number;
    errors: string[];
  };
  error?: string;
  /** True when the org's plan source limit stopped this install. */
  limitReached?: boolean;
};

export async function getInstalledCatalogSlugs(
  orgId: number,
): Promise<Set<string>> {
  const db = getDb();
  if (!db) return new Set();

  const rows = await db
    .select({ slug: sources.slug })
    .from(sources)
    .where(eq(sources.orgId, orgId));
  return new Set(rows.map((row) => row.slug));
}

function catalogValues(source: CatalogSource, orgId: number, userId?: number) {
  const slug = catalogSlugFor(source);
  return {
    orgId,
    name: source.name,
    slug,
    type: "link" as const,
    adapter: source.adapter,
    url: source.feedUrl ?? source.url,
    color: source.color,
    enabled: true,
    isBuiltIn: true,
    createdById: userId,
  };
}

export async function installCatalogSource(
  catalogId: string,
  orgId: number,
  userId?: number,
  options: { sync?: boolean } = { sync: true },
): Promise<InstallResult> {
  const source = getCatalogSource(catalogId);
  if (!source) {
    return { catalogId, status: "failed", error: "Unknown catalog source" };
  }

  if (!source.syncSupported) {
    return {
      catalogId,
      status: "skipped",
      error: "This portal is browse-only — open the site to view live tenders",
    };
  }

  const db = getDb();
  if (!db) {
    return { catalogId, status: "failed", error: "Database not configured" };
  }

  const slug = catalogSlugFor(source);
  const [existing] = await db
    .select()
    .from(sources)
    .where(and(eq(sources.orgId, orgId), eq(sources.slug, slug)))
    .limit(1);

  if (existing) {
    return {
      catalogId,
      status: "exists",
      sourceId: existing.id,
      sourceName: existing.name,
    };
  }

  try {
    await assertCanAddSource(orgId);

    const [created] = await db
      .insert(sources)
      .values(catalogValues(source, orgId, userId))
      .returning();

    let syncResult;
    if (options.sync !== false) {
      try {
        syncResult = await syncSource(created.id);
      } catch (error) {
        logServerError(`sources.install.sync:${catalogId}:org${orgId}`, error);
        const message = friendlyErrorMessage(error, "sync");
        await db
          .update(sources)
          .set({ lastSyncStatus: "partial", lastSyncError: message })
          .where(eq(sources.id, created.id))
          .catch((updateError) =>
            logServerError("sources.install.sync-status", updateError),
          );
        syncResult = {
          sourceId: created.id,
          sourceName: created.name,
          inserted: 0,
          updated: 0,
          unchanged: 0,
          irrelevant: 0,
          errors: [message],
        };
      }
    }

    return {
      catalogId,
      status: "installed",
      sourceId: created.id,
      sourceName: created.name,
      sync: syncResult
        ? {
            inserted: syncResult.inserted,
            updated: syncResult.updated,
            errors: syncResult.errors,
          }
        : undefined,
    };
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return {
        catalogId,
        status: "failed",
        sourceName: source.name,
        error: error.message,
        limitReached: true,
      };
    }
    logServerError(`sources.install:${catalogId}:org${orgId}`, error);
    return {
      catalogId,
      status: "failed",
      sourceName: source.name,
      error: friendlyErrorMessage(error, "install-source"),
    };
  }
}

async function installMany(
  sources: CatalogSource[],
  orgId: number,
  userId: number | undefined,
  options: { sync?: boolean },
): Promise<InstallResult[]> {
  const results: InstallResult[] = [];
  let limitMessage: string | null = null;

  for (const source of sources) {
    if (limitMessage) {
      // Stop at the plan limit and say so, rather than failing each one.
      results.push({
        catalogId: source.id,
        status: "skipped",
        sourceName: source.name,
        error: limitMessage,
        limitReached: true,
      });
      continue;
    }
    const result = await installCatalogSource(source.id, orgId, userId, options);
    if (result.status === "failed" && result.limitReached) {
      limitMessage = result.error ?? "Your plan's source limit is reached.";
      results.push({ ...result, status: "skipped" });
      continue;
    }
    results.push(result);
  }

  return results;
}

export async function installFeaturedCatalogSources(
  orgId: number,
  userId?: number,
  options: { sync?: boolean } = { sync: true },
): Promise<InstallResult[]> {
  return installMany(
    SOURCE_CATALOG.filter((source) => source.featured),
    orgId,
    userId,
    options,
  );
}

export async function installAllCatalogSources(
  orgId: number,
  userId?: number,
  options: { sync?: boolean } = { sync: true },
): Promise<InstallResult[]> {
  return installMany(SOURCE_CATALOG, orgId, userId, options);
}

export function customSourceSlug(name: string): string {
  return slugify(name);
}
