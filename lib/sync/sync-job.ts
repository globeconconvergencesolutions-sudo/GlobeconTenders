/**
 * Client-side sync job: which sources are queued, running, done or failed.
 *
 * Kept as plain data so it can live in localStorage. That lets a sync keep
 * going while the user moves around the app, show the same progress in
 * every tab, and pick up where it left off after a page reload.
 * Pure functions only — safe to unit test.
 */

export type SyncItemStatus = "queued" | "running" | "done" | "warning" | "failed";

export type SyncJobItem = {
  sourceId: number;
  name: string;
  status: SyncItemStatus;
  inserted: number;
  updated: number;
  irrelevant: number;
  message?: string;
  startedAt?: number;
  finishedAt?: number;
};

export type SyncJobAlerts = {
  sent: number;
  skipped: number;
  failed: number;
};

export type SyncJob = {
  id: string;
  createdAt: number;
  finishedAt?: number;
  /** Stopped by the user before every source ran. */
  cancelled?: boolean;
  items: SyncJobItem[];
  /** Send the email digest once the last source is done. */
  notifyAtEnd: boolean;
  alerts?: SyncJobAlerts | null;
  /** Tab that runs the job; others just watch. */
  ownerTab: string;
  /** Last time the owner tab touched the job (ms). */
  heartbeat: number;
  /** User dismissed the finished-job pill. */
  dismissed?: boolean;
};

/** A tab that stopped updating this long ago has been closed or frozen. */
export const HEARTBEAT_STALE_MS = 20_000;

export function createJob(
  sources: Array<{ id: number; name: string }>,
  ownerTab: string,
  options: { notifyAtEnd?: boolean; now?: number } = {},
): SyncJob {
  const now = options.now ?? Date.now();
  const seen = new Set<number>();
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    items: sources
      .filter((source) => !seen.has(source.id) && seen.add(source.id))
      .map((source) => ({
        sourceId: source.id,
        name: source.name,
        status: "queued" as const,
        inserted: 0,
        updated: 0,
        irrelevant: 0,
      })),
    notifyAtEnd: options.notifyAtEnd ?? false,
    ownerTab,
    heartbeat: now,
  };
}

export function isJobActive(job: SyncJob | null | undefined): boolean {
  return Boolean(
    job &&
      !job.finishedAt &&
      job.items.some((item) => item.status === "queued" || item.status === "running"),
  );
}

/** Add sources to a running job (or nothing if they're already queued). */
export function enqueue(
  job: SyncJob,
  sources: Array<{ id: number; name: string }>,
): SyncJob {
  const items = [...job.items];
  for (const source of sources) {
    const existing = items.findIndex((item) => item.sourceId === source.id);
    if (existing >= 0) {
      const current = items[existing];
      if (current.status === "queued" || current.status === "running") continue;
      items[existing] = {
        ...current,
        status: "queued",
        message: undefined,
        startedAt: undefined,
        finishedAt: undefined,
      };
    } else {
      items.push({
        sourceId: source.id,
        name: source.name,
        status: "queued",
        inserted: 0,
        updated: 0,
        irrelevant: 0,
      });
    }
  }
  return { ...job, items, finishedAt: undefined, cancelled: false, dismissed: false };
}

export function nextQueued(job: SyncJob): SyncJobItem | null {
  return job.items.find((item) => item.status === "queued") ?? null;
}

export function updateItem(
  job: SyncJob,
  sourceId: number,
  patch: Partial<SyncJobItem>,
): SyncJob {
  return {
    ...job,
    items: job.items.map((item) =>
      item.sourceId === sourceId ? { ...item, ...patch } : item,
    ),
  };
}

/** A tab taking over after reload: anything left "running" is retried. */
export function resumeJob(job: SyncJob, ownerTab: string, now = Date.now()): SyncJob {
  return {
    ...job,
    ownerTab,
    heartbeat: now,
    items: job.items.map((item) =>
      item.status === "running" ? { ...item, status: "queued", startedAt: undefined } : item,
    ),
  };
}

export function canTakeOver(job: SyncJob, tabId: string, now = Date.now()): boolean {
  return job.ownerTab === tabId || now - job.heartbeat > HEARTBEAT_STALE_MS;
}

export function cancelJob(job: SyncJob, now = Date.now()): SyncJob {
  return {
    ...job,
    cancelled: true,
    finishedAt: now,
    items: job.items.map((item) =>
      item.status === "queued"
        ? { ...item, status: "failed", message: "Stopped before it ran." }
        : item,
    ),
  };
}

export type JobSummary = {
  total: number;
  finished: number;
  running: SyncJobItem | null;
  inserted: number;
  updated: number;
  problems: number;
  warnings: number;
  percent: number;
};

export function summarize(job: SyncJob): JobSummary {
  const total = job.items.length;
  const finished = job.items.filter(
    (item) => item.status === "done" || item.status === "warning" || item.status === "failed",
  ).length;
  return {
    total,
    finished,
    running: job.items.find((item) => item.status === "running") ?? null,
    inserted: job.items.reduce((sum, item) => sum + item.inserted, 0),
    updated: job.items.reduce((sum, item) => sum + item.updated, 0),
    problems: job.items.filter((item) => item.status === "failed").length,
    warnings: job.items.filter((item) => item.status === "warning").length,
    percent: total === 0 ? 100 : Math.round((finished / total) * 100),
  };
}

/** Parse what localStorage holds; anything malformed is ignored. */
export function readStoredJob(raw: string | null): SyncJob | null {
  if (!raw) return null;
  try {
    const job = JSON.parse(raw) as SyncJob;
    if (!job || typeof job.id !== "string" || !Array.isArray(job.items)) return null;
    // Old finished jobs are not worth showing again.
    if (job.finishedAt && Date.now() - job.finishedAt > 6 * 60 * 60 * 1000) return null;
    return job;
  } catch {
    return null;
  }
}
