import assert from "node:assert/strict";
import test from "node:test";

import { clearSharedFetchCache, sharedFetch } from "@/lib/sync/fetch-cache";

test("concurrent callers share one request", async () => {
  clearSharedFetchCache();
  let calls = 0;
  const load = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return [calls];
  };
  const [a, b] = await Promise.all([
    sharedFetch("k", load),
    sharedFetch("k", load),
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  await sharedFetch("k", load);
  assert.equal(calls, 1, "served from cache");
});

test("failures are not cached", async () => {
  clearSharedFetchCache();
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error("portal down");
  };
  await assert.rejects(sharedFetch("f", failing));
  await assert.rejects(sharedFetch("f", failing));
  assert.equal(calls, 2);
});

test("entries expire", async () => {
  clearSharedFetchCache();
  let calls = 0;
  const load = async () => ++calls;
  await sharedFetch("t", load, 5);
  await new Promise((resolve) => setTimeout(resolve, 15));
  await sharedFetch("t", load, 5);
  assert.equal(calls, 2);
});
