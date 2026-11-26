import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_RATE_LIMIT_PAUSE_MS,
  portalStatusError,
  retryAtFromResponse,
} from "@/lib/sync/remote";

const now = 1_800_000_000_000;

function response(headers: Record<string, string>) {
  return new Response(null, { status: 429, headers });
}

test("Retry-After seconds are honoured", () => {
  assert.equal(retryAtFromResponse(response({ "retry-after": "120" }), now).getTime(), now + 120_000);
});

test("an epoch X-RateLimit-Reset is honoured (Kenya PPIP style)", () => {
  const reset = Math.floor(now / 1000) + 404;
  assert.equal(
    retryAtFromResponse(response({ "x-ratelimit-reset": String(reset) }), now).getTime(),
    reset * 1000,
  );
});

test("missing or silly reset times fall back to safe pauses", () => {
  assert.equal(retryAtFromResponse(response({}), now).getTime(), now + DEFAULT_RATE_LIMIT_PAUSE_MS);
  const far = Math.floor(now / 1000) + 10 * 24 * 3600;
  assert.equal(
    retryAtFromResponse(response({ "x-ratelimit-reset": String(far) }), now).getTime(),
    now + 60 * 60 * 1000,
  );
});

test("status codes map to kinds", () => {
  assert.equal(portalStatusError("X", 429).kind, "rate_limited");
  assert.equal(portalStatusError("X", 403).kind, "blocked");
  assert.equal(portalStatusError("X", 404).kind, "not_found");
  assert.equal(portalStatusError("X", 503).kind, "unavailable");
});
