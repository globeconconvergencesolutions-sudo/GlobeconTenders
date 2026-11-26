/**
 * Find tender closing dates in free text.
 *
 * Handles the formats portals actually use, e.g.
 *   "Deadline: 9th Dec 2026"
 *   "on or before Thursday, 3rd December 2026 at 11:00AM"
 *   "not later than 12:00 p.m. local time on or before December, 23rd 2026"
 *   "on or before 10:00 AM hours local time on 08/12/2026"
 *   "Application Deadline: 01-Nov-27"
 *   "2026-12-08"
 *
 * Dates are read as local time at the portal (East Africa Time by default)
 * and returned as real UTC instants, so the same notice gives the same
 * deadline on a laptop in Nairobi and on a UTC server.
 */

const MONTH_PATTERN =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const DATE_PATTERNS: Array<{
  regex: RegExp;
  read: (match: RegExpExecArray) => { y: number; m: number; d: number; hh?: number; mm?: number } | null;
}> = [
  // 9th Dec 2026 · 3rd December, 2026 · 01-Nov-27 · 23 of March 2027
  {
    regex: new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.]*(?:of\\s+)?${MONTH_PATTERN}\\.?[\\s,\\-/.]*(\\d{4}|\\d{2})\\b`,
      "gi",
    ),
    read: (m) => ({ d: Number(m[1]), m: monthIndex(m[2]), y: fullYear(m[3]) }),
  },
  // December 23rd 2026 · December, 23rd 2026 · Dec 9, 2026
  {
    regex: new RegExp(
      `\\b${MONTH_PATTERN}\\.?[\\s,]*(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
      "gi",
    ),
    read: (m) => ({ m: monthIndex(m[1]), d: Number(m[2]), y: fullYear(m[3]) }),
  },
  // 2026-12-08 · 2026-12-08T10:00
  {
    regex: /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/g,
    read: (m) => ({
      y: Number(m[1]),
      m: Number(m[2]) - 1,
      d: Number(m[3]),
      hh: m[4] ? Number(m[4]) : undefined,
      mm: m[5] ? Number(m[5]) : undefined,
    }),
  },
  // 08/12/2026 · 8.12.2026 · 08-12-2026 (day first, as Kenyan and WB notices write it)
  {
    regex: /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/g,
    read: (m) => {
      let d = Number(m[1]);
      let month = Number(m[2]);
      if (month > 12 && d <= 12) [d, month] = [month, d];
      return { d, m: month - 1, y: Number(m[3]) };
    },
  },
];

/** Words that introduce a deadline. A date right after one of these wins. */
const KEYWORD =
  /\b(deadline|closing(?:\s+date)?|closes?\s+on|close\s+date|on\s+or\s+before|not\s+later\s+than|no\s+later\s+than|submission(?:\s+date)?|submitted\s+(?:by|before|on)|due\s+(?:date|on|by)|bids?\s+must\s+be|date\s+limite|avant\s+le|before|by)\b/gi;

const KEYWORD_REACH = 110;

function monthIndex(token: string): number {
  return MONTH_INDEX[token.slice(0, 3).toLowerCase()] ?? -1;
}

function fullYear(token: string): number {
  const year = Number(token);
  return token.length === 2 ? 2000 + year : year;
}

function readTime(window: string): { hh: number; mm: number } | null {
  if (/\bnoon\b|\bmid-?day\b/i.test(window)) return { hh: 12, mm: 0 };
  const twelve = window.match(
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])/i,
  );
  if (twelve) {
    let hh = Number(twelve[1]);
    const mm = twelve[2] ? Number(twelve[2]) : 0;
    const pm = /^p/i.test(twelve[3]);
    if (hh === 12) hh = pm ? 12 : 0;
    else if (pm) hh += 12;
    if (hh <= 23 && mm <= 59) return { hh, mm };
  }
  const military = window.match(/\b(\d{1,2})[:.](\d{2})\s*(?:hrs|hours|h\b)?/i) ??
    window.match(/\b(\d{2})(\d{2})\s*(?:hrs|hours)\b/i);
  if (military) {
    const hh = Number(military[1]);
    const mm = Number(military[2]);
    if (hh <= 23 && mm <= 59) return { hh, mm };
  }
  return null;
}

export type FindClosingDateOptions = {
  /**
   * Only accept dates near deadline wording. Avoids treating
   * "issued on May 27, 2026" as the bid deadline.
   */
  requireKeyword?: boolean;
  /** Portal's local UTC offset. Default +3 (East Africa Time). */
  utcOffsetHours?: number;
};

type Candidate = {
  date: Date;
  start: number;
  keywordDistance: number | null;
};

/** The closing date in the text, or null when none can be found. */
export function findClosingDate(
  text: string,
  options: FindClosingDateOptions = {},
): Date | null {
  const normalized = text
    .replace(/ /g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  const offset = options.utcOffsetHours ?? 3;

  const keywordEnds: number[] = [];
  KEYWORD.lastIndex = 0;
  let keyword: RegExpExecArray | null;
  while ((keyword = KEYWORD.exec(normalized)) !== null) {
    keywordEnds.push(keyword.index + keyword[0].length);
  }

  const candidates: Candidate[] = [];
  const taken: Array<[number, number]> = [];

  for (const pattern of DATE_PATTERNS) {
    pattern.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.regex.exec(normalized)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      // A span already read by an earlier, more specific pattern.
      if (taken.some(([a, b]) => start < b && end > a)) continue;

      const parts = pattern.read(match);
      if (!parts || parts.m < 0 || parts.m > 11) continue;
      if (parts.d < 1 || parts.d > 31 || parts.y < 2000 || parts.y > 2100) continue;

      const time =
        parts.hh !== undefined
          ? { hh: parts.hh, mm: parts.mm ?? 0 }
          : readTime(normalized.slice(end, end + 22)) ??
            readTime(normalized.slice(Math.max(0, start - 45), start));
      const hh = time?.hh ?? 23;
      const mm = time?.mm ?? (time ? 0 : 59);

      const utc = Date.UTC(parts.y, parts.m, parts.d, hh - offset, mm);
      const date = new Date(utc);
      // Reject impossible days such as 31 November.
      const check = new Date(Date.UTC(parts.y, parts.m, parts.d));
      if (check.getUTCDate() !== parts.d) continue;

      taken.push([start, end]);
      const before = keywordEnds.filter(
        (position) => position <= start && start - position <= KEYWORD_REACH,
      );
      candidates.push({
        date,
        start,
        keywordDistance: before.length ? start - Math.max(...before) : null,
      });
    }
  }

  const anchored = candidates
    .filter((candidate) => candidate.keywordDistance !== null)
    .sort((a, b) => a.keywordDistance! - b.keywordDistance! || a.start - b.start);
  if (anchored.length > 0) return anchored[0].date;
  if (options.requireKeyword || candidates.length === 0) return null;

  return candidates.sort((a, b) => a.start - b.start)[0].date;
}

/** Closing date from text, or `fallback` when none is found. */
export function parseClosingDate(
  text: string,
  fallback: Date,
  options: FindClosingDateOptions = {},
): Date {
  return findClosingDate(text, options) ?? fallback;
}
