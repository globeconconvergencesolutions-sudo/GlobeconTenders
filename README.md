# Globecon Tender Watch

Procurement tender tracking dashboard for Globecon service lines.

## Stack

- **Next.js 15** (App Router)
- **Auth.js / NextAuth** with RBAC
- **Neon PostgreSQL** + **Drizzle ORM**
- **Cloudinary** for document sources
- **World Bank API** live sync (+ cron endpoint for n8n)
- **Tender Yetu** Kenya tenders via WordPress REST API

## Setup

### 1. Install

```bash
pnpm install
```

### 2. Environment

Copy `.env.example` to `.env.local` and fill in:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Neon connection string |
| `AUTH_SECRET` | Session signing (`openssl rand -base64 32`) |
| `SYNC_CRON_SECRET` | Bearer token for `/api/sync/cron` |
| `CLOUDINARY_*` | Document upload storage (when ready) |
| `GMAIL_USER` | Gmail address for sending alert digests |
| `GMAIL_APP_PASSWORD` | Google App Password (16 chars, not your login password) |
| `GMAIL_FROM_NAME` | Display name in alert emails (optional) |
| `EMAIL_ALERTS_ENABLED` | Set `false` to disable outbound mail |
| `APP_URL` | Public app URL for links in emails |
| `SEED_SUPER_ADMIN_*` | Optional override for first admin user |

### 3. Database

Run the non-interactive upgrade (recommended for existing databases):

```bash
pnpm db:upgrade
pnpm db:seed
```

Databases created before multi-org support may still have a global
`UNIQUE (slug)` on `sources`, which stops a second org from installing a
catalog portal Globecon already has ("Failed query: insert into sources").
Check and fix it with:

```bash
pnpm db:fix-tenant-slugs           # dry run: shows what would change
pnpm db:fix-tenant-slugs --apply   # drops the global constraint; touches no rows
```

Prefer this over re-running `pnpm db:upgrade` on a live database: that script
also re-runs a one-shot backfill that recalculates every tender's Live/expired
state.

For brand-new empty databases you can still use `pnpm db:push`, but if Drizzle asks about column changes choose **create column** (first option), not rename. Example: for `source_id` in `sync_logs`, pick **`+ source_id create column`** — do not rename `source_count`.

### Cloudinary folder layout

Uploads land under your preset root `Globeconcs/`:

```
Globeconcs/
  sources/documents/{source-slug}/   ← tender PDFs/CSVs
  exports/                           ← future CSV exports
  tenders/attachments/               ← future per-tender files
```

Set in `.env.local`:

```env
CLOUDINARY_UPLOAD_PRESET=GlobeconTender
CLOUDINARY_ROOT_FOLDER=Globeconcs
```

Default super admin after seed:

- Email: `admin@globecon.com`
- Password: `Globecon@2026` (change immediately)

### 4. Dev server

```bash
pnpm dev
```

Sign in at `/login`.

## RBAC roles

| Role | Capabilities |
|------|-------------|
| **super_admin** | Everything including user management |
| **admin** | Manage sources, catalog, sync, delete custom entries |
| **analyst** | Add sources, upload documents, sync, save/export |
| **viewer** | Read-only dashboard access |

## Onboarding a new client

1. **Create the workspace.** The client signs up at `/signup`, or a platform
   admin uses **Platform → Create organization**. Both ask what the client
   bids for (construction, supplies, health, transport, ICT, …). Each choice
   is a starter pack in `lib/catalog/starter-packs.ts` that seeds service
   lines and keywords. Adding a pack for a new sector only means editing that
   file.
2. **Welcome email.** A new admin created from the Platform screen gets a
   welcome email carrying the client's brand. Its link opens
   `/login?workspace=<id>` with the workspace ID filled in.
3. **Matching rules.** **Settings → Matching** sets how many keyword hits a
   notice needs to reach Live. It also holds the *Technology work only*
   filter, which is for ICT firms like Globecon: it is on for orgs created
   before this setting existed and off for new non-tech orgs. Saving
   re-scores existing notices. More starter packs can be added there too.
4. **Sources.** The dashboard checklist opens the source catalog. Sources are
   added instantly, then fetched one at a time with progress shown. The trial
   plan's limit of 5 sources is explained rather than shown as an error.
   Custom RSS feeds are test-fetched before they are saved.
5. **Pipeline.** Open any tender (**Details & pipeline**) to set its status,
   owner and notes. **Pipeline** in the sidebar shows everything in progress.

Error messages shown in the app are plain sentences. SQL, parameters and stack
traces go to the server log only (`lib/api/friendly-error.ts`).

Raw portal fetches are shared across orgs for 5 minutes
(`lib/sync/fetch-cache.ts`), so many orgs syncing the same portal don't hit
its rate limit. Kenya PPIP allows 60 requests a minute per server.

`pnpm test` runs the unit tests.

## Sidebar filters

- **Sources** — toggle filters; `+` opens the **source catalog** (one-click install) or custom RSS/document
- **Service lines** — 17 Globecon lines seeded with keywords; add custom lines
- **Regions** — broad regions with expandable countries; filter by region and/or country
- **Empty checkbox selection** = show all (paginated 10 per page)
- **Checked items** = restrict results to those IDs

## Sync

Live adapters: **World Bank**, **Tender Yetu**, and **document uploads** (CSV, TXT, PDF parsed into tenders).

Document uploads via **Sources → Add → Document** are stored in Cloudinary and parsed automatically.

### Team management

Super admins and admins can open **Team** in the sidebar (`/admin/users`). Super admins can invite users and assign roles.

- **Manual**: Sync button on dashboard (analyst+) — shows per-source results
- **Automated**: POST `/api/sync/cron` with header `Authorization: Bearer <SYNC_CRON_SECRET>`

### Source catalog (popular portals)

Open **Sources → + → Catalog** to install portals in one click. Each install runs an immediate sync and stores **live URLs** on tender cards.

| Portal | Region | Sync |
|--------|--------|------|
| World Bank | Global | Live API |
| Tender Yetu | Kenya | Live WordPress API |
| Kenya PPIP (IFMIS) | Kenya | Live `tenders.go.ke` API |
| AfDB SPN / IFB | Africa | Live listing scrape |
| UNDP Africa / Global | Africa / Global | Live RSS feeds |
| UNGM | Global | Browse only (API registration required) |

Use **Add all featured** to install the main set automatically. `pnpm db:seed` also ensures featured sources are present.

### n8n (optional)

#### A) Trigger existing source sync
Use a Schedule Trigger → HTTP Request node:

- Method: `POST`
- URL: `https://your-domain.com/api/sync/cron`
- Header: `Authorization: Bearer YOUR_SYNC_CRON_SECRET`

#### B) Push crawled / email opportunities (recommended for HR job digests)
n8n parses jobs then posts them into GlobeTender:

- Method: `POST`
- URL: `{APP_URL}/api/ingest/opportunities?orgSlug=globecon`
- Header: `Authorization: Bearer YOUR_SYNC_CRON_SECRET`
- Body: send the **previous Code node JSON as-is**, e.g.

```json
[
  {
    "total_jobs": 11,
    "jobs": [
      {
        "page_title": "HR Officer at Example | Fuzu",
        "job_title": "HR Officer",
        "company": "Example",
        "application_url": "https://www.fuzu.com/kenya/jobs/example",
        "deadline": null,
        "source": "FUZU",
        "job_type": "HR Job",
        "deadline_status": "NO DEADLINE"
      }
    ]
  }
]
```

The API normalizes that shape automatically (no extra transform node required).

Discovery: `GET {APP_URL}/api/ingest/opportunities` with the same Bearer returns the live URL + field map.

## Email alerts (Gmail)

Alerts use **Gmail SMTP** with a Google **App Password** (requires 2-Step Verification on the Google account).

1. Google Account → **Security** → **2-Step Verification** → **App passwords**
2. Create an app password for “Mail”
3. Add to `.env.local`:

```env
GMAIL_USER=your-account@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
GMAIL_FROM_NAME=Globecon Tender Watch
EMAIL_ALERTS_ENABLED=true
APP_URL=https://your-domain.com
```

### What gets emailed

Each user can configure preferences on **Profile**:

- **Closing soon** — filtered open tenders nearing deadline (1–14 days)
- **High match** — tenders scoring above a threshold on Globecon service lines
- **After sync** — immediate digest when sync finds new high-match tenders

Digests respect each user’s **sidebar filters**. Duplicate alerts are suppressed per tender.

### Endpoints

| Endpoint | Purpose |
|----------|---------|
| `POST /api/alerts/test` | Send a test email to the signed-in user |
| `POST /api/alerts/cron` | Daily digest cron (Bearer `SYNC_CRON_SECRET`) |
| `GET /api/alerts/cron` | Recent digest log (Bearer `SYNC_CRON_SECRET`) |

Recommended n8n / scheduler flow:

1. `POST /api/sync/cron` — refresh tenders
2. `POST /api/alerts/cron` — send digests (also runs automatically after manual/cron sync when Gmail is configured)

Run `pnpm db:upgrade` after pulling to add notification preference columns and alert log tables.

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm dev` | Development server |
| `pnpm build` | Production build |
| `pnpm db:push` | Push schema to Neon |
| `pnpm db:seed` | Seed catalog + admin user |
