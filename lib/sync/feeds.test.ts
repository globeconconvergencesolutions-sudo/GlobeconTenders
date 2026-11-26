import assert from "node:assert/strict";
import test from "node:test";

import { parseAfdbListing } from "@/lib/sync/afdb-procurement";
import { feedItemToTender } from "@/lib/sync/generic-rss";
import { parseRssFeed } from "@/lib/sync/rss-parser";

const NOW = Date.parse("2026-11-26T09:00:00Z");

const UNDP = `<?xml version="1.0" encoding="ISO-8859-1" ?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:undpprocnot="x" xmlns="http://purl.org/rss/1.0/">
<items><rdf:Seq><rdf:li rdf:resource="a" /></rdf:Seq></items>
<item rdf:about="https://procurement-notices.undp.org/view_negotiation.cfm?nego_id=50789">
  <title>UNDP-CAF-00512 - FOURNITURE ET LIVRAISON - CENTRAL AFRICAN REPUBLIC      </title>
  <description>Application Deadline: 01-Nov-27</description>
  <link>https://procurement-notices.undp.org/view_negotiation.cfm?nego_id=50789</link>
  <dc:date>2026-10-16T00:00:00-05:00</dc:date>
  <undpprocnot:duty_station_cty>CENTRAL AFRICAN REPUBLIC      </undpprocnot:duty_station_cty>
  <undpprocnot:deadline>2027-11-01T00:00:00-05:00</undpprocnot:deadline>
</item>
<item rdf:about="https://procurement-notices.undp.org/view_notice.cfm?notice_id=97928">
  <title>COMMENT S'ENREGISTRER, TROUVER DES OFFRES</title>
  <link>https://procurement-notices.undp.org/view_notice.cfm?notice_id=97928</link>
  <undpprocnot:deadline>2027-12-31T00:00:00-05:00</undpprocnot:deadline>
</item>
<item rdf:about="https://procurement-notices.undp.org/view_notice.cfm?notice_id=91568">
  <title>Demande de prix pinned forever</title>
  <link>https://procurement-notices.undp.org/view_notice.cfm?notice_id=91568</link>
  <undpprocnot:deadline>2037-06-10T00:00:00-05:00</undpprocnot:deadline>
</item>
<item rdf:about="https://procurement-notices.undp.org/view_notice.cfm?notice_id=1">
  <title>Closed long ago</title>
  <link>https://procurement-notices.undp.org/view_notice.cfm?notice_id=1</link>
  <undpprocnot:deadline>2022-06-24T00:00:00-05:00</undpprocnot:deadline>
</item>
</rdf:RDF>`;

test("UNDP structured deadline and country are used", () => {
  const items = parseRssFeed(UNDP);
  assert.equal(items.length, 4);
  const tender = feedItemToTender(items[0], "UNDP Africa", NOW);
  assert.ok(tender);
  assert.equal(tender.deadline.toISOString(), "2027-11-01T05:00:00.000Z");
  assert.equal(tender.hasHardDeadline, true);
  assert.match(tender.description ?? "", /Country: CENTRAL AFRICAN REPUBLIC/);
  assert.equal(tender.referenceId, "rss-view_negotiation.cfm-50789");
});

test("guides, far-future pins and long-closed notices are dropped", () => {
  const items = parseRssFeed(UNDP);
  assert.equal(feedItemToTender(items[1], "UNDP", NOW), null);
  assert.equal(feedItemToTender(items[2], "UNDP", NOW), null);
  assert.equal(feedItemToTender(items[3], "UNDP", NOW), null);
});

test("a feed item without any date gets an estimate, marked as such", () => {
  const [item] = parseRssFeed(
    `<rss><channel><item><title>Supply of seeds</title><link>https://x.org/t/1</link><pubDate>Mon, 23 Nov 2026 10:00:00 +0300</pubDate></item></channel></rss>`,
  );
  const tender = feedItemToTender(item, "Feed", NOW);
  assert.equal(tender?.hasHardDeadline, false);
});

const AFDB = `
<div class="view view-latest"><a href="/en/documents/spn-sidebar-1">SPN - Sidebar - Not this one</a></div>
<div class="view view-corporate-procurement view-id-corporate_procurement"><div class="view-content">
 <div class="views-field views-field-field-publication-date"><span content="2026-11-25T00:00:00+00:00">25-Nov-2026</span></div>
 <div class="views-field views-field-title"><span class="field-content"><a href="/en/documents/aoi-burkina-faso-travaux-98903">AOI - Burkina Faso - Travaux d&#8217;aménagement</a></span></div>
 <div class="views-field views-field-field-publication-date"><span content="2026-11-24T00:00:00+00:00">24-Nov-2026</span></div>
 <div class="views-field views-field-title"><span class="field-content"><a href="/en/documents/spn-zimbabwe-supply-98884">SPN - Zimbabwe - Supply of kits</a></span></div>
</div><div class="view-footer"></div></div>
<a href="/en/documents/spn-footer-2">SPN - Footer - Not this one</a>`;

test("AfDB reads only the main listing, French notices included", () => {
  const rows = parseAfdbListing(AFDB, "https://www.afdb.org");
  assert.deepEqual(
    rows.map((row) => row.url),
    [
      "https://www.afdb.org/en/documents/aoi-burkina-faso-travaux-98903",
      "https://www.afdb.org/en/documents/spn-zimbabwe-supply-98884",
    ],
  );
  assert.equal(rows[0].title, "AOI - Burkina Faso - Travaux d’aménagement");
});
