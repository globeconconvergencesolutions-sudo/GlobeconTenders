import { fetchRemote, PortalError, portalStatusError } from "@/lib/sync/remote";
import type { SyncTenderItem } from "@/lib/sync/types";

/**
 * African Development Bank procurement listings (afdb.org).
 *
 * Each listing page ("Specific Procurement Notices", "Invitation for Bids")
 * shows 18 notices in a `view-corporate-procurement` block. The same page
 * also has a "latest documents" sidebar, which used to leak SPN links into
 * the IFB source — so we only read rows inside the main block.
 *
 * Closing dates are only in the attached notice documents, not the HTML.
 * We estimate one from the publication date and mark it as an estimate
 * (hasHardDeadline: false) so the app never presents it as the real date.
 */
const PORTAL = "AfDB";
const PAGES = 2;
const ESTIMATED_DAYS = 30;

type AfdbListingRow = {
  title: string;
  url: string;
  publishedAt?: Date;
};

const NOTICE_TYPES: Record<string, string> = {
  spn: "Specific Procurement Notice",
  gpn: "General Procurement Notice",
  ifb: "Invitation for Bids",
  rfb: "Request for Bids",
  eoi: "Expression of Interest",
  rfp: "Request for Proposals",
  aoi: "Appel d'offres international",
  aon: "Appel d'offres national",
  aao: "Avis d'appel d'offres",
  ami: "Avis à manifestation d'intérêt",
  asp: "Avis spécifique de passation",
};

function decodeHtml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&rsquo;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/** Only the main listing block, never sidebars or footers. */
function mainListing(html: string): string {
  const start = html.indexOf("view-corporate-procurement");
  if (start < 0) return "";
  const footer = html.indexOf("view-footer", start);
  const pager = html.indexOf('class="pager', start);
  const ends = [footer, pager].filter((index) => index > start);
  return html.slice(start, ends.length ? Math.min(...ends) : start + 120_000);
}

export function parseAfdbListing(html: string, baseUrl: string): AfdbListingRow[] {
  const block = mainListing(html);
  const rows: AfdbListingRow[] = [];
  const seen = new Set<string>();
  const pattern =
    /content="(\d{4}-\d{2}-\d{2}T[^"]+)"[\s\S]{0,800}?views-field-title[\s\S]{0,200}?href="(\/en\/documents\/[a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(block)) !== null) {
    const path = match[2];
    if (seen.has(path)) continue;
    seen.add(path);
    const title = decodeHtml(match[3].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    const publishedAt = new Date(match[1]);
    rows.push({
      title,
      url: `${baseUrl}${path}`,
      publishedAt: Number.isNaN(publishedAt.getTime()) ? undefined : publishedAt,
    });
  }
  return rows;
}

function noticeType(slug: string): string | null {
  const prefix = slug.split("-")[0]?.toLowerCase() ?? "";
  return NOTICE_TYPES[prefix] ?? null;
}

function inferCategory(title: string): string {
  const lower = title.toLowerCase();
  if (/consult|audit|advisory|services de consultant|étude/.test(lower)) return "Consultancy";
  if (/construction|road|works|rehabilitation|drilling|travaux|aménagement/.test(lower))
    return "Construction";
  if (/supply|delivery|equipment|devices|fourniture|équipement/.test(lower)) return "Supply";
  if (/recruit|individual consultant|services/.test(lower)) return "Services";
  return "AfDB Procurement";
}

function countryFromTitle(title: string): string | null {
  // "SPN - Zimbabwe - Supply of …" / "AOI - Burkina Faso - Travaux …"
  const parts = title.split(/\s+-\s+/);
  return parts.length >= 3 ? parts[1].trim() : null;
}

function fetchAfdbPage(url: string) {
  return fetchRemote(
    url,
    { headers: { Accept: "text/html,application/xhtml+xml", "Accept-Language": "en" } },
    { portal: PORTAL, timeoutMs: 20_000 },
  );
}

export async function fetchAfdbProcurementTenders(
  listingUrl: string,
): Promise<SyncTenderItem[]> {
  const baseUrl = new URL(listingUrl).origin;
  const rows: AfdbListingRow[] = [];

  for (let page = 0; page < PAGES; page += 1) {
    const url = new URL(listingUrl);
    if (page > 0) url.searchParams.set("page", String(page));
    let response = await fetchAfdbPage(url.toString());
    // AfDB's Cloudflare throttles bursts with an occasional 403 that clears
    // within seconds. One patient retry, never more.
    if (response.status === 403) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      response = await fetchAfdbPage(url.toString());
    }
    if (!response.ok) {
      if (page > 0) break; // keep page one
      throw portalStatusError(PORTAL, response.status, response);
    }
    const pageRows = parseAfdbListing(await response.text(), baseUrl);
    if (pageRows.length === 0) break;
    rows.push(...pageRows);
    if (page + 1 < PAGES) await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  if (rows.length === 0) {
    throw new PortalError({
      kind: "empty",
      portal: PORTAL,
      message: `${PORTAL} changed its listing page and we couldn't read the notices.`,
    });
  }

  const seen = new Set<string>();
  const items: SyncTenderItem[] = [];
  for (const row of rows) {
    const slug = row.url.split("/").pop() ?? row.title;
    const referenceId = `afdb-${slug}`.slice(0, 120);
    if (seen.has(referenceId)) continue;
    seen.add(referenceId);

    const publishedAt = row.publishedAt ?? new Date();
    const type = noticeType(slug);
    const country = countryFromTitle(row.title);
    items.push({
      referenceId,
      title: row.title,
      description:
        [
          type,
          country && `Country: ${country}`,
          `Published ${publishedAt.toISOString().slice(0, 10)}`,
          "Closing date is in the notice document.",
        ]
          .filter(Boolean)
          .join(" · ") || row.title,
      category: inferCategory(row.title),
      deadline: new Date(publishedAt.getTime() + ESTIMATED_DAYS * 24 * 60 * 60 * 1000),
      url: row.url,
      projectLabel: country ? `AfDB · ${country}` : "African Development Bank",
      hasHardDeadline: false,
    });
  }
  return items;
}
