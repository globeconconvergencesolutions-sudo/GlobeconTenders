import { findClosingDate } from "@/lib/sync/date-parser";
import { fetchRemote, PortalError, portalStatusError } from "@/lib/sync/remote";
import { parseRssFeed, type RssItem } from "@/lib/sync/rss-parser";
import type { SyncTenderItem } from "@/lib/sync/types";

const FETCH_HEADERS = {
  Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8",
};

/** Feeds can be long (UNDP Africa has ~150 items); keep a sensible cap. */
const MAX_ITEMS = 200;
/** Drop notices whose closing date passed long ago (pinned how-to posts etc.). */
const STALE_AFTER_MS = 14 * 24 * 60 * 60 * 1000;
/** Pinned notices with far-future "deadlines" are guides, not tenders. */
const MAX_FUTURE_MS = 400 * 24 * 60 * 60 * 1000;
const NOT_A_TENDER =
  /\b(how to (register|apply|submit)|comment s['’]enregistrer|user guide|guide (for|to) (suppliers|bidders)|tutorial|webinar)\b/i;

/** Estimate used only when a notice states no closing date at all. */
const ESTIMATED_DAYS = 21;

function inferCategory(title: string, description?: string): string {
  const haystack = `${title} ${description ?? ""}`.toLowerCase();
  if (/\b(ict|software|digital|devices|computer)\b/.test(haystack)) return "ICT";
  if (/construction|works|building|road|infrastructure|travaux/.test(haystack))
    return "Construction";
  if (/consult|advisory|services|training/.test(haystack)) return "Services";
  if (/supply|delivery|goods|fourniture|procurement/.test(haystack)) return "Supply";
  return "Procurement";
}

export function referenceFromLink(
  link: string,
  title: string,
  guid?: string,
): string {
  if (guid && !/^https?:\/\//i.test(guid)) {
    return guid.slice(0, 120);
  }

  try {
    const url = new URL(link);
    const slug = url.pathname.split("/").filter(Boolean).pop() ?? "item";
    const noticeId =
      url.searchParams.get("notice_id") ??
      url.searchParams.get("nego_id") ??
      url.searchParams.get("id");
    if (noticeId) return `${slug}-${noticeId}`.slice(0, 120);
    if (url.search) {
      return `${slug}-${url.searchParams.toString()}`.slice(0, 120);
    }
    if (slug && !/\.cfm$/i.test(slug)) return slug.slice(0, 120);
  } catch {
    // fall through
  }

  return title.slice(0, 80).replace(/\s+/g, "-").toLowerCase();
}

/** Decode using the charset the feed declares (UNDP sends ISO-8859-1). */
function decodeFeed(bytes: ArrayBuffer, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 200));
  const declared =
    contentType?.match(/charset=([\w-]+)/i)?.[1] ??
    head.match(/encoding=["']([\w-]+)["']/i)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(declared.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Download and parse a feed into raw items. */
export async function fetchFeedItems(
  feedUrl: string,
  portal = "The feed",
): Promise<RssItem[]> {
  // Large feeds (UNDP global is ~600 KB) need longer than an API call.
  const response = await fetchRemote(
    feedUrl,
    { headers: FETCH_HEADERS },
    { timeoutMs: 30_000, portal },
  );
  if (!response.ok) throw portalStatusError(portal, response.status, response);

  const xml = decodeFeed(await response.arrayBuffer(), response.headers.get("content-type"));
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) {
    throw new PortalError({
      kind: "unavailable",
      portal,
      message: `${portal} didn't send a feed (it may be showing a block or error page).`,
    });
  }
  return parseRssFeed(xml);
}

function feedDeadline(item: RssItem): { date: Date; hard: boolean } | null {
  if (item.deadline) {
    const structured = new Date(item.deadline);
    if (!Number.isNaN(structured.getTime())) return { date: structured, hard: true };
    const parsed = findClosingDate(item.deadline);
    if (parsed) return { date: parsed, hard: true };
  }
  const found = findClosingDate(`${item.title} ${item.description ?? ""}`, {
    requireKeyword: true,
  });
  return found ? { date: found, hard: true } : null;
}

export function feedItemToTender(
  item: RssItem,
  projectLabel: string,
  now = Date.now(),
): SyncTenderItem | null {
  if (NOT_A_TENDER.test(item.title)) return null;
  const deadline = feedDeadline(item);
  if (deadline && deadline.date.getTime() < now - STALE_AFTER_MS) return null;
  if (deadline && deadline.date.getTime() > now + MAX_FUTURE_MS) return null;

  const published = item.pubDate ? new Date(item.pubDate) : new Date(now);
  const publishedAt = Number.isNaN(published.getTime()) ? new Date(now) : published;
  const description = [item.country && `Country: ${item.country}`, item.description]
    .filter(Boolean)
    .join(" · ");

  return {
    referenceId: `rss-${referenceFromLink(item.link, item.title, item.guid)}`.slice(0, 120),
    title: item.title,
    description: description || undefined,
    category: inferCategory(item.title, item.description),
    deadline:
      deadline?.date ??
      new Date(publishedAt.getTime() + ESTIMATED_DAYS * 24 * 60 * 60 * 1000),
    url: item.link,
    projectLabel,
    hasHardDeadline: deadline?.hard ?? false,
  };
}

export async function fetchGenericRssTenders(
  feedUrl: string,
  projectLabel = "RSS Feed",
): Promise<SyncTenderItem[]> {
  const items = await fetchFeedItems(feedUrl, projectLabel);
  const now = Date.now();
  const tenders: SyncTenderItem[] = [];
  for (const item of items.slice(0, MAX_ITEMS)) {
    const tender = feedItemToTender(item, projectLabel, now);
    if (tender) tenders.push(tender);
  }
  return tenders;
}
