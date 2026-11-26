import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  Hash,
  MapPin,
  Tag,
} from "lucide-react";

import { EnglishReading } from "@/components/tenders/english-reading";
import { TenderPipelinePanel } from "@/components/tenders/tender-pipeline-panel";
import { canSaveTenders } from "@/lib/auth/permissions";
import { getSessionUser } from "@/lib/auth/session";
import {
  formatCountdownLabel,
  listingStateBadgeLabel,
  type ListingState,
} from "@/lib/tenders/lifecycle";
import {
  getTenderDetail,
  listActiveTeamMembers,
} from "@/lib/tenders/pipeline-server";
import { getOrgContext } from "@/lib/tenant/org-context";
import { formatDeadline } from "@/lib/utils";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function TenderDetailPage({ params }: PageProps) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const tenderId = Number(id);
  if (!Number.isInteger(tenderId) || tenderId <= 0) notFound();

  const [tender, members, orgContext] = await Promise.all([
    getTenderDetail(user.orgId, tenderId),
    listActiveTeamMembers(user.orgId),
    getOrgContext(),
  ]);
  if (!tender) notFound();

  const { lexicon } = orgContext;
  const msLeft = new Date(tender.deadline).getTime() - Date.now();
  const stateLabel = listingStateBadgeLabel(tender.listingState as ListingState);

  return (
    <div className="flex min-h-full flex-col bg-slate-50 dark:bg-background">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-5 dark:border-border dark:bg-card sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {lexicon.opportunityPlural.toLowerCase()}
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
            style={{ backgroundColor: tender.sourceColor }}
          >
            {tender.sourceName}
          </span>
          {stateLabel && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-200">
              {stateLabel}
            </span>
          )}
        </div>
        <h1 className="mt-2 max-w-4xl text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
          {tender.title}
        </h1>
        {tender.titleEn && tender.titleEn !== tender.title && (
          <div className="mt-2 max-w-4xl">
            <EnglishReading text={tender.titleEn} sourceLang={tender.sourceLang} />
          </div>
        )}
      </header>

      <div className="grid flex-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-8">
        <div className="min-w-0 space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="flex gap-3">
                <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <dt className="text-xs text-muted-foreground">{lexicon.deadline}</dt>
                  <dd className="text-sm font-medium">
                    {tender.hasHardDeadline
                      ? formatDeadline(tender.deadline)
                      : "No fixed closing date"}
                  </dd>
                  {tender.hasHardDeadline && msLeft > 0 && (
                    <dd className="text-xs text-muted-foreground">
                      {formatCountdownLabel(msLeft)}
                    </dd>
                  )}
                </div>
              </div>
              <div className="flex gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <dt className="text-xs text-muted-foreground">Location</dt>
                  <dd className="text-sm font-medium">
                    {tender.location ?? "Not stated"}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Tag className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <dt className="text-xs text-muted-foreground">Category</dt>
                  <dd className="text-sm font-medium">{tender.category}</dd>
                  <dd className="text-xs text-muted-foreground">{tender.projectLabel}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Hash className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <dt className="text-xs text-muted-foreground">Reference</dt>
                  <dd className="break-all text-sm font-medium">{tender.referenceId}</dd>
                </div>
              </div>
            </dl>
            {tender.url && (
              <a
                href={tender.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Open the original notice
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </section>

          {(tender.description || tender.descriptionEn) && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
              <h2 className="text-base font-semibold">Summary</h2>
              {tender.description && (
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {tender.description}
                </p>
              )}
              {tender.descriptionEn && tender.descriptionEn !== tender.description && (
                <div className="mt-3">
                  <EnglishReading
                    text={tender.descriptionEn}
                    sourceLang={tender.sourceLang}
                  />
                </div>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
            <h2 className="text-base font-semibold">Why this matched</h2>
            {tender.matchedLines.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {tender.matchedLines.map((line) => (
                  <li
                    key={line.name}
                    className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800 dark:bg-blue-500/10 dark:text-blue-200"
                  >
                    {line.name} · {line.score}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                None of your {lexicon.categoryPlural.toLowerCase()} matched this notice.
              </p>
            )}
            {tender.relevanceReason && (
              <p className="mt-3 text-xs text-muted-foreground">
                {tender.relevanceReason}
              </p>
            )}
          </section>
        </div>

        <aside className="min-w-0">
          <TenderPipelinePanel
            tenderId={tender.id}
            initial={tender.pipeline}
            members={members}
            canEdit={canSaveTenders(user.role)}
          />
        </aside>
      </div>
    </div>
  );
}
