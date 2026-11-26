/**
 * Bid pipeline: where a team is with each notice (reviewing → bidding →
 * submitted → won/lost), who owns it, and notes.
 *
 * Stored in tenders.custom_fields under "pipeline*" keys. Sync never writes
 * custom_fields and cards only show the template's own custom fields, so
 * these keys are private to the pipeline and need no migration.
 * Safe to import from client code.
 */

export const PIPELINE_STATUSES = [
  { id: "reviewing", label: "Reviewing", hint: "Deciding whether to bid" },
  { id: "bidding", label: "Preparing bid", hint: "Writing the proposal" },
  { id: "submitted", label: "Submitted", hint: "Waiting for the result" },
  { id: "won", label: "Won", hint: "Contract awarded to us" },
  { id: "lost", label: "Lost", hint: "Awarded to someone else" },
  { id: "no_bid", label: "Not bidding", hint: "Decided to pass" },
] as const;

export type PipelineStatus = (typeof PIPELINE_STATUSES)[number]["id"];

/** Statuses that still need work, in board order. */
export const ACTIVE_PIPELINE_STATUSES: PipelineStatus[] = [
  "reviewing",
  "bidding",
  "submitted",
];

export const PIPELINE_KEYS = {
  status: "pipelineStatus",
  ownerId: "pipelineOwnerId",
  notes: "pipelineNotes",
  updatedAt: "pipelineUpdatedAt",
  updatedBy: "pipelineUpdatedBy",
} as const;

export const PIPELINE_NOTES_MAX = 4000;

export type PipelineState = {
  status: PipelineStatus | null;
  ownerId: number | null;
  notes: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

type CustomFields = Record<string, string | number | boolean | null> | null | undefined;

export function isPipelineStatus(value: unknown): value is PipelineStatus {
  return PIPELINE_STATUSES.some((status) => status.id === value);
}

export function pipelineStatusLabel(status: PipelineStatus | null): string {
  return (
    PIPELINE_STATUSES.find((item) => item.id === status)?.label ?? "Not started"
  );
}

export function readPipeline(fields: CustomFields): PipelineState {
  const status = fields?.[PIPELINE_KEYS.status];
  const ownerId = Number(fields?.[PIPELINE_KEYS.ownerId]);
  const notes = fields?.[PIPELINE_KEYS.notes];
  const updatedAt = fields?.[PIPELINE_KEYS.updatedAt];
  const updatedBy = fields?.[PIPELINE_KEYS.updatedBy];
  return {
    status: isPipelineStatus(status) ? status : null,
    ownerId: Number.isInteger(ownerId) && ownerId > 0 ? ownerId : null,
    notes: typeof notes === "string" ? notes : "",
    updatedAt: typeof updatedAt === "string" ? updatedAt : null,
    updatedBy: typeof updatedBy === "string" ? updatedBy : null,
  };
}

/** Tailwind classes for a status badge. */
export function pipelineBadgeClass(status: PipelineStatus | null): string {
  switch (status) {
    case "reviewing":
      return "bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200";
    case "bidding":
      return "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200";
    case "submitted":
      return "bg-violet-100 text-violet-800 dark:bg-violet-950/40 dark:text-violet-200";
    case "won":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "lost":
    case "no_bid":
      return "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300";
    default:
      return "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300";
  }
}
