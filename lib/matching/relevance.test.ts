import assert from "node:assert/strict";
import test from "node:test";

import type { ServiceLine } from "@/lib/db/schema";
import { normalizeRelevanceSettings } from "@/lib/db/schema";
import { keywordOccurs, scoreOpportunity } from "@/lib/matching";
import { refineMatchScore } from "@/lib/matching/relevance";
import { getStarterPack } from "@/lib/catalog/starter-packs";

function lines(
  ...defs: Array<[string, string[]]>
): ServiceLine[] {
  return defs.map(([name, keywords], index) => ({
    id: index + 1,
    orgId: 1,
    name,
    slug: name.toLowerCase().replace(/\W+/g, "-"),
    keywords,
    isBuiltIn: true,
    archivedAt: null,
    createdById: null,
    createdAt: new Date(),
  }));
}

test("construction notices reach Live for orgs without the tech filter", () => {
  const construction = lines(["Building", ["construction of", "civil works"]]);
  const text = "Proposed construction of a classroom block and civil works";
  const scored = scoreOpportunity(text, construction);
  assert.equal(scored.rawTopScore, 20);
  assert.equal(scored.topScore, 20);
  assert.equal(scored.reason, null);
});

test("the tech filter still demotes civil works for tech-focused orgs", () => {
  const construction = lines(["Building", ["construction of", "civil works"]]);
  const text = "Proposed construction of a classroom block and civil works";
  const scored = scoreOpportunity(text, construction, {
    requireTechSignal: true,
  });
  assert.equal(scored.rawTopScore, 20);
  assert.equal(scored.topScore, 0);
  assert.match(scored.reason ?? "", /tech signal/);
});

test("tech filter keeps a notice that has a technology signal", () => {
  const result = refineMatchScore(10, "Supply of ERP software licences", {
    requireTechSignal: true,
  });
  assert.equal(result.score, 10);
});

test("a single keyword hit passes when the tech filter is off", () => {
  assert.equal(refineMatchScore(10, "Supply of fertilizer").score, 10);
  assert.equal(
    refineMatchScore(10, "Supply of fertilizer", { requireTechSignal: true })
      .score,
    0,
  );
});

test("no keyword match is always zero", () => {
  const result = refineMatchScore(0, "anything");
  assert.equal(result.score, 0);
  assert.equal(result.reason, "No service-line keyword match");
});

test("keywords match whole words only", () => {
  assert.equal(keywordOccurs("landscaping works", "LAN"), false);
  assert.equal(keywordOccurs("local LAN upgrade", "LAN"), true);
  assert.equal(keywordOccurs("monitoring and   evaluation", "monitoring and evaluation"), true);
});

test("stored settings without the new key keep the old behaviour", () => {
  assert.deepEqual(normalizeRelevanceSettings({ minMatchScore: 10 }), {
    minMatchScore: 10,
    requireTechSignal: true,
  });
  assert.deepEqual(
    normalizeRelevanceSettings({ minMatchScore: 999, requireTechSignal: false }),
    { minMatchScore: 100, requireTechSignal: false },
  );
  assert.equal(normalizeRelevanceSettings(null).minMatchScore, 10);
});

test("starter pack keywords find realistic notices", () => {
  const cases: Array<[string, string]> = [
    ["construction-works", "Upgrading to bitumen standard of Kisumu road"],
    ["transport-logistics", "Provision of clearing and forwarding services"],
    ["health-medical", "Supply of medical supplies and laboratory reagents"],
    ["security-facilities", "Provision of security services for HQ"],
    ["agriculture-food", "Supply and delivery of certified seeds"],
  ];
  for (const [packId, title] of cases) {
    const pack = getStarterPack(packId);
    assert.ok(pack, packId);
    const scored = scoreOpportunity(
      title,
      lines(...pack.serviceLines.map((l) => [l.name, l.keywords] as [string, string[]])),
    );
    assert.ok(scored.topScore >= 10, `${packId} should match "${title}"`);
  }
});
