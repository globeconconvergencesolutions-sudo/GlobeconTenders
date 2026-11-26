import assert from "node:assert/strict";
import test from "node:test";

import { findClosingDate, parseClosingDate } from "@/lib/sync/date-parser";

/** Format as East Africa Time for readable assertions. */
function eat(date: Date | null): string | null {
  if (!date) return null;
  return new Date(date.getTime() + 3 * 3600_000).toISOString().slice(0, 16);
}

const cases: Array<[string, string | null]> = [
  ["Mwito D.T. Sacco invites applications. Application Fee: Kshs 2,000. Deadline: 9th Dec 2026", "2026-12-09T23:59"],
  ["Submission Deadline: On or before Thursday, 3rd December 2026 at 11:00AM. Submission Address", "2026-12-03T11:00"],
  ["Bids must be delivered to the address below not later than 12:00 p.m. local time on or before 23rd December, 2026 .", "2026-12-23T12:00"],
  ["not later than 12:00 p.m. local time on or before December, 23rd 2026 . Electronic Bidding", "2026-12-23T12:00"],
  ["Bids must be submitted electronically through NeST on or before 10:00 AM hours local time on 08/12/2026. Bid(s) will be opened promptly at 10:30", "2026-12-08T10:00"],
  ["Application Deadline: 01-Nov-27", "2027-11-01T23:59"],
  ["Deadline: 4th December 2026 at 10:00 AM.", "2026-12-04T10:00"],
  ["Closing date 2026-12-08", "2026-12-08T23:59"],
  ["Issued on May 27, 2026. Closing date: 15th June 2026 at 1000hrs", "2026-06-15T10:00"],
  ["No dates here at all", null],
];

for (const [text, expected] of cases) {
  test(`reads: ${text.slice(0, 60)}`, () => {
    assert.equal(eat(findClosingDate(text)), expected);
  });
}

test("requireKeyword ignores dates without deadline wording", () => {
  assert.equal(findClosingDate("Issued on 27 May 2026", { requireKeyword: true }), null);
  assert.equal(eat(findClosingDate("Issued on 27 May 2026")), "2026-05-27T23:59");
});

test("impossible dates are rejected", () => {
  assert.equal(findClosingDate("Deadline: 31st November 2026"), null);
});

test("result is the same instant whatever the server timezone", () => {
  const date = findClosingDate("Deadline: 9th Dec 2026 at 10:00 AM");
  assert.equal(date?.toISOString(), "2026-12-09T07:00:00.000Z");
});

test("parseClosingDate falls back when nothing is found", () => {
  const fallback = new Date("2030-01-01T00:00:00Z");
  assert.equal(parseClosingDate("nothing", fallback), fallback);
});
