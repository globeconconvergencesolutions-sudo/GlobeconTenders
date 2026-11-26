"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Clock, ExternalLink, Heart, Loader2 } from "lucide-react";

import { useFeatures, useLexicon } from "@/components/providers/org-context-provider";
import { ShareTenderButton } from "@/components/share/public-tender-view";

import { EnglishReading } from "@/components/tenders/english-reading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useDeadlineCountdown } from "@/hooks/use-deadline-countdown";
import type { CustomFieldDefinition, TenderWithSource } from "@/lib/db/schema";
import { getCardCustomFields } from "@/lib/templates/custom-fields";
import {
  listingStateBadgeLabel,
  opportunityTiming,
  timingBarClass,
  timingTextClass,
  type ListingBucket,
  type ListingState,
} from "@/lib/tenders/lifecycle";
import { readApiError } from "@/lib/api/client-error";
import {
  pipelineBadgeClass,
  pipelineStatusLabel,
  readPipeline,
} from "@/lib/tenders/pipeline";
import { showErrorToast } from "@/lib/toast";
import { cn, formatDeadline } from "@/lib/utils";

type ProcurementOpportunityCardProps = {
  tender: TenderWithSource;
  canSave?: boolean;
  canShare?: boolean;
  canReview?: boolean;
  listingBucket?: ListingBucket;
  customFieldDefinitions?: CustomFieldDefinition[];
  showMatchScore?: boolean;
  /** When true (Live tab), hide this card once the hard deadline hits 0. */
  hideWhenDeadlineReached?: boolean;
  onDeadlineReached?: (tenderId: number) => void;
};

export function ProcurementOpportunityCard({
  tender,
  canSave = false,
  canShare = false,
  canReview = false,
  listingBucket = "live",
  customFieldDefinitions = [],
  showMatchScore = true,
  hideWhenDeadlineReached = false,
  onDeadlineReached,
}: ProcurementOpportunityCardProps) {
  const router = useRouter();
  const { t } = useLexicon();
  const features = useFeatures();
  const [saved, setSaved] = useState(tender.saved);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const timing = opportunityTiming(tender.deadline, {
    listingState: (tender.listingState as ListingState | null) ?? null,
    sourceStatus: tender.sourceStatus,
    hasHardDeadline: tender.hasHardDeadline,
  });
  const countdownEnabled =
    hideWhenDeadlineReached &&
    tender.hasHardDeadline !== false &&
    timing.tone !== "rolling" &&
    timing.tone !== "stale" &&
    timing.tone !== "expired" &&
    timing.tone !== "closed";
  const countdown = useDeadlineCountdown(tender.deadline, {
    enabled: countdownEnabled,
    onExpired: () => onDeadlineReached?.(tender.id),
  });
  const listingBadge = listingStateBadgeLabel(
    (tender.listingState as ListingState | null) ?? null,
  );
  const timingLabel = countdown.showCountdown
    ? countdown.label
    : timing.label;
  const timingTone = countdown.showCountdown ? "urgent" : timing.tone;
  const progress =
    timingTone === "expired" || timingTone === "closed"
      ? 100
      : timingTone === "rolling"
        ? 12
        : timingTone === "stale"
          ? 100
          : countdown.showCountdown && countdown.msLeft > 0
            ? Math.min(
                100,
                Math.max(8, (countdown.msLeft / (24 * 60 * 60 * 1000)) * 100),
              )
            : Math.min(100, Math.max(8, (timing.daysLeft / 30) * 100));
  const extraFields = getCardCustomFields(
    customFieldDefinitions,
    tender.customFields,
  );
  const pipeline = readPipeline(tender.customFields);

  async function toggleSaved() {
    if (!canSave || saving) return;
    const next = !saved;
    setSaving(true);
    try {
      const response = await fetch(`/api/tenders/${tender.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saved: next }),
      });
      if (response.ok) {
        setSaved(next);
        router.refresh();
      } else {
        showErrorToast(
          (await readApiError(response, "We couldn't save that change.")).message,
        );
      }
    } catch {
      showErrorToast("We couldn't save that change — check your connection.");
    } finally {
      setSaving(false);
    }
  }

  async function setRelevanceOverride(relevanceOverride: "include" | "exclude") {
    if (!canReview || reviewing) return;
    setReviewing(true);
    try {
      const response = await fetch(`/api/tenders/${tender.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ relevanceOverride }),
      });
      if (response.ok) {
        router.refresh();
      } else {
        showErrorToast(
          (await readApiError(response, "We couldn't update that notice.")).message,
        );
      }
    } catch {
      showErrorToast("We couldn't update that notice — check your connection.");
    } finally {
      setReviewing(false);
    }
  }

  if (countdown.expired) {
    return null;
  }

  return (
    <Card className="flex flex-col border-slate-200 shadow-sm transition-shadow hover:shadow-md">
      <CardContent className="flex flex-1 flex-col p-5">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-transparent font-medium text-white"
              style={{ backgroundColor: tender.sourceColor }}
            >
              {tender.sourceName}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {tender.referenceId}
            </span>
            {showMatchScore && tender.matchScore > 0 && (
              <Badge variant="secondary" className="font-normal tabular-nums">
                {t("matchScore")}: {tender.matchScore}
              </Badge>
            )}
            {listingBadge && (
              <Badge
                variant="outline"
                className={cn(
                  "font-normal",
                  timingTone === "stale" &&
                    "border-amber-300 text-amber-800 dark:border-amber-500/40 dark:text-amber-200",
                  (timingTone === "expired" || timingTone === "closed") &&
                    "border-red-300 text-red-700 dark:border-red-500/40 dark:text-red-300",
                )}
              >
                {listingBadge}
              </Badge>
            )}
            {pipeline.status && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                  pipelineBadgeClass(pipeline.status),
                )}
              >
                {pipelineStatusLabel(pipeline.status)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {canShare && features.publicShare && (
              <ShareTenderButton tenderId={tender.id} tenderTitle={tender.title} />
            )}
            <button
              type="button"
              className={cn(
                "rounded-md p-1 text-muted-foreground transition-colors",
                canSave && "hover:bg-slate-100 hover:text-red-500",
                !canSave && "cursor-default opacity-60",
              )}
              aria-label={
                saved ? `Unsave ${t("opportunity").toLowerCase()}` : t("save")
              }
              disabled={!canSave || saving}
              onClick={toggleSaved}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Heart
                  className={cn(
                    "h-4 w-4",
                    saved && "fill-red-500 text-red-500",
                  )}
                />
              )}
            </button>
          </div>
        </div>

        <h3 className="mb-1 line-clamp-3 flex-1 text-sm font-semibold leading-snug text-foreground">
          <Link href={`/tenders/${tender.id}`} className="hover:underline">
            {tender.title}
          </Link>
        </h3>
        <EnglishReading text={tender.titleEn} sourceLang={tender.sourceLang} clamp />

        <div className="mb-4 space-y-2">
          <p className="text-xs text-muted-foreground">{tender.projectLabel}</p>
          <Badge variant="secondary" className="font-normal">
            {tender.category}
          </Badge>
        </div>

        {extraFields.length > 0 && (
          <dl className="mb-4 grid gap-2 sm:grid-cols-2">
            {extraFields.map((field) => (
              <div
                key={field.key}
                className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-border dark:bg-muted/30"
              >
                <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {field.label}
                </dt>
                <dd className="mt-0.5 text-xs font-medium text-foreground">
                  {field.display}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-auto space-y-2 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1 text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              {t("deadline")}:{" "}
              {timing.tone === "rolling"
                ? "No closing date"
                : formatDeadline(tender.deadline)}
            </span>
            <span
              className={cn(
                "font-medium tabular-nums",
                timingTextClass(timingTone),
              )}
            >
              {timingLabel}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                timingBarClass(timingTone),
              )}
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link
              href={`/tenders/${tender.id}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:underline dark:text-slate-200"
            >
              Details & pipeline
              <ArrowUpRight className="h-3 w-3" />
            </Link>
            {tender.url && (
              <a
                href={tender.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
              >
                View original notice
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          {canReview &&
            (listingBucket === "review" || listingBucket === "filtered") && (
              <div className="space-y-2 rounded-lg border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-900/40 dark:bg-amber-950/20">
                {tender.relevanceReason && (
                  <p className="text-[11px] leading-snug text-amber-900 dark:text-amber-100">
                    {tender.relevanceReason}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="h-8"
                    disabled={reviewing}
                    onClick={() => void setRelevanceOverride("include")}
                  >
                    {reviewing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Allow on Live
                  </Button>
                  {listingBucket === "review" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={reviewing}
                      onClick={() => void setRelevanceOverride("exclude")}
                    >
                      Keep out
                    </Button>
                  )}
                </div>
              </div>
            )}
        </div>
      </CardContent>
    </Card>
  );
}
