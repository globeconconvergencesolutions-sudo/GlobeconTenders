import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, KanbanSquare } from "lucide-react";

import { PipelineBoard } from "@/components/tenders/pipeline-board";
import { canSaveTenders } from "@/lib/auth/permissions";
import { getSessionUser } from "@/lib/auth/session";
import {
  listActiveTeamMembers,
  listPipelineTenders,
} from "@/lib/tenders/pipeline-server";
import { getOrgContext } from "@/lib/tenant/org-context";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [cards, members, orgContext] = await Promise.all([
    listPipelineTenders(user.orgId),
    listActiveTeamMembers(user.orgId),
    getOrgContext(),
  ]);
  const { lexicon } = orgContext;

  return (
    <div className="flex min-h-full flex-col bg-slate-50 dark:bg-background">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-5 dark:border-border dark:bg-card sm:px-6 lg:px-8 lg:py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200">
              <KanbanSquare className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                Bid pipeline
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Every {lexicon.opportunity.toLowerCase()} your team is working
                on, from first look to the result.
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:border-slate-300 dark:border-border dark:bg-card"
          >
            Find more {lexicon.opportunityPlural.toLowerCase()}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {cards.length === 0 ? (
        <div className="mx-4 my-8 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-border dark:bg-card sm:mx-6 lg:mx-8">
          <KanbanSquare className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 font-medium">Nothing on the pipeline yet</p>
          <ol className="mx-auto mt-3 max-w-md space-y-1 text-left text-sm text-muted-foreground">
            <li>1. Open a {lexicon.opportunity.toLowerCase()} from the {lexicon.navHome} page (&ldquo;Details &amp; pipeline&rdquo;).</li>
            <li>2. Pick a stage such as Reviewing or Preparing bid.</li>
            <li>3. Give it an owner and notes — it then shows up here.</li>
          </ol>
          <Link
            href="/"
            className="mt-6 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Go to {lexicon.navHome}
          </Link>
        </div>
      ) : (
        <PipelineBoard
          cards={cards.map((card) => ({
            ...card,
            deadline: card.deadline.toISOString(),
          }))}
          members={members}
          currentUserId={user.id}
          canEdit={canSaveTenders(user.role)}
          opportunityLabel={lexicon.opportunityPlural}
        />
      )}
    </div>
  );
}
