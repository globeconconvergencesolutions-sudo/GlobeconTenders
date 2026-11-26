"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Square,
  X,
  XCircle,
} from "lucide-react";

import { useOptionalOrg } from "@/components/providers/org-context-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { readApiError } from "@/lib/api/client-error";
import {
  canTakeOver,
  cancelJob,
  createJob,
  enqueue,
  isJobActive,
  nextQueued,
  readStoredJob,
  resumeJob,
  summarize,
  updateItem,
  type JobSummary,
  type SyncJob,
  type SyncJobItem,
} from "@/lib/sync/sync-job";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type StartOptions = {
  /** Sources to sync; omit to sync every enabled source in the workspace. */
  sources?: Array<{ id: number; name: string }>;
  /** Send the email digest when done (full syncs from the dashboard). */
  notify?: boolean;
  /** Open the progress panel straight away. */
  openPanel?: boolean;
};

type SyncManagerValue = {
  job: SyncJob | null;
  summary: JobSummary | null;
  active: boolean;
  start: (options?: StartOptions) => Promise<void>;
  retry: (sourceId: number) => void;
  stop: () => void;
  openPanel: () => void;
  closePanel: () => void;
};

const SyncManagerContext = createContext<SyncManagerValue | null>(null);

export function useSyncManager(): SyncManagerValue | null {
  return useContext(SyncManagerContext);
}

/** Fired on window after each source finishes, for pages that show sources. */
export const SYNC_ITEM_EVENT = "gt:sync-item-finished";
export type SyncItemEventDetail = { sourceId: number; item: SyncJobItem };

const HEARTBEAT_MS = 5_000;

function storageKey(orgSlug: string) {
  return `gt-sync-job:${orgSlug}`;
}

function safeRead(key: string): SyncJob | null {
  try {
    return readStoredJob(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function safeWrite(key: string, job: SyncJob | null) {
  try {
    if (job) window.localStorage.setItem(key, JSON.stringify(job));
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode / storage full: the sync still runs, it just won't resume.
  }
}

function tabIdentity(): string {
  try {
    const existing = window.sessionStorage.getItem("gt-sync-tab");
    if (existing) return existing;
    const id = Math.random().toString(36).slice(2, 10);
    window.sessionStorage.setItem("gt-sync-tab", id);
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

type SyncApiResult = {
  inserted: number;
  updated: number;
  irrelevant?: number;
  errors: string[];
  warnings?: string[];
};

async function syncOne(
  sourceId: number,
  notify: boolean,
): Promise<{ patch: Partial<SyncJobItem>; alerts?: SyncJob["alerts"]; stopAll?: string }> {
  let response: Response;
  try {
    response = await fetch("/api/sync", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId, notify }),
    });
  } catch {
    return {
      patch: {
        status: "failed",
        message: "Lost connection while syncing. Retry when you're back online.",
      },
    };
  }

  if (response.status === 401) {
    return {
      patch: { status: "failed", message: "You were signed out." },
      stopAll: "You were signed out, so the sync stopped. Sign in and sync again.",
    };
  }
  if (response.status === 504 || response.status === 502) {
    return {
      patch: {
        status: "failed",
        message: "This source took too long and was stopped. Retry it on its own.",
      },
    };
  }
  if (!response.ok) {
    const parsed = await readApiError(response, "This source couldn't be synced.");
    const planBlocked = parsed.code === "SYNC_BLOCKED" || parsed.code === "ORG_SUSPENDED";
    return {
      patch: { status: "failed", message: parsed.message },
      stopAll: planBlocked ? parsed.message : undefined,
    };
  }

  const data = (await response.json().catch(() => ({}))) as {
    results?: SyncApiResult[];
    alerts?: SyncJob["alerts"];
  };
  const result = data.results?.[0];
  if (!result) {
    return { patch: { status: "done" }, alerts: data.alerts ?? null };
  }
  const changed = result.inserted + result.updated;
  const error = result.errors?.[0];
  const warning = result.warnings?.[0];
  return {
    patch: {
      status: error ? (changed > 0 ? "warning" : "failed") : warning ? "warning" : "done",
      inserted: result.inserted,
      updated: result.updated,
      irrelevant: result.irrelevant ?? 0,
      message: error ?? warning,
    },
    alerts: data.alerts ?? null,
  };
}

export function SyncManagerProvider({ children }: { children: React.ReactNode }) {
  const org = useOptionalOrg();
  const orgSlug = org?.orgSlug ?? "default";
  const key = storageKey(orgSlug);
  const router = useRouter();

  const [job, setJobState] = useState<SyncJob | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const tabId = useRef<string>("");
  const jobRef = useRef<SyncJob | null>(null);
  const runningRef = useRef(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setJob = useCallback(
    (next: SyncJob | null) => {
      jobRef.current = next;
      setJobState(next);
      safeWrite(key, next);
    },
    [key],
  );

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 700);
  }, [router]);

  const runQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      for (;;) {
        const current = jobRef.current;
        if (!current || current.cancelled || current.ownerTab !== tabId.current) break;
        const item = nextQueued(current);
        if (!item) {
          const finished: SyncJob = { ...current, finishedAt: Date.now() };
          setJob(finished);
          const summary = summarize(finished);
          const message = `Sync finished — ${summary.inserted} new, ${summary.updated} updated`;
          if (summary.problems > 0) {
            showErrorToast(
              `${message}. ${summary.problems} source${summary.problems === 1 ? "" : "s"} had a problem.`,
            );
          } else {
            showSuccessToast(message);
          }
          scheduleRefresh();
          break;
        }

        const isLast =
          current.items.filter((row) => row.status === "queued").length === 1;
        setJob(
          updateItem(
            { ...current, heartbeat: Date.now() },
            item.sourceId,
            { status: "running", startedAt: Date.now(), message: undefined },
          ),
        );

        const outcome = await syncOne(item.sourceId, current.notifyAtEnd && isLast);

        const latest = jobRef.current;
        if (!latest || latest.id !== current.id) break;
        let next = updateItem(
          { ...latest, heartbeat: Date.now() },
          item.sourceId,
          { ...outcome.patch, finishedAt: Date.now() },
        );
        if (outcome.alerts) next = { ...next, alerts: outcome.alerts };
        if (outcome.stopAll) {
          next = cancelJob(next);
          showErrorToast(outcome.stopAll);
        }
        setJob(next);

        const finishedItem = next.items.find((row) => row.sourceId === item.sourceId);
        if (finishedItem) {
          window.dispatchEvent(
            new CustomEvent<SyncItemEventDetail>(SYNC_ITEM_EVENT, {
              detail: { sourceId: item.sourceId, item: finishedItem },
            }),
          );
        }
        scheduleRefresh();
        if (outcome.stopAll) break;
      }
    } finally {
      runningRef.current = false;
    }
  }, [scheduleRefresh, setJob]);

  // Load (and maybe resume) the job for this workspace.
  useEffect(() => {
    tabId.current = tabIdentity();
    const stored = safeRead(key);
    if (stored && isJobActive(stored) && canTakeOver(stored, tabId.current)) {
      setJob(resumeJob(stored, tabId.current));
      void runQueue();
    } else {
      jobRef.current = stored;
      setJobState(stored);
    }
  }, [key, runQueue, setJob]);

  // Follow progress from other tabs; take over if the owner tab went away.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      const stored = readStoredJob(event.newValue);
      jobRef.current = stored;
      setJobState(stored);
    };
    window.addEventListener("storage", onStorage);
    const watchdog = setInterval(() => {
      const current = jobRef.current;
      if (!current || !isJobActive(current)) return;
      if (current.ownerTab === tabId.current) {
        if (runningRef.current) {
          const beat = { ...current, heartbeat: Date.now() };
          jobRef.current = beat;
          safeWrite(key, beat);
        } else {
          void runQueue();
        }
      } else if (canTakeOver(current, tabId.current)) {
        setJob(resumeJob(current, tabId.current));
        void runQueue();
      }
    }, HEARTBEAT_MS);
    return () => {
      window.removeEventListener("storage", onStorage);
      clearInterval(watchdog);
    };
  }, [key, runQueue, setJob]);

  // Warn before closing the last tab that is mid-sync.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = jobRef.current;
      if (current && isJobActive(current) && current.ownerTab === tabId.current) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  /**
   * Run the job here if this tab owns it (or the owner tab has gone quiet);
   * otherwise just save it and let the owner tab pick up the new items.
   */
  const adoptOrHandOver = useCallback(
    (next: SyncJob) => {
      if (next.ownerTab === tabId.current) {
        setJob(next);
        void runQueue();
      } else if (canTakeOver(next, tabId.current)) {
        setJob(resumeJob(next, tabId.current));
        void runQueue();
      } else {
        setJob(next);
      }
    },
    [runQueue, setJob],
  );

  const start = useCallback(
    async (options: StartOptions = {}) => {
      let sources = options.sources;
      if (!sources) {
        try {
          const response = await fetch("/api/sync", {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ list: true }),
          });
          if (!response.ok) {
            showErrorToast(
              (await readApiError(response, "We couldn't start the sync.")).message,
            );
            return;
          }
          const data = (await response.json()) as {
            sources?: Array<{ id: number; name: string }>;
          };
          sources = data.sources ?? [];
        } catch {
          showErrorToast("We couldn't start the sync — check your connection.");
          return;
        }
      }
      if (sources.length === 0) {
        showSuccessToast("No sources are turned on yet. Add one to start syncing.");
        return;
      }

      const current = jobRef.current;
      if (options.openPanel) setPanelOpen(true);
      if (current && isJobActive(current)) {
        // Join the sync already running instead of starting a second one.
        const merged = enqueue(
          { ...current, notifyAtEnd: current.notifyAtEnd || Boolean(options.notify) },
          sources,
        );
        adoptOrHandOver(merged);
        return;
      }
      setJob(createJob(sources, tabId.current, { notifyAtEnd: options.notify }));
      void runQueue();
    },
    [adoptOrHandOver, runQueue, setJob],
  );

  const retry = useCallback(
    (sourceId: number) => {
      const current = jobRef.current;
      if (!current) return;
      const item = current.items.find((row) => row.sourceId === sourceId);
      if (!item) return;
      adoptOrHandOver(enqueue(current, [{ id: item.sourceId, name: item.name }]));
    },
    [adoptOrHandOver],
  );

  const stop = useCallback(() => {
    const current = jobRef.current;
    if (!current || !isJobActive(current)) return;
    // The source already in flight finishes on the server; the rest are skipped.
    setJob(cancelJob(current));
  }, [setJob]);

  const value = useMemo<SyncManagerValue>(
    () => ({
      job,
      summary: job ? summarize(job) : null,
      active: isJobActive(job),
      start,
      retry,
      stop,
      openPanel: () => setPanelOpen(true),
      closePanel: () => setPanelOpen(false),
    }),
    [job, retry, start, stop],
  );

  return (
    <SyncManagerContext.Provider value={value}>
      {children}
      <SyncProgressPill
        job={job}
        onOpen={() => setPanelOpen(true)}
        onDismiss={() => job && setJob({ ...job, dismissed: true })}
      />
      <SyncProgressPanel
        open={panelOpen}
        onOpenChange={setPanelOpen}
        job={job}
        onRetry={retry}
        onStop={stop}
        onSyncAgain={() => void start({ notify: true })}
      />
    </SyncManagerContext.Provider>
  );
}

function StatusIcon({ status }: { status: SyncJobItem["status"] }) {
  switch (status) {
    case "running":
      return <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden />;
    case "done":
      return <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />;
    case "warning":
      return <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden />;
    case "failed":
      return <XCircle className="h-4 w-4 text-red-600" aria-hidden />;
    default:
      return <Circle className="h-4 w-4 text-slate-300 dark:text-slate-600" aria-hidden />;
  }
}

function itemLine(item: SyncJobItem): string {
  switch (item.status) {
    case "queued":
      return "Waiting…";
    case "running":
      return "Fetching and matching notices…";
    case "failed":
      return item.message ?? "Couldn't be synced.";
    default: {
      const parts = [`${item.inserted} new`, `${item.updated} updated`];
      if (item.irrelevant > 0) parts.push(`${item.irrelevant} below your match rules`);
      return parts.join(" · ");
    }
  }
}

function SyncProgressPill({
  job,
  onOpen,
  onDismiss,
}: {
  job: SyncJob | null;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  if (!job || job.dismissed || job.items.length === 0) return null;
  const summary = summarize(job);
  const active = isJobActive(job);

  let label: string;
  if (active) {
    label = summary.running
      ? `Syncing ${Math.min(summary.finished + 1, summary.total)} of ${summary.total} · ${summary.running.name}`
      : `Syncing ${summary.finished} of ${summary.total}`;
  } else if (job.cancelled) {
    label = "Sync stopped";
  } else {
    label = `Sync finished · ${summary.inserted} new`;
    if (summary.problems) label += ` · ${summary.problems} problem${summary.problems === 1 ? "" : "s"}`;
  }

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] justify-end">
      <div
        className={cn(
          "pointer-events-auto flex items-center gap-1 overflow-hidden rounded-full border bg-white shadow-lg dark:bg-card",
          summary.problems && !active
            ? "border-red-200 dark:border-red-900/60"
            : "border-slate-200 dark:border-border",
        )}
      >
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 items-center gap-2 py-2 pl-3 pr-2 text-left text-sm font-medium hover:bg-slate-50 dark:hover:bg-white/5"
          aria-label={`${label}. Open sync progress`}
        >
          {active ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
          ) : summary.problems ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          ) : summary.warnings ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <span className="truncate" role="status" aria-live="polite">
            {label}
          </span>
        </button>
        {active ? (
          <div className="mr-3 h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-blue-600 transition-all"
              style={{ width: `${Math.max(6, summary.percent)}%` }}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={onDismiss}
            className="mr-1 rounded-full p-1.5 text-muted-foreground hover:bg-slate-100 hover:text-foreground dark:hover:bg-white/10"
            aria-label="Dismiss sync summary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function SyncProgressPanel({
  open,
  onOpenChange,
  job,
  onRetry,
  onStop,
  onSyncAgain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  job: SyncJob | null;
  onRetry: (sourceId: number) => void;
  onStop: () => void;
  onSyncAgain: () => void;
}) {
  const summary = job ? summarize(job) : null;
  const active = isJobActive(job);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Sync progress</DialogTitle>
          <DialogDescription>
            {active
              ? "Sources are synced one at a time. You can close this and keep working — the sync carries on, and the button in the corner reopens it."
              : job
                ? job.cancelled
                  ? "This sync was stopped."
                  : "Last sync summary."
                : "No sync has run yet in this browser."}
          </DialogDescription>
        </DialogHeader>

        {job && summary && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {summary.finished} of {summary.total} sources
                </span>
                <span>
                  {summary.inserted} new · {summary.updated} updated
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    summary.problems && !active ? "bg-amber-500" : "bg-blue-600",
                  )}
                  style={{ width: `${Math.max(active ? 4 : 0, summary.percent)}%` }}
                />
              </div>
            </div>

            <ul className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
              {job.items.map((item) => (
                <li
                  key={item.sourceId}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border px-3 py-2.5",
                    item.status === "failed"
                      ? "border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/20"
                      : item.status === "warning"
                        ? "border-amber-200 bg-amber-50/60 dark:border-amber-900/50 dark:bg-amber-950/20"
                        : "border-slate-200 dark:border-border",
                  )}
                >
                  <span className="mt-0.5">
                    <StatusIcon status={item.status} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{item.name}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {itemLine(item)}
                    </p>
                    {item.status === "warning" && item.message && (
                      <p className="mt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                        {item.message}
                      </p>
                    )}
                  </div>
                  {(item.status === "failed" || item.status === "warning") && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 px-2 text-xs"
                      onClick={() => onRetry(item.sourceId)}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Retry
                    </Button>
                  )}
                </li>
              ))}
            </ul>

            {job.alerts && (job.alerts.sent > 0 || job.alerts.failed > 0) && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-muted-foreground dark:bg-white/5">
                Email alerts: {job.alerts.sent} sent
                {job.alerts.failed ? `, ${job.alerts.failed} failed` : ""}.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {active ? (
            <Button variant="outline" onClick={onStop}>
              <Square className="h-3.5 w-3.5" />
              Stop after this source
            </Button>
          ) : (
            <Button variant="outline" onClick={onSyncAgain}>
              <RefreshCw className="h-3.5 w-3.5" />
              Sync all again
            </Button>
          )}
          <Button onClick={() => onOpenChange(false)}>
            {active ? "Keep working" : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
