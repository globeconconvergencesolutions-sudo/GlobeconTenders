"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe2,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Zap,
} from "lucide-react";

import {
  SYNC_ITEM_EVENT,
  useSyncManager,
  type SyncItemEventDetail,
} from "@/components/sync/sync-manager";
import { Button } from "@/components/ui/button";
import { clientErrorMessage, readApiError } from "@/lib/api/client-error";
import type { CatalogSource } from "@/lib/catalog/source-catalog";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type CatalogResponse = {
  catalog: CatalogSource[];
  installedIds: string[];
};

type InstallResult = {
  catalogId: string;
  status: "installed" | "exists" | "skipped" | "failed";
  sourceId?: number;
  sourceName?: string;
  sync?: { inserted: number; updated: number; errors: string[] };
  error?: string;
  limitReached?: boolean;
};

type SourceCatalogPanelProps = {
  onInstalled: () => void;
};

type CardNotice = {
  tone: "error" | "warning" | "info" | "success";
  message: string;
};

const regionFilters = ["All", "Kenya", "Africa", "Global"] as const;

function statusLabel(status: CatalogSource["status"]) {
  switch (status) {
    case "live":
      return "Live sync";
    case "beta":
      return "Beta";
    case "browse":
      return "Browse only";
  }
}

function statusClass(status: CatalogSource["status"]) {
  switch (status) {
    case "live":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "beta":
      return "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100";
    case "browse":
      return "bg-slate-100 text-slate-700 dark:bg-muted dark:text-muted-foreground";
  }
}

export function SourceCatalogPanel({ onInstalled }: SourceCatalogPanelProps) {
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<CatalogSource[]>([]);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [region, setRegion] =
    useState<(typeof regionFilters)[number]>("All");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const syncManager = useSyncManager();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Problems are shown on the card the user clicked, not at the top. */
  const [cardNotices, setCardNotices] = useState<Record<string, CardNotice>>(
    {},
  );

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/sources/catalog");
      if (!response.ok) {
        const parsed = await readApiError(
          response,
          "We couldn't load the source catalog. Refresh to try again.",
        );
        throw new Error(parsed.message);
      }
      const data = (await response.json()) as CatalogResponse;
      setCatalog(data.catalog);
      setInstalledIds(new Set(data.installedIds));
    } catch (err) {
      setError(
        clientErrorMessage(
          err,
          "We couldn't load the source catalog. Refresh to try again.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const filtered = useMemo(
    () =>
      catalog.filter(
        (source) => region === "All" || source.region === region,
      ),
    [catalog, region],
  );

  const liveCount = catalog.filter((source) => source.syncSupported).length;
  const installedLiveCount = catalog.filter(
    (source) => source.syncSupported && installedIds.has(source.id),
  ).length;

  function setCardNotice(catalogId: string, notice: CardNotice | null) {
    setCardNotices((current) => {
      const next = { ...current };
      if (notice) next[catalogId] = notice;
      else delete next[catalogId];
      return next;
    });
  }

  // Which catalog card belongs to which source, for background sync updates.
  const sourceToCatalog = useRef(new Map<number, string>());

  // Cards follow the background sync: each one updates when its source is done.
  useEffect(() => {
    const onFinished = (event: Event) => {
      const { sourceId, item } = (event as CustomEvent<SyncItemEventDetail>).detail;
      const catalogId = sourceToCatalog.current.get(sourceId);
      if (!catalogId) return;
      if (item.status === "failed") {
        setCardNotice(catalogId, {
          tone: "error",
          message: `Added, but the first sync failed: ${item.message ?? "unknown problem"} Retry it from the sync progress button.`,
        });
      } else if (item.status === "warning") {
        setCardNotice(catalogId, {
          tone: "warning",
          message: `${item.inserted} notices pulled in. ${item.message ?? ""}`.trim(),
        });
      } else {
        setCardNotice(catalogId, {
          tone: "success",
          message: item.inserted
            ? `${item.inserted} notices pulled in.`
            : "Synced — no new notices right now.",
        });
      }
    };
    window.addEventListener(SYNC_ITEM_EVENT, onFinished);
    return () => window.removeEventListener(SYNC_ITEM_EVENT, onFinished);
  }, []);

  /** Hand first syncs to the background sync so nobody has to wait here. */
  function syncInBackground(
    installed: Array<{ catalogId: string; sourceId?: number; sourceName?: string }>,
  ) {
    const sources: Array<{ id: number; name: string }> = [];
    for (const row of installed) {
      if (!row.sourceId) continue;
      sourceToCatalog.current.set(row.sourceId, row.catalogId);
      setCardNotice(row.catalogId, {
        tone: "info",
        message: "Added — fetching notices in the background. You can keep working.",
      });
      sources.push({ id: row.sourceId, name: row.sourceName ?? "Source" });
    }
    if (sources.length > 0) void syncManager?.start({ sources });
  }

  async function installOne(catalogId: string) {
    const name =
      catalog.find((source) => source.id === catalogId)?.name ?? "this source";
    const fallback = `We couldn't add ${name} just now. Please try again.`;
    setBusyId(catalogId);
    setFeedback(null);
    setError(null);
    setCardNotice(catalogId, null);
    try {
      const response = await fetch("/api/sources/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogId, sync: false }),
      });
      if (!response.ok) {
        throw new Error((await readApiError(response, fallback)).message);
      }
      const data = (await response.json()) as { result: InstallResult };
      const result = data.result;

      if (result.status === "installed") {
        setInstalledIds((current) => new Set(current).add(catalogId));
        showSuccessToast(`${result.sourceName ?? name} added`);
        syncInBackground([result]);
      } else if (result.status === "exists") {
        setFeedback(`${result.sourceName} is already in your sidebar`);
      } else if (result.status === "skipped") {
        setCardNotice(catalogId, {
          tone: "warning",
          message: result.error ?? `${name} was skipped`,
        });
      } else {
        throw new Error(result.error ?? fallback);
      }

      await loadCatalog();
      onInstalled();
    } catch (err) {
      const message = clientErrorMessage(err, fallback);
      setCardNotice(catalogId, { tone: "error", message });
      showErrorToast(message);
    } finally {
      setBusyId(null);
    }
  }

  async function installFeatured() {
    const fallback =
      "We couldn't add the featured sources just now. Please try again.";
    setBulkBusy(true);
    setFeedback(null);
    setError(null);
    setCardNotices({});
    try {
      const response = await fetch("/api/sources/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ featured: true, sync: false }),
      });
      if (!response.ok) {
        throw new Error((await readApiError(response, fallback)).message);
      }
      const data = (await response.json()) as { results: InstallResult[] };
      const results = data.results;

      const installed = results.filter((r) => r.status === "installed");
      const existing = results.filter((r) => r.status === "exists");
      const failed = results.filter((r) => r.status === "failed");
      const skippedForLimit = results.filter(
        (r) => r.status === "skipped" && r.limitReached && r.error,
      );

      setInstalledIds((current) => {
        const next = new Set(current);
        for (const result of installed) next.add(result.catalogId);
        return next;
      });

      const notices: Record<string, CardNotice> = {};
      for (const result of failed) {
        notices[result.catalogId] = {
          tone: "error",
          message: result.error ?? "We couldn't add this source just now.",
        };
      }
      for (const result of skippedForLimit) {
        notices[result.catalogId] = { tone: "warning", message: result.error! };
      }
      setCardNotices(notices);
      syncInBackground(installed);

      const parts = [`${installed.length} added`];
      if (existing.length) parts.push(`${existing.length} already added`);
      if (failed.length) parts.push(`${failed.length} couldn't be added`);
      if (skippedForLimit.length) {
        parts.push(`${skippedForLimit.length} not added (plan limit)`);
      }
      const summary = `Featured sources: ${parts.join(", ")}`;

      if (failed.length) {
        setError(`${summary}. Each card below says what happened.`);
        showErrorToast(summary);
      } else if (skippedForLimit.length) {
        setError(
          `${summary}. ${skippedForLimit[0].error} The cards below show which ones.`,
        );
        showSuccessToast(summary);
      } else {
        setFeedback(
          installed.length
            ? `${summary}. Notices are being fetched in the background — the progress button in the corner shows each source.`
            : summary,
        );
        showSuccessToast(summary);
      }
      await loadCatalog();
      onInstalled();
    } catch (err) {
      const message = clientErrorMessage(err, fallback);
      setError(message);
      showErrorToast(message);
    } finally {
      setBulkBusy(false);
    }
  }

  if (loading && catalog.length === 0) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 via-white to-violet-50 p-4 dark:border-blue-900/40 dark:from-blue-950/30 dark:via-card dark:to-violet-950/20 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-blue-600/10 px-3 py-1 text-xs font-semibold text-blue-700 dark:text-blue-200">
              <Sparkles className="h-3.5 w-3.5" />
              Popular tender portals
            </div>
            <h3 className="text-base font-semibold tracking-tight">
              One-click source catalog
            </h3>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Add the portals teams ask for most — World Bank, Kenya PPIP,
              Tender Yetu, AfDB, UNDP. Each one pulls notices in straight away,
              with a link back to the original notice.
            </p>
            <p className="mt-2 text-xs font-medium text-blue-700/80 dark:text-blue-200/80">
              {installedLiveCount} of {liveCount} live sources in your sidebar
            </p>
          </div>
          <Button
            className="shrink-0 bg-blue-600 hover:bg-blue-700"
            disabled={bulkBusy || busyId !== null}
            onClick={installFeatured}
          >
            {bulkBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            {bulkBusy ? "Adding sources…" : "Add all featured"}
          </Button>
        </div>
        {bulkBusy && (
          <p
            role="status"
            className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Adding the featured sources…
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {regionFilters.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setRegion(item)}
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
              region === item
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-muted dark:text-muted-foreground",
            )}
          >
            {item}
          </button>
        ))}
      </div>

      {feedback && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          {catalog.length === 0 && (
            <button
              type="button"
              onClick={loadCatalog}
              className="inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              Retry
            </button>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {filtered.map((source) => {
          const installed = installedIds.has(source.id);
          const isBusy = busyId === source.id;
          const notice = cardNotices[source.id];

          return (
            <div
              key={source.id}
              className={cn(
                "group relative overflow-hidden rounded-xl border bg-white p-4 shadow-sm transition-all hover:shadow-md dark:bg-card",
                notice?.tone === "error"
                  ? "border-red-200 dark:border-red-900/60"
                  : "border-slate-200 hover:border-slate-300 dark:border-border",
              )}
            >
              <div
                className="absolute inset-x-0 top-0 h-1"
                style={{ backgroundColor: source.color }}
              />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white"
                      style={{ backgroundColor: source.color }}
                    >
                      {source.region}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-medium",
                        statusClass(source.status),
                      )}
                    >
                      {statusLabel(source.status)}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {source.category}
                    </span>
                  </div>
                  <h4 className="font-semibold leading-snug">{source.name}</h4>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {source.description}
                  </p>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                  >
                    Visit portal
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                {installed ? (
                  <div className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Added
                  </div>
                ) : source.syncSupported ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    disabled={isBusy || bulkBusy}
                    onClick={() => installOne(source.id)}
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : notice?.tone === "error" ? (
                      <RotateCcw className="h-4 w-4" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    {isBusy
                      ? "Adding…"
                      : notice?.tone === "error"
                        ? "Try again"
                        : "Add & sync"}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0"
                    asChild
                  >
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Browse
                    </a>
                  </Button>
                )}
              </div>
              {notice && (
                <p
                  role={notice.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "mt-3 flex items-start gap-1.5 rounded-md px-2.5 py-2 text-xs leading-relaxed",
                    notice.tone === "error"
                      ? "bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-200"
                      : notice.tone === "warning"
                        ? "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
                        : notice.tone === "success"
                          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
                          : "bg-blue-50 text-blue-800 dark:bg-blue-950/30 dark:text-blue-100",
                  )}
                >
                  {notice.tone === "info" ? (
                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : notice.tone === "success" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{notice.message}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          <Globe2 className="mx-auto mb-2 h-8 w-8 opacity-40" />
          No catalog sources in this region yet.
        </div>
      )}
    </div>
  );
}
