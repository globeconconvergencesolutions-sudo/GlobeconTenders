import {
  fetchRemote,
  isPortalError,
  PortalError,
  portalStatusError,
} from "@/lib/sync/remote";
import { formatPortalTime } from "@/lib/sync/portal-time";
import { markPartial, type AdapterItems, type SyncTenderItem } from "@/lib/sync/types";

/**
 * Kenya PPIP (tenders.go.ke) — the endpoint the portal's own "Active tenders"
 * page uses. Newest first, 100 per page, only tenders still open.
 *
 * The site allows about 60 requests per IP per window, counting every
 * request (pages, scripts, API). We use at most MAX_PAGES requests per sync,
 * spaced out, and the shared portal cache means one sync serves every org.
 */
const API_BASE = "https://tenders.go.ke/api/active-tenders";
const PER_PAGE = 100;
const MAX_PAGES = 3;
const PAGE_GAP_MS = 600;
const PORTAL = "Kenya PPIP";

type PpipTender = {
  id: number;
  tender_ref: string | null;
  title: string;
  close_at: string | null;
  published_at?: string | null;
  description?: string | null;
  procurement_category?: { title?: string } | null;
  procurement_method?: { title?: string } | null;
  pe?: { name?: string } | null;
};

type PpipResponse = {
  current_page: number;
  last_page: number;
  total?: number;
  data: PpipTender[];
};

/** "2026-12-29 11:00:00" is Nairobi time (UTC+3). */
function parseNairobiTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;
  const [, y, m, d, hh = "23", mm = "59"] = match;
  const date = new Date(
    Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh) - 3, Number(mm)),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

async function fetchPage(page: number): Promise<PpipResponse> {
  const params = new URLSearchParams({
    sortby: "published_at",
    order: "desc",
    perpage: String(PER_PAGE),
    page: String(page),
  });
  const response = await fetchRemote(
    `${API_BASE}?${params.toString()}`,
    { headers: { Accept: "application/json" } },
    { portal: PORTAL, timeoutMs: 20_000 },
  );
  if (!response.ok) throw portalStatusError(PORTAL, response.status, response);
  const payload = (await response.json()) as PpipResponse;
  if (!Array.isArray(payload?.data)) {
    throw new PortalError({
      kind: "unavailable",
      portal: PORTAL,
      message: `${PORTAL} sent a reply we couldn't read.`,
    });
  }
  return payload;
}

function toItem(row: PpipTender, now: number): SyncTenderItem | null {
  const deadline = parseNairobiTime(row.close_at);
  if (!deadline || deadline.getTime() < now) return null;
  const title = row.title?.replace(/\s+/g, " ").trim();
  if (!title) return null;

  const buyer = row.pe?.name?.trim();
  const method = row.procurement_method?.title?.trim();
  const category = row.procurement_category?.title?.trim();
  const details = [
    buyer && `Buyer: ${buyer}`,
    method && `Method: ${method}`,
    row.tender_ref && `Ref: ${row.tender_ref}`,
    row.description?.trim(),
  ].filter(Boolean);

  const ref = (row.tender_ref?.trim() || `id-${row.id}`).replace(/\s+/g, "-");
  return {
    referenceId: `ppip-${ref}`.slice(0, 120),
    title,
    description: details.join(" · ") || undefined,
    category: category || "Kenya Government",
    deadline,
    url: `https://tenders.go.ke/tenders/${row.id}`,
    projectLabel: buyer ? `Kenya PPIP · ${buyer}` : "Kenya PPIP · IFMIS",
    status: "OPEN",
    hasHardDeadline: true,
  };
}

export async function fetchKenyaPpipTenders(): Promise<AdapterItems> {
  const now = Date.now();
  const pages: PpipResponse[] = [];
  let stoppedEarly: PortalError | null = null;

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    if (page > 1) await new Promise((resolve) => setTimeout(resolve, PAGE_GAP_MS));
    try {
      const result = await fetchPage(page);
      pages.push(result);
      if (page >= (result.last_page || 1) || result.data.length < PER_PAGE) break;
    } catch (error) {
      if (page === 1 || !isPortalError(error)) throw error;
      // Keep the newest pages we already have; the rest wait for next sync.
      stoppedEarly = error;
      break;
    }
  }

  const seen = new Set<string>();
  const items: SyncTenderItem[] = [];
  for (const page of pages) {
    for (const row of page.data) {
      const item = toItem(row, now);
      if (!item || seen.has(item.referenceId)) continue;
      seen.add(item.referenceId);
      items.push(item);
    }
  }

  if (items.length === 0) {
    throw new PortalError({
      kind: "empty",
      portal: PORTAL,
      message: `${PORTAL} returned no open tenders this time.`,
    });
  }
  if (stoppedEarly) {
    const resume = stoppedEarly.retryAt
      ? ` after ${formatPortalTime(stoppedEarly.retryAt)}`
      : " on the next sync";
    const reason =
      stoppedEarly.kind === "rate_limited"
        ? `${PORTAL} asked us to slow down`
        : `${PORTAL} stopped answering`;
    return markPartial(items, {
      message: `${reason} after the newest ${items.length} tenders. Those are in; the rest come${resume}.`,
      retryAt: stoppedEarly.retryAt,
    });
  }
  return items;
}
