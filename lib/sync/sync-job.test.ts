import assert from "node:assert/strict";
import test from "node:test";

import {
  canTakeOver,
  cancelJob,
  createJob,
  enqueue,
  HEARTBEAT_STALE_MS,
  isJobActive,
  nextQueued,
  readStoredJob,
  resumeJob,
  summarize,
  updateItem,
} from "@/lib/sync/sync-job";

const sources = [
  { id: 1, name: "Tender Yetu" },
  { id: 2, name: "Kenya PPIP" },
  { id: 2, name: "Kenya PPIP (dup)" },
];

test("a new job queues each source once", () => {
  const job = createJob(sources, "tab-a", { now: 1000 });
  assert.equal(job.items.length, 2);
  assert.equal(isJobActive(job), true);
  assert.equal(nextQueued(job)?.sourceId, 1);
});

test("progress and summary follow item updates", () => {
  let job = createJob(sources, "tab-a");
  job = updateItem(job, 1, { status: "done", inserted: 12, updated: 3 });
  job = updateItem(job, 2, { status: "failed", message: "paused" });
  const summary = summarize(job);
  assert.equal(summary.finished, 2);
  assert.equal(summary.inserted, 12);
  assert.equal(summary.problems, 1);
  assert.equal(summary.percent, 100);
  assert.equal(isJobActive(job), false);
});

test("retrying requeues a finished source without duplicating it", () => {
  let job = createJob(sources, "tab-a");
  job = updateItem(job, 2, { status: "failed", message: "x" });
  job = enqueue(job, [{ id: 2, name: "Kenya PPIP" }, { id: 3, name: "UNDP" }]);
  assert.equal(job.items.length, 3);
  assert.equal(job.items.find((i) => i.sourceId === 2)?.status, "queued");
  assert.equal(job.items.find((i) => i.sourceId === 2)?.message, undefined);
});

test("a running source is not queued twice", () => {
  let job = createJob(sources, "tab-a");
  job = updateItem(job, 1, { status: "running" });
  job = enqueue(job, [{ id: 1, name: "Tender Yetu" }]);
  assert.equal(job.items.find((i) => i.sourceId === 1)?.status, "running");
});

test("resuming after a reload retries what was in flight", () => {
  let job = createJob(sources, "tab-a");
  job = updateItem(job, 1, { status: "running", startedAt: 5 });
  const resumed = resumeJob(job, "tab-b", 10_000);
  assert.equal(resumed.ownerTab, "tab-b");
  assert.equal(resumed.items[0].status, "queued");
});

test("another tab takes over only when the owner went quiet", () => {
  const job = createJob(sources, "tab-a", { now: 1_000 });
  assert.equal(canTakeOver(job, "tab-a", 2_000), true);
  assert.equal(canTakeOver(job, "tab-b", 2_000), false);
  assert.equal(canTakeOver(job, "tab-b", 1_000 + HEARTBEAT_STALE_MS + 1), true);
});

test("stopping marks the rest as skipped", () => {
  let job = createJob(sources, "tab-a");
  job = updateItem(job, 1, { status: "running" });
  const stopped = cancelJob(job);
  assert.equal(stopped.cancelled, true);
  assert.equal(stopped.items[1].status, "failed");
  assert.equal(stopped.items[0].status, "running");
});

test("stored jobs are validated", () => {
  assert.equal(readStoredJob("not json"), null);
  assert.equal(readStoredJob(JSON.stringify({ id: 1 })), null);
  const job = createJob(sources, "tab-a");
  assert.equal(readStoredJob(JSON.stringify(job))?.id, job.id);
  const old = { ...job, finishedAt: Date.now() - 7 * 60 * 60 * 1000 };
  assert.equal(readStoredJob(JSON.stringify(old)), null);
});
