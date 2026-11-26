import Link from "next/link";
import { redirect } from "next/navigation";
import { KanbanSquare } from "lucide-react";

import { EnglishReading } from "@/components/tenders/english-reading";
import { getSessionUser } from "@/lib/auth/session";
import {
  PIPELINE_STATUSES,
  pipelineBadgeClass,
} from "@/lib/tenders/pipeline";
import {
  listActiveTeamMembers,
  listPipelineTenders,
  type PipelineCard,
} from "@/lib/tenders/pipeline-server";
import { getOrgContext } from "@/lib/tenant/org-context";
import { cn, daysUntil, formatDeadline } from "@/lib/utils";

export const dynamic = "force-dynamic";

function deadlineNote(card: PipelineCard): string {
  const days = daysUntil(card.deadline);
  if (days < 0) return `Closed ${formatDeadline(card.deadline)}`;
  if (days === 0) return "Closes today";
  if (days === 1) return "Closes tomorrow";
  return `Closes in ${days} days`;
}

export default async function PipelinePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [cards, members, orgContext] = await Promise.all([
    listPipelineTenders(user.orgId),
    listActiveTeamMembers(user.orgId),
    getOrgContext(),
  ]);
  const nameById = new Map(members.map((member) => [member.id, member.name]));
  const { lexicon } = orgContext;

  return (
    <div className="flex min-h-full flex-col bg-slate-50 dark:bg-background">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-5 dark:border-border dark:bg-card sm:px-6 lg:px-8 lg:py-6">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Pipeline</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {lexicon.opportunityPlural} your team is working on. Open any{" "}
          {lexicon.opportunity.toLowerCase()} and set its status to add it here.
        </p>
      </header>

      {cards.length === 0 ? (
        <div className="mx-4 my-8 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-border dark:bg-card sm:mx-6 lg:mx-8">
          <KanbanSquare className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 font-medium">Nothing on the pipeline yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            On the {lexicon.navHome} page, open a{" "}
            {lexicon.opportunity.toLowerCase()} with &ldquo;Details&rdquo; and pick a
            status such as Reviewing or Preparing bid.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Go to {lexicon.navHome}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 px-4 py-6 sm:px-6 md:grid-cols-2 lg:px-8 xl:grid-cols-3">
          {PIPELINE_STATUSES.map((status) => {
            const column = cards.filter((card) => card.pipeline.status === status.id);
            if (column.length === 0) return null;
            return (
              <section
                key={status.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-border dark:bg-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      pipelineBadgeClass(status.id),
                    )}
                  >
                    {status.label}
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {column.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2">
                  {column.map((card) => {
                    const owner = card.pipeline.ownerId
                      ? nameById.get(card.pipeline.ownerId)
                      : null;
                    return (
                      <li key={card.id}>
                        <Link
                          href={`/tenders/${card.id}`}
                          className="block rounded-xl border border-slate-200 p-3 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-border dark:hover:bg-white/5"
                        >
                          <p className="line-clamp-2 text-sm font-medium leading-snug">
                            {card.title}
                          </p>
                          {card.titleEn && card.titleEn !== card.title && (
                            <div className="mt-1">
                              <EnglishReading text={card.titleEn} clamp />
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: card.sourceColor }}
                              />
                              {card.sourceName}
                            </span>
                            <span>{deadlineNote(card)}</span>
                            <span>{owner ?? "Unassigned"}</span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
