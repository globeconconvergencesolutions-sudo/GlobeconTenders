"use client";

import { useState } from "react";
import { Loader2, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { clientErrorMessage, readApiError } from "@/lib/api/client-error";
import {
  PIPELINE_NOTES_MAX,
  PIPELINE_STATUSES,
  pipelineBadgeClass,
  type PipelineState,
  type PipelineStatus,
} from "@/lib/tenders/pipeline";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Props = {
  tenderId: number;
  initial: PipelineState;
  members: Array<{ id: number; name: string }>;
  canEdit: boolean;
};

const UNASSIGNED = "unassigned";

function formatWhen(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TenderPipelinePanel({ tenderId, initial, members, canEdit }: Props) {
  const [state, setState] = useState(initial);
  const [notes, setNotes] = useState(initial.notes);
  const [saving, setSaving] = useState<string | null>(null);

  async function save(
    patch: { status?: PipelineStatus | null; ownerId?: number | null; notes?: string },
    label: string,
  ) {
    setSaving(label);
    try {
      const response = await fetch(`/api/tenders/${tenderId}/pipeline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        throw new Error(
          (await readApiError(response, "We couldn't save that change.")).message,
        );
      }
      const data = (await response.json()) as { pipeline: PipelineState };
      setState(data.pipeline);
      setNotes(data.pipeline.notes);
      showSuccessToast("Pipeline updated");
    } catch (err) {
      showErrorToast(clientErrorMessage(err, "We couldn't save that change."));
    } finally {
      setSaving(null);
    }
  }

  const updated = formatWhen(state.updatedAt);
  const owner = members.find((member) => member.id === state.ownerId);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Bid pipeline</h2>
        {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>
      {updated && (
        <p className="mt-1 text-xs text-muted-foreground">
          Last change {updated}
          {state.updatedBy ? ` by ${state.updatedBy}` : ""}
        </p>
      )}

      <div className="mt-4 space-y-2">
        <p className="text-sm font-medium">Status</p>
        <div className="flex flex-wrap gap-2">
          {PIPELINE_STATUSES.map((status) => {
            const active = state.status === status.id;
            return (
              <button
                key={status.id}
                type="button"
                title={status.hint}
                disabled={!canEdit || saving !== null}
                aria-pressed={active}
                onClick={() =>
                  void save({ status: active ? null : status.id }, "status")
                }
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed",
                  active
                    ? cn(pipelineBadgeClass(status.id), "border-transparent")
                    : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-border dark:text-muted-foreground",
                )}
              >
                {status.label}
              </button>
            );
          })}
        </div>
        {canEdit && state.status && (
          <p className="text-xs text-muted-foreground">
            Click the selected status again to take it off the pipeline.
          </p>
        )}
      </div>

      <div className="mt-5 space-y-2">
        <p className="text-sm font-medium">Owner</p>
        {canEdit ? (
          <Select
            value={state.ownerId ? String(state.ownerId) : UNASSIGNED}
            onValueChange={(value) =>
              void save(
                { ownerId: value === UNASSIGNED ? null : Number(value) },
                "owner",
              )
            }
            disabled={saving !== null}
          >
            <SelectTrigger className="w-full sm:w-72">
              <SelectValue placeholder="Unassigned" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {members.map((member) => (
                <SelectItem key={member.id} value={String(member.id)}>
                  {member.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <UserRound className="h-4 w-4" />
            {owner?.name ?? "Unassigned"}
          </p>
        )}
      </div>

      <div className="mt-5 space-y-2">
        <label htmlFor="pipeline-notes" className="text-sm font-medium">
          Notes
        </label>
        <textarea
          id="pipeline-notes"
          value={notes}
          readOnly={!canEdit}
          maxLength={PIPELINE_NOTES_MAX}
          onChange={(event) => setNotes(event.target.value)}
          rows={5}
          placeholder={
            canEdit
              ? "Eligibility, partners, documents still needed, questions for the buyer…"
              : "No notes yet."
          }
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring dark:border-border dark:bg-background"
        />
        {canEdit && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {notes.length}/{PIPELINE_NOTES_MAX}
            </span>
            <Button
              size="sm"
              disabled={saving !== null || notes.trim() === state.notes.trim()}
              onClick={() => void save({ notes }, "notes")}
            >
              Save notes
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
