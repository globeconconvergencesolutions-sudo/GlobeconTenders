"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  ClipboardList,
  ExternalLink,
  GripVertical,
  LayoutGrid,
  List,
  Search,
  StickyNote,
  Trophy,
  UserRound,
  UserX,
} from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { readApiError } from "@/lib/api/client-error";
import {
  ACTIVE_PIPELINE_STATUSES,
  PIPELINE_STATUSES,
  pipelineBadgeClass,
  pipelineStatusLabel,
  type PipelineState,
  type PipelineStatus,
} from "@/lib/tenders/pipeline";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type PipelineBoardCard = {
  id: number;
  title: string;
  titleEn: string | null;
  deadline: string;
  hasHardDeadline: boolean;
  url: string | null;
  sourceName: string;
  sourceColor: string;
  pipeline: PipelineState;
};

type Props = {
  cards: PipelineBoardCard[];
  members: Array<{ id: number; name: string }>;
  currentUserId: number;
  canEdit: boolean;
  opportunityLabel: string;
};

const DAY = 24 * 60 * 60 * 1000;
const ALL = "all";
const UNASSIGNED = "unassigned";

function daysLeft(deadline: string, now: number): number {
  return Math.ceil((new Date(deadline).getTime() - now) / DAY);
}

function deadlineChip(card: PipelineBoardCard, now: number) {
  const days = daysLeft(card.deadline, now);
  const estimate = !card.hasHardDeadline;
  const date = new Date(card.deadline).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
  if (days < 0) {
    return { label: `Closed ${date}`, tone: "muted" as const };
  }
  const label =
    days === 0 ? "Closes today" : days === 1 ? "Closes tomorrow" : `${days} days · ${date}`;
  return {
    label: estimate ? `${label} (est.)` : label,
    tone: days <= 3 ? ("urgent" as const) : days <= 7 ? ("soon" as const) : ("calm" as const),
  };
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

export function PipelineBoard({
  cards: initialCards,
  members,
  currentUserId,
  canEdit,
  opportunityLabel,
}: Props) {
  const router = useRouter();
  const [cards, setCards] = useState(initialCards);
  const [view, setView] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState<string>(ALL);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<PipelineStatus | null>(null);
  const [now] = useState(() => Date.now());

  const nameById = useMemo(
    () => new Map(members.map((member) => [member.id, member.name])),
    [members],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cards.filter((card) => {
      if (owner === UNASSIGNED && card.pipeline.ownerId) return false;
      if (owner !== ALL && owner !== UNASSIGNED && String(card.pipeline.ownerId) !== owner) {
        return false;
      }
      if (!needle) return true;
      return `${card.title} ${card.titleEn ?? ""} ${card.sourceName}`
        .toLowerCase()
        .includes(needle);
    });
  }, [cards, owner, query]);

  const stats = useMemo(() => {
    const active = cards.filter(
      (card) => card.pipeline.status && ACTIVE_PIPELINE_STATUSES.includes(card.pipeline.status),
    );
    const won = cards.filter((card) => card.pipeline.status === "won").length;
    const lost = cards.filter((card) => card.pipeline.status === "lost").length;
    return {
      active: active.length,
      dueSoon: active.filter((card) => {
        const days = daysLeft(card.deadline, now);
        return days >= 0 && days <= 7;
      }).length,
      unassigned: active.filter((card) => !card.pipeline.ownerId).length,
      won,
      winRate: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null,
    };
  }, [cards, now]);

  async function moveCard(cardId: number, status: PipelineStatus) {
    const card = cards.find((row) => row.id === cardId);
    if (!card || card.pipeline.status === status || !canEdit) return;
    const previous = card.pipeline;
    // Show it moved straight away; put it back if the save fails.
    setCards((current) =>
      current.map((row) =>
        row.id === cardId ? { ...row, pipeline: { ...row.pipeline, status } } : row,
      ),
    );
    try {
      const response = await fetch(`/api/tenders/${cardId}/pipeline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        throw new Error((await readApiError(response, "We couldn't move that card.")).message);
      }
      const data = (await response.json()) as { pipeline: PipelineState };
      setCards((current) =>
        current.map((row) => (row.id === cardId ? { ...row, pipeline: data.pipeline } : row)),
      );
      showSuccessToast(`Moved to ${pipelineStatusLabel(status)}`);
      router.refresh();
    } catch (error) {
      setCards((current) =>
        current.map((row) => (row.id === cardId ? { ...row, pipeline: previous } : row)),
      );
      showErrorToast(error instanceof Error ? error.message : "We couldn't move that card.");
    }
  }

  return (
    <div className="space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          icon={ClipboardList}
          label="In progress"
          value={stats.active}
          hint="Reviewing, preparing or submitted"
        />
        <StatTile
          icon={CalendarClock}
          label="Due in 7 days"
          value={stats.dueSoon}
          hint="Still in progress"
          tone={stats.dueSoon > 0 ? "warning" : undefined}
        />
        <StatTile
          icon={UserX}
          label="No owner"
          value={stats.unassigned}
          hint="In progress, unassigned"
          tone={stats.unassigned > 0 ? "warning" : undefined}
        />
        <StatTile
          icon={Trophy}
          label="Won"
          value={stats.won}
          hint={stats.winRate === null ? "No results yet" : `${stats.winRate}% win rate`}
          tone={stats.won > 0 ? "good" : undefined}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${opportunityLabel.toLowerCase()} on the pipeline…`}
            className="h-10 pl-9"
            aria-label="Search the pipeline"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOwner(owner === String(currentUserId) ? ALL : String(currentUserId))}
            aria-pressed={owner === String(currentUserId)}
            className={cn(
              "h-10 rounded-lg border px-3 text-sm font-medium transition-colors",
              owner === String(currentUserId)
                ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"
                : "border-slate-200 hover:border-slate-300 dark:border-border",
            )}
          >
            Only mine
          </button>
          <Select value={owner} onValueChange={setOwner}>
            <SelectTrigger className="h-10 w-44" aria-label="Filter by owner">
              <SelectValue placeholder="Everyone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everyone</SelectItem>
              <SelectItem value={UNASSIGNED}>No owner</SelectItem>
              {members.map((member) => (
                <SelectItem key={member.id} value={String(member.id)}>
                  {member.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div
            role="tablist"
            aria-label="View"
            className="flex h-10 items-center rounded-lg border border-slate-200 p-0.5 dark:border-border"
          >
            {(
              [
                { id: "board", icon: LayoutGrid, label: "Board" },
                { id: "list", icon: List, label: "List" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={view === option.id}
                onClick={() => setView(option.id)}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-sm",
                  view === option.id
                    ? "bg-slate-100 font-medium dark:bg-white/10"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <option.icon className="h-4 w-4" />
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {canEdit && view === "board" && (
        <p className="text-xs text-muted-foreground">
          Drag a card to another stage, or use its “Move to” menu.
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-muted-foreground dark:border-border dark:bg-card">
          Nothing matches these filters.
        </p>
      ) : view === "board" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <div className="grid min-w-[1080px] grid-cols-6 gap-3">
            {PIPELINE_STATUSES.map((status) => {
              const column = filtered
                .filter((card) => card.pipeline.status === status.id)
                .sort(
                  (a, b) =>
                    new Date(a.deadline).getTime() - new Date(b.deadline).getTime(),
                );
              const isTarget = dropTarget === status.id && dragging !== null;
              return (
                <section
                  key={status.id}
                  aria-label={status.label}
                  onDragOver={(event) => {
                    if (!canEdit || dragging === null) return;
                    event.preventDefault();
                    setDropTarget(status.id);
                  }}
                  onDragLeave={() => setDropTarget(null)}
                  onDrop={(event) => {
                    event.preventDefault();
                    const id = Number(event.dataTransfer.getData("text/plain"));
                    setDropTarget(null);
                    setDragging(null);
                    if (id) void moveCard(id, status.id);
                  }}
                  className={cn(
                    "flex min-h-[220px] flex-col rounded-2xl border bg-slate-100/70 p-2.5 transition-colors dark:bg-white/[0.03]",
                    isTarget
                      ? "border-blue-400 bg-blue-50/70 dark:border-blue-500/60 dark:bg-blue-500/10"
                      : "border-transparent",
                  )}
                >
                  <header className="mb-2 flex items-center justify-between px-1">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        pipelineBadgeClass(status.id),
                      )}
                      title={status.hint}
                    >
                      {status.label}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {column.length}
                    </span>
                  </header>
                  <ul className="flex flex-1 flex-col gap-2">
                    {column.map((card) => (
                      <li key={card.id}>
                        <BoardCard
                          card={card}
                          now={now}
                          ownerName={
                            card.pipeline.ownerId ? nameById.get(card.pipeline.ownerId) : undefined
                          }
                          canEdit={canEdit}
                          dragging={dragging === card.id}
                          onDragStart={() => setDragging(card.id)}
                          onDragEnd={() => {
                            setDragging(null);
                            setDropTarget(null);
                          }}
                          onMove={(next) => void moveCard(card.id, next)}
                        />
                      </li>
                    ))}
                    {column.length === 0 && (
                      <li className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-muted-foreground dark:border-border">
                        {canEdit ? "Drop a card here" : "Nothing here"}
                      </li>
                    )}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <PipelineList cards={filtered} now={now} nameById={nameById} />
      )}
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  hint: string;
  tone?: "warning" | "good";
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-border dark:bg-card">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon
          className={cn(
            "h-4 w-4",
            tone === "warning"
              ? "text-amber-600"
              : tone === "good"
                ? "text-emerald-600"
                : "text-muted-foreground",
          )}
        />
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function BoardCard({
  card,
  now,
  ownerName,
  canEdit,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  card: PipelineBoardCard;
  now: number;
  ownerName?: string;
  canEdit: boolean;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (status: PipelineStatus) => void;
}) {
  const chip = deadlineChip(card, now);
  return (
    <article
      draggable={canEdit}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", String(card.id));
        event.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "group rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition-all dark:border-border dark:bg-card",
        canEdit && "cursor-grab active:cursor-grabbing",
        dragging ? "opacity-40" : "hover:border-slate-300 hover:shadow-md",
      )}
    >
      <div className="flex items-start gap-1.5">
        {canEdit && (
          <GripVertical
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-400 dark:text-slate-600"
            aria-hidden
          />
        )}
        <Link
          href={`/tenders/${card.id}`}
          className="line-clamp-3 text-sm font-medium leading-snug hover:underline"
        >
          {card.title}
        </Link>
      </div>
      {card.titleEn && card.titleEn !== card.title && (
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{card.titleEn}</p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
            chip.tone === "urgent" &&
              "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200",
            chip.tone === "soon" &&
              "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
            chip.tone === "calm" &&
              "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
            chip.tone === "muted" && "bg-slate-100 text-slate-500 dark:bg-white/5",
          )}
        >
          <CalendarClock className="h-3 w-3" />
          {chip.label}
        </span>
        {card.pipeline.notes && (
          <span
            className="inline-flex items-center text-muted-foreground"
            title="Has notes"
          >
            <StickyNote className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: card.sourceColor }}
          />
          <span className="truncate">{card.sourceName}</span>
        </span>
        {ownerName ? (
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[10px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-200"
            title={`Owner: ${ownerName}`}
          >
            {initials(ownerName)}
          </span>
        ) : (
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400 dark:border-slate-600"
            title="No owner"
          >
            <UserRound className="h-3 w-3" />
          </span>
        )}
      </div>

      {canEdit && (
        <label className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-muted-foreground dark:border-border">
          <span className="shrink-0">Move to</span>
          <select
            value={card.pipeline.status ?? ""}
            onChange={(event) => onMove(event.target.value as PipelineStatus)}
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-transparent px-1.5 py-1 text-[11px] text-foreground dark:border-border dark:bg-card"
            aria-label={`Move “${card.title}” to another stage`}
          >
            {PIPELINE_STATUSES.map((status) => (
              <option key={status.id} value={status.id}>
                {status.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </article>
  );
}

function PipelineList({
  cards,
  now,
  nameById,
}: {
  cards: PipelineBoardCard[];
  now: number;
  nameById: Map<number, string>;
}) {
  const sorted = [...cards].sort(
    (a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime(),
  );
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-border dark:bg-card">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs text-muted-foreground dark:border-border">
            <th className="px-4 py-3 font-medium">Tender</th>
            <th className="px-4 py-3 font-medium">Stage</th>
            <th className="px-4 py-3 font-medium">Closing</th>
            <th className="px-4 py-3 font-medium">Owner</th>
            <th className="px-4 py-3 font-medium">Source</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((card) => {
            const chip = deadlineChip(card, now);
            return (
              <tr
                key={card.id}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50 dark:border-border dark:hover:bg-white/5"
              >
                <td className="max-w-md px-4 py-3">
                  <Link
                    href={`/tenders/${card.id}`}
                    className="line-clamp-2 font-medium hover:underline"
                  >
                    {card.title}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      "whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
                      pipelineBadgeClass(card.pipeline.status),
                    )}
                  >
                    {pipelineStatusLabel(card.pipeline.status)}
                  </span>
                </td>
                <td
                  className={cn(
                    "whitespace-nowrap px-4 py-3 text-xs",
                    chip.tone === "urgent" && "font-medium text-red-700 dark:text-red-300",
                    chip.tone === "soon" && "font-medium text-amber-700 dark:text-amber-300",
                  )}
                >
                  {chip.label}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs">
                  {card.pipeline.ownerId
                    ? nameById.get(card.pipeline.ownerId) ?? "Former member"
                    : <span className="text-muted-foreground">No owner</span>}
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: card.sourceColor }}
                    />
                    {card.sourceName}
                    {card.url && (
                      <a
                        href={card.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-foreground"
                        aria-label="Open the original notice"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

