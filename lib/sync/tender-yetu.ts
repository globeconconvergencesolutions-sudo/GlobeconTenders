import { findClosingDate } from "@/lib/sync/date-parser";
import { feedItemToTender, fetchFeedItems } from "@/lib/sync/generic-rss";
import {
  fetchRemote,
  isPortalError,
  PortalError,
  portalStatusError,
} from "@/lib/sync/remote";
import type { SyncTenderItem } from "@/lib/sync/types";

/**
 * Tender Yetu (tenderyetu.com) — a WordPress site of Kenyan tenders.
 *
 * The site sits behind Cloudflare, which refuses many cloud-server IPs
 * (Netlify included) with 403. The same posts are published through
 * Jetpack to WordPress.com's public API, which isn't behind the site's
 * Cloudflare, so we read from there first. If that ever fails we try the
 * site's own API, then its RSS feed.
 */
const PORTAL = "Tender Yetu";
const ENDPOINTS = [
  "https://public-api.wordpress.com/wp/v2/sites/www.tenderyetu.com/posts",
  "https://www.tenderyetu.com/wp-json/wp/v2/posts",
];
const RSS_FEED = "https://www.tenderyetu.com/feed/";
const PER_PAGE = 50;
const MAX_PAGES = 2;
/** Tenders Gazette PDF round-ups — not tenders themselves. */
const GAZETTE_CATEGORY = 7161;

type WpPost = {
  id: number;
  slug: string;
  link: string;
  date: string;
  title: { rendered: string };
  excerpt: { rendered: string };
  content?: { rendered: string };
  categories?: number[];
};

function decodeHtml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ");
}

function stripHtml(html: string): string {
  return decodeHtml(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function inferCategory(text: string): string {
  const haystack = text.toLowerCase();
  if (/\b(ict|software|digital|computer|ict equipment|network)\b/.test(haystack)) return "ICT";
  if (/insurance|medical cover|assurance|brokerage/.test(haystack)) return "Insurance";
  if (/construction|renovation|refurbishment|fencing|building|works|culvert|bridge|road/.test(haystack))
    return "Construction";
  if (/prequalification|pre-qualification|registration of suppliers/.test(haystack))
    return "Prequalification";
  if (/supply|delivery|goods|equipment/.test(haystack)) return "Supply";
  if (/consult|advisory|services|training|provision of/.test(haystack)) return "Services";
  return "Kenya Procurement";
}

function isTenderPost(post: WpPost): boolean {
  if (post.categories?.includes(GAZETTE_CATEGORY)) return false;
  if (/tenders-gazette|gazette-kenya/.test(post.slug)) return false;
  const title = stripHtml(post.title.rendered);
  return !/^download\b/i.test(title);
}

function toItem(post: WpPost): SyncTenderItem {
  const title = stripHtml(post.title.rendered);
  const excerpt = stripHtml(post.excerpt.rendered);
  const content = post.content ? stripHtml(post.content.rendered) : "";
  // WordPress dates are site-local (Nairobi) without an offset.
  const publishedAt = new Date(`${post.date}+03:00`);
  const published = Number.isNaN(publishedAt.getTime()) ? new Date() : publishedAt;

  const found =
    findClosingDate(excerpt) ?? findClosingDate(content.slice(0, 6000), { requireKeyword: true });
  const deadline =
    found ?? new Date(published.getTime() + 21 * 24 * 60 * 60 * 1000);

  return {
    referenceId: `ty-${post.id}`,
    title,
    description: excerpt || content.slice(0, 400) || undefined,
    category: inferCategory(`${post.slug} ${title}`),
    deadline,
    url: post.link,
    projectLabel: "Tender Yetu · Kenya",
    hasHardDeadline: Boolean(found),
  };
}

async function fetchFromEndpoint(endpoint: string): Promise<SyncTenderItem[]> {
  const items: SyncTenderItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = new URL(endpoint);
    url.searchParams.set("per_page", String(PER_PAGE));
    url.searchParams.set("page", String(page));
    url.searchParams.set("_fields", "id,slug,link,date,title,excerpt,content,categories");

    const response = await fetchRemote(
      url.toString(),
      { headers: { Accept: "application/json" } },
      { portal: PORTAL, timeoutMs: 20_000 },
    );
    if (response.status === 400 && page > 1) break; // past the last page
    if (!response.ok) throw portalStatusError(PORTAL, response.status, response);

    const posts = (await response.json()) as WpPost[];
    if (!Array.isArray(posts) || posts.length === 0) break;
    for (const post of posts) {
      if (isTenderPost(post)) items.push(toItem(post));
    }

    const totalPages = Number(response.headers.get("X-WP-TotalPages") ?? "1");
    if (page >= totalPages) break;
  }
  return items;
}

export async function fetchTenderYetuTenders(): Promise<SyncTenderItem[]> {
  const failures: PortalError[] = [];

  for (const endpoint of ENDPOINTS) {
    try {
      const items = await fetchFromEndpoint(endpoint);
      if (items.length > 0) return items;
    } catch (error) {
      if (!isPortalError(error)) throw error;
      failures.push(error);
    }
  }

  // Last resort: the RSS feed (fewer details, same notices and links).
  try {
    const feed = await fetchFeedItems(RSS_FEED, PORTAL);
    const items: SyncTenderItem[] = [];
    for (const entry of feed) {
      if (/tenders-gazette/i.test(entry.link) || /^download\b/i.test(entry.title)) continue;
      const tender = feedItemToTender(entry, "Tender Yetu · Kenya");
      if (!tender) continue;
      // Same id as the API path ("?p=64253" → ty-64253) so nothing duplicates.
      const postId = entry.guid?.match(/[?&]p=(\d+)/)?.[1];
      items.push(postId ? { ...tender, referenceId: `ty-${postId}` } : tender);
    }
    if (items.length > 0) return items;
  } catch (error) {
    if (isPortalError(error)) failures.push(error);
  }

  const rateLimited = failures.find((failure) => failure.kind === "rate_limited");
  throw (
    rateLimited ??
    failures[0] ??
    new PortalError({
      kind: "empty",
      portal: PORTAL,
      message: `${PORTAL} returned no tenders this time.`,
    })
  );
}
