import { NextResponse } from "next/server";

import { friendlyErrorMessage, logServerError, publicErrorMessage } from "@/lib/api/friendly-error";
import { and, eq, isNull } from "drizzle-orm";

import { triggerPostSyncAlerts } from "@/lib/alerts/engine";
import { getDb } from "@/lib/db";
import { sources, syncLogs } from "@/lib/db/schema";
import { isEmailConfigured } from "@/lib/email/config";
import { loadEnv } from "@/lib/env";
import {
  getOrganizationPlanSnapshot,
  sourceDueForSync,
} from "@/lib/platform/limits";
import { orgAllowsSync } from "@/lib/platform/org-status";
import { expireTrials } from "@/lib/platform/trials";
import { syncSource } from "@/lib/sync/engine";
import { reconcileTenderListings } from "@/lib/tenders/lifecycle";
import { listActiveOrganizations } from "@/lib/tenant/org";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stop starting new sources after this long; the rest run next time. */
const CRON_BUDGET_MS = 40_000;

export async function POST(request: Request) {
  loadEnv();
  const cronSecret = process.env.SYNC_CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  try {
    const db = getDb();
    if (!db) {
      return NextResponse.json({ error: "Database not configured" }, { status: 500 });
    }

    const trialResult = await expireTrials();
    const orgs = await listActiveOrganizations();
    const allResults: Awaited<ReturnType<typeof syncSource>>[] = [];
    const skippedOrgs: Array<{ orgId: number; reason: string }> = [];

    // Gather every due source across orgs, least recently synced first, so
    // no org is starved when there's more work than one run can do.
    const due: Array<{ orgId: number; source: typeof sources.$inferSelect }> = [];
    for (const org of orgs) {
      const snapshot = await getOrganizationPlanSnapshot(org.id);
      if (!snapshot || !orgAllowsSync(snapshot.status)) {
        skippedOrgs.push({
          orgId: org.id,
          reason: snapshot?.status ?? "missing",
        });
        continue;
      }

      const enabledSources = await db
        .select()
        .from(sources)
        .where(
          and(
            eq(sources.orgId, org.id),
            eq(sources.enabled, true),
            isNull(sources.archivedAt),
          ),
        );

      const dueSources = enabledSources.filter((source) =>
        sourceDueForSync(source.lastSyncedAt, snapshot.syncIntervalHours),
      );
      if (dueSources.length === 0) {
        skippedOrgs.push({ orgId: org.id, reason: "sync_interval" });
        continue;
      }
      for (const source of dueSources) due.push({ orgId: org.id, source });
    }
    due.sort(
      (a, b) =>
        (a.source.lastSyncedAt?.getTime() ?? 0) -
        (b.source.lastSyncedAt?.getTime() ?? 0),
    );

    const resultsByOrg = new Map<number, Awaited<ReturnType<typeof syncSource>>[]>();
    let deferredSources = 0;
    for (const { orgId, source } of due) {
      if (Date.now() - startedAt > CRON_BUDGET_MS) {
        // Still due, so the next run picks these up first.
        deferredSources += 1;
        continue;
      }
      let result: Awaited<ReturnType<typeof syncSource>>;
      try {
        result = await syncSource(source.id);
      } catch (error) {
        logServerError(`sync.cron:${source.id}`, error);
        const message = friendlyErrorMessage(error, "sync");
        await db
          .update(sources)
          .set({ lastSyncStatus: "partial", lastSyncError: message })
          .where(eq(sources.id, source.id))
          .catch((updateError) => logServerError("sync.cron.status", updateError));
        result = {
          sourceId: source.id,
          sourceName: source.name,
          inserted: 0,
          updated: 0,
          unchanged: 0,
          irrelevant: 0,
          errors: [message],
        };
      }
      const list = resultsByOrg.get(orgId) ?? [];
      list.push(result);
      resultsByOrg.set(orgId, list);
      allResults.push(result);
    }

    for (const [orgId, orgResults] of resultsByOrg) {
      try {
        await reconcileTenderListings(orgId);
      } catch (error) {
        logServerError(`sync.cron.reconcile:${orgId}`, error);
      }
      await db
        .insert(syncLogs)
        .values(
          orgResults.map((result) => ({
            orgId,
            sourceId: result.sourceId,
            triggeredBy: "cron",
            status: result.errors.length
              ? "partial"
              : result.warnings?.length
                ? "warning"
                : "success",
            tenderCount: result.inserted + result.updated,
            errorMessage:
              [...result.errors, ...(result.warnings ?? [])].join("; ") || null,
          })),
        )
        .catch((error) => logServerError("sync.cron.logs", error));
    }

    let alerts: Awaited<ReturnType<typeof triggerPostSyncAlerts>> | null = null;
    if (isEmailConfigured()) {
      try {
        alerts = await triggerPostSyncAlerts();
      } catch {
        alerts = null;
      }
    }

    return NextResponse.json({
      ok: true,
      orgCount: orgs.length,
      trialExpiry: trialResult,
      skippedOrgs,
      deferredSources,
      results: allResults,
      alerts,
      syncedAt: new Date().toISOString(),
      hint: "Cron sync runs per active organization on GlobeTender Cloud",
    });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Cron sync failed") },
      { status: 500 },
    );
  }
}
