import assert from "node:assert/strict";
import test from "node:test";

import {
  friendlyErrorMessage,
  isTechnicalMessage,
} from "@/lib/api/friendly-error";

const DRIZZLE_MESSAGE =
  'Failed query: insert into "sources" ("id", "org_id") values (default, $1) params: 6,AfDB,18';

test("raw SQL errors never reach the screen", () => {
  const error = Object.assign(new Error(DRIZZLE_MESSAGE), {
    cause: { code: "23505" },
  });
  const message = friendlyErrorMessage(error, "install-source");
  assert.doesNotMatch(message, /insert|params|\$1|sources/i);
  assert.match(message, /already set up/);
});

test("database errors without a code still get a plain sentence", () => {
  const message = friendlyErrorMessage(new Error(DRIZZLE_MESSAGE), "save");
  assert.equal(
    message,
    "We couldn't save that just now. Please try again in a moment.",
  );
});

test("network failures talk about the portal", () => {
  const error = Object.assign(new TypeError("fetch failed"), {
    cause: { code: "ECONNRESET" },
  });
  assert.match(friendlyErrorMessage(error, "sync"), /portal/);
});

test("plain messages we wrote ourselves pass through", () => {
  assert.equal(
    friendlyErrorMessage(new Error("Source is disabled"), "sync"),
    "Source is disabled",
  );
});

test("technical text is detected", () => {
  assert.equal(isTechnicalMessage(DRIZZLE_MESSAGE), true);
  assert.equal(isTechnicalMessage("TypeError: x is not a function"), true);
  assert.equal(isTechnicalMessage("Unexpected token < in JSON"), true);
  assert.equal(isTechnicalMessage("[object Object]"), false);
  assert.equal(isTechnicalMessage("Source limit reached (5)."), false);
});
