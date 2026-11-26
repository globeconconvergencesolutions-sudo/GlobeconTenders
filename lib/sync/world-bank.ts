import { findClosingDate } from "@/lib/sync/date-parser";
import { worldBankNoticeUrl } from "@/lib/sync/notice-urls";
import { fetchRemote, portalStatusError } from "@/lib/sync/remote";
import type { SyncTenderItem } from "@/lib/sync/types";

/**
 * World Bank procurement notices API (search.worldbank.org).
 *
 * Each notice carries its real closing date in `submission_deadline_date`
 * + `submission_deadline_time` (local time in the borrower country), so we
 * read that instead of guessing from the notice text. The text is only a
 * fallback for the few notices without it.
 */
const WORLD_BANK_PROCUREMENT_URL =
  "https://search.worldbank.org/api/v2/procnotices";
const PORTAL = "World Bank";

const OPEN_NOTICE_QUERIES = [
  "Invitation for Bids",
  "Request for Expression of Interest",
];

const AWARD_TYPE = /contract award/i;
const ROWS_PER_QUERY = 100;

const FIELDS = [
  "id",
  "bid_description",
  "project_name",
  "notice_type",
  "notice_status",
  "notice_text",
  "submission_date",
  "noticedate",
  "submission_deadline_date",
  "submission_deadline_time",
  "project_ctry_name",
  "bid_reference_no",
  "contact_organization",
  "procurement_method_name",
  "url",
].join(",");

type WorldBankNotice = {
  id?: string;
  bid_description?: string;
  project_name?: string;
  notice_type?: string;
  notice_status?: string;
  notice_text?: string;
  submission_date?: string;
  noticedate?: string;
  submission_deadline_date?: string;
  submission_deadline_time?: string;
  project_ctry_name?: string;
  bid_reference_no?: string;
  contact_organization?: string;
  procurement_method_name?: string;
  url?: string;
};

/** UTC offsets for common borrower countries (deadline times are local). */
const COUNTRY_UTC_OFFSET: Record<string, number> = {
  kenya: 3, uganda: 3, tanzania: 3, ethiopia: 3, somalia: 3, eritrea: 3,
  djibouti: 3, madagascar: 3, comoros: 3,
  rwanda: 2, burundi: 2, malawi: 2, zambia: 2, zimbabwe: 2, mozambique: 2,
  "south africa": 2, botswana: 2, lesotho: 2, eswatini: 2, egypt: 2,
  sudan: 2, "south sudan": 2, "congo, democratic republic of": 1,
  nigeria: 1, cameroon: 1, chad: 1, niger: 1, angola: 1, congo: 1,
  gabon: 1, "central african republic": 1, benin: 1, tunisia: 1,
  morocco: 1, algeria: 1,
  ghana: 0, senegal: 0, "cote d'ivoire": 0, "côte d'ivoire": 0, mali: 0,
  "burkina faso": 0, guinea: 0, "sierra leone": 0, liberia: 0, togo: 0,
  gambia: 0, mauritania: 0, "cabo verde": -1,
};

function utcOffsetFor(country?: string): number {
  if (!country) return 0;
  return COUNTRY_UTC_OFFSET[country.trim().toLowerCase()] ?? 0;
}

function stripNoticeHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&rsquo;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&ndash;/gi, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function publishedAt(notice: WorldBankNotice): Date {
  if (notice.submission_date) {
    const parsed = new Date(notice.submission_date);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

/** "2026-12-08T00:00:00Z" + "10:00" in Tanzania → 2026-12-08 07:00 UTC. */
function structuredDeadline(notice: WorldBankNotice): Date | null {
  const day = notice.submission_deadline_date?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!day) return null;
  const time = notice.submission_deadline_time?.match(/^(\d{1,2})[:.](\d{2})/);
  const hh = time ? Number(time[1]) : 23;
  const mm = time ? Number(time[2]) : 59;
  const offset = utcOffsetFor(notice.project_ctry_name);
  const date = new Date(
    Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]), hh - offset, mm),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function toSyncItem(notice: WorldBankNotice): SyncTenderItem | null {
  if (!notice.id || !(notice.bid_description || notice.project_name)) {
    return null;
  }
  if (AWARD_TYPE.test(notice.notice_type ?? "")) return null;

  const published = publishedAt(notice);
  const noticeUrl = worldBankNoticeUrl(String(notice.id), notice.url);
  const country = notice.project_ctry_name?.trim();

  const structured = structuredDeadline(notice);
  const fromText = structured
    ? null
    : findClosingDate(stripNoticeHtml(notice.notice_text ?? ""), {
        requireKeyword: true,
        utcOffsetHours: utcOffsetFor(country),
      });
  const deadline =
    structured ??
    fromText ??
    new Date(published.getTime() + 30 * 24 * 60 * 60 * 1000);

  const details = [
    notice.project_name && `Project: ${notice.project_name}`,
    notice.contact_organization && `Buyer: ${notice.contact_organization}`,
    notice.procurement_method_name && `Method: ${notice.procurement_method_name}`,
    notice.bid_reference_no && `Ref: ${notice.bid_reference_no}`,
    country && `Country: ${country}`,
  ].filter(Boolean);

  return {
    referenceId: String(notice.id),
    title: notice.bid_description ?? notice.project_name ?? "Untitled notice",
    description: details.join(" · ") || undefined,
    category: notice.notice_type ?? "Development",
    deadline,
    url: noticeUrl,
    projectLabel: country ? `World Bank · ${country}` : "World Bank Project",
    status: notice.notice_status ?? "OPEN",
    hasHardDeadline: Boolean(structured ?? fromText),
  };
}

async function fetchWorldBankQuery(qterm: string): Promise<WorldBankNotice[]> {
  const url = new URL(WORLD_BANK_PROCUREMENT_URL);
  url.searchParams.set("format", "json");
  url.searchParams.set("rows", String(ROWS_PER_QUERY));
  url.searchParams.set("qterm", qterm);
  url.searchParams.set("fl", FIELDS);
  url.searchParams.set("srt", "submission_date desc");

  const response = await fetchRemote(
    url.toString(),
    { headers: { Accept: "application/json" } },
    { portal: PORTAL, timeoutMs: 20_000 },
  );

  if (!response.ok) {
    throw portalStatusError(PORTAL, response.status, response);
  }

  const payload = (await response.json()) as {
    documents?: Record<string, WorldBankNotice>;
    procnotices?: WorldBankNotice[];
  };

  return (
    payload.procnotices ??
    (payload.documents ? Object.values(payload.documents) : [])
  );
}

export async function fetchWorldBankTenders(): Promise<SyncTenderItem[]> {
  // Sequential: two quick calls are kinder to the API than a burst.
  const batches: WorldBankNotice[][] = [];
  for (const qterm of OPEN_NOTICE_QUERIES) {
    batches.push(await fetchWorldBankQuery(qterm));
  }

  const seen = new Set<string>();
  const items: SyncTenderItem[] = [];
  const staleCutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;

  for (const notice of batches.flat()) {
    const item = toSyncItem(notice);
    if (!item || seen.has(item.referenceId)) continue;
    if (item.hasHardDeadline && item.deadline.getTime() < staleCutoff) continue;
    seen.add(item.referenceId);
    items.push(item);
  }

  return items;
}
