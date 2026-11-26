import assert from "node:assert/strict";
import test from "node:test";

import { PIPELINE_KEYS, readPipeline } from "@/lib/tenders/pipeline";

test("empty custom fields mean not on the pipeline", () => {
  assert.deepEqual(readPipeline({}), {
    status: null,
    ownerId: null,
    notes: "",
    updatedAt: null,
    updatedBy: null,
  });
  assert.equal(readPipeline(null).status, null);
});

test("stored pipeline values are read back", () => {
  const state = readPipeline({
    [PIPELINE_KEYS.status]: "bidding",
    [PIPELINE_KEYS.ownerId]: 7,
    [PIPELINE_KEYS.notes]: "Need a JV partner",
    [PIPELINE_KEYS.updatedBy]: "Amina",
    procurementMethod: "Open tender",
  });
  assert.equal(state.status, "bidding");
  assert.equal(state.ownerId, 7);
  assert.equal(state.notes, "Need a JV partner");
  assert.equal(state.updatedBy, "Amina");
});

test("unknown or broken values are ignored", () => {
  const state = readPipeline({
    [PIPELINE_KEYS.status]: "archived",
    [PIPELINE_KEYS.ownerId]: "abc",
  });
  assert.equal(state.status, null);
  assert.equal(state.ownerId, null);
});
