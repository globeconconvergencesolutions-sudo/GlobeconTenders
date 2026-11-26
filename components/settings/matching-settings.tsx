"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Cpu,
  Loader2,
  PackagePlus,
  SlidersHorizontal,
} from "lucide-react";

import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { ApiErrorAlert } from "@/components/ui/api-error-alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { clientErrorMessage, readApiError } from "@/lib/api/client-error";
import type { WorkspaceRelevanceSettings } from "@/lib/db/schema";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type PackRow = {
  id: string;
  name: string;
  description: string;
  techFocused: boolean;
  lineCount: number;
  presentCount: number;
  examples: string[];
};

const THRESHOLDS = [
  { value: 10, label: "1 keyword", hint: "Most notices — any single keyword hit" },
  { value: 20, label: "2 keywords", hint: "Balanced — at least two hits" },
  { value: 30, label: "3 keywords", hint: "Strict — only strong matches" },
] as const;

function rescoreSummary(rescored?: { marked: number; restored: number }) {
  if (!rescored) return "";
  const parts: string[] = [];
  if (rescored.restored) parts.push(`${rescored.restored} moved to Live`);
  if (rescored.marked) parts.push(`${rescored.marked} moved to Needs review`);
  return parts.length ? ` — ${parts.join(", ")}` : "";
}

export function MatchingSettings() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<WorkspaceRelevanceSettings | null>(null);
  const [draft, setDraft] = useState<WorkspaceRelevanceSettings | null>(null);
  const [savingRules, setSavingRules] = useState(false);
  const [packs, setPacks] = useState<PackRow[]>([]);
  const [activeLineCount, setActiveLineCount] = useState(0);
  const [selectedPacks, setSelectedPacks] = useState<string[]>([]);
  const [addingPacks, setAddingPacks] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [rulesRes, packsRes] = await Promise.all([
        fetch("/api/settings/relevance"),
        fetch("/api/settings/starter-packs"),
      ]);
      if (!rulesRes.ok) {
        throw new Error(
          (await readApiError(rulesRes, "We couldn't load matching rules."))
            .message,
        );
      }
      if (!packsRes.ok) {
        throw new Error(
          (await readApiError(packsRes, "We couldn't load starter packs."))
            .message,
        );
      }
      const rules = (await rulesRes.json()) as {
        relevance: WorkspaceRelevanceSettings;
      };
      const packData = (await packsRes.json()) as {
        packs: PackRow[];
        activeLineCount: number;
      };
      setSaved(rules.relevance);
      setDraft(rules.relevance);
      setPacks(packData.packs);
      setActiveLineCount(packData.activeLineCount);
    } catch (err) {
      setLoadError(
        clientErrorMessage(err, "We couldn't load matching settings."),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty =
    Boolean(saved && draft) &&
    (saved!.minMatchScore !== draft!.minMatchScore ||
      saved!.requireTechSignal !== draft!.requireTechSignal);

  async function saveRules() {
    if (!draft) return;
    setSavingRules(true);
    try {
      const response = await fetch("/api/settings/relevance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!response.ok) {
        throw new Error(
          (await readApiError(response, "We couldn't save matching rules."))
            .message,
        );
      }
      const data = (await response.json()) as {
        relevance: WorkspaceRelevanceSettings;
        rescored?: { marked: number; restored: number };
      };
      setSaved(data.relevance);
      setDraft(data.relevance);
      showSuccessToast(`Matching rules saved${rescoreSummary(data.rescored)}`);
    } catch (err) {
      showErrorToast(clientErrorMessage(err, "We couldn't save matching rules."));
    } finally {
      setSavingRules(false);
    }
  }

  async function addPacks() {
    if (selectedPacks.length === 0) return;
    setAddingPacks(true);
    try {
      const response = await fetch("/api/settings/starter-packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packIds: selectedPacks }),
      });
      if (!response.ok) {
        throw new Error(
          (await readApiError(response, "We couldn't add those service lines."))
            .message,
        );
      }
      const data = (await response.json()) as {
        added: number;
        restored: number;
        rescored?: { marked: number; restored: number };
      };
      const count = data.added + data.restored;
      showSuccessToast(
        count
          ? `${count} service line${count === 1 ? "" : "s"} added${rescoreSummary(data.rescored)}`
          : "Those service lines were already in your workspace",
      );
      setSelectedPacks([]);
      await load();
    } catch (err) {
      showErrorToast(
        clientErrorMessage(err, "We couldn't add those service lines."),
      );
    } finally {
      setAddingPacks(false);
    }
  }

  if (loading && !draft) {
    return (
      <div className="space-y-6">
        <div className="h-14 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        icon={SlidersHorizontal}
        tone="sky"
        title="Matching"
        description="Decide which notices reach your Live list. Notices that don't qualify are kept in Needs review, never deleted."
      />

      {loadError && (
        <ApiErrorAlert error={loadError} onDismiss={() => void load()} />
      )}

      {draft && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card sm:p-6">
          <h3 className="text-base font-semibold">Matching rules</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            A notice scores points for each of your service-line keywords it
            mentions.
          </p>

          <div className="mt-5 space-y-2">
            <p className="text-sm font-medium">Keywords needed to reach Live</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {THRESHOLDS.map((option) => {
                const active = draft.minMatchScore === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setDraft({ ...draft, minMatchScore: option.value })
                    }
                    className={cn(
                      "rounded-xl border p-3 text-left transition-colors",
                      active
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                        : "border-slate-200 hover:border-slate-300 dark:border-border",
                    )}
                  >
                    <p className="text-sm font-semibold">{option.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {option.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            {!THRESHOLDS.some((t) => t.value === draft.minMatchScore) && (
              <p className="text-xs text-muted-foreground">
                Current custom threshold: score {draft.minMatchScore}.
              </p>
            )}
          </div>

          <div className="mt-6 flex items-start justify-between gap-4 rounded-xl border border-slate-200 p-4 dark:border-border">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                <Cpu className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-medium">Technology work only</p>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
                  For ICT and digital firms. Sends civil works, supplies and
                  single-keyword hits to Needs review unless the notice also
                  mentions software, systems, ICT, cloud or similar. Leave this
                  off if you bid for construction, supplies, health, transport
                  or other non-tech work.
                </p>
              </div>
            </div>
            <Switch
              checked={draft.requireTechSignal}
              onCheckedChange={(checked) =>
                setDraft({ ...draft, requireTechSignal: checked })
              }
              aria-label="Technology work only"
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => saved && setDraft(saved)}
                disabled={savingRules}
              >
                Discard
              </Button>
            )}
            <Button onClick={() => void saveRules()} disabled={!dirty || savingRules}>
              {savingRules && <Loader2 className="h-4 w-4 animate-spin" />}
              {savingRules ? "Saving and re-scoring…" : "Save rules"}
            </Button>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold">Starter service lines</h3>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Ready-made service lines with matching keywords for common kinds
              of work. Adding a pack never removes or changes the lines you
              already have. You have {activeLineCount} active service line
              {activeLineCount === 1 ? "" : "s"}; edit names and keywords from
              the filters on the{" "}
              <Link href="/" className="font-medium text-blue-600 hover:underline">
                Tenders page
              </Link>
              .
            </p>
          </div>
          <Button
            onClick={() => void addPacks()}
            disabled={selectedPacks.length === 0 || addingPacks}
            className="shrink-0"
          >
            {addingPacks ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PackagePlus className="h-4 w-4" />
            )}
            {selectedPacks.length > 0
              ? `Add ${selectedPacks.length} pack${selectedPacks.length === 1 ? "" : "s"}`
              : "Add packs"}
          </Button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {packs.map((pack) => {
            const complete = pack.presentCount >= pack.lineCount;
            const selected = selectedPacks.includes(pack.id);
            return (
              <button
                key={pack.id}
                type="button"
                disabled={complete}
                aria-pressed={selected}
                onClick={() =>
                  setSelectedPacks((current) =>
                    current.includes(pack.id)
                      ? current.filter((id) => id !== pack.id)
                      : [...current, pack.id],
                  )
                }
                className={cn(
                  "rounded-xl border p-4 text-left transition-colors",
                  complete
                    ? "cursor-default border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                    : selected
                      ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                      : "border-slate-200 hover:border-slate-300 dark:border-border",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{pack.name}</p>
                  {complete ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Added
                    </span>
                  ) : pack.presentCount > 0 ? (
                    <span className="text-xs text-muted-foreground">
                      {pack.presentCount} of {pack.lineCount} added
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {pack.description}
                </p>
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {pack.examples.join(" · ")}
                  {pack.lineCount > pack.examples.length ? " …" : ""}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
