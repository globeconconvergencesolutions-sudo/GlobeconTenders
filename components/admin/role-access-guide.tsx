"use client";

import { useEffect, useState } from "react";
import { Ban, Check, ChevronDown, Info, Lock } from "lucide-react";

import {
  ROLE_BADGE_CLASS,
  type RoleGuide,
  getRoleGuide,
  listRoleGuides,
} from "@/lib/auth/role-guide";
import { assignableRoles } from "@/lib/auth/permissions";
import type { UserRole } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

const OPEN_KEY = "gt-role-guide-open";

export function RoleScopePreview({ role }: { role: UserRole }) {
  const guide = getRoleGuide(role);
  return <RoleGuideBody guide={guide} stacked />;
}

/**
 * Roles at a glance: a one-line strip by default, so the team list stays the
 * first thing on the page. Opening it shows one role at a time in tabs,
 * instead of four long cards side by side.
 */
export function RoleAccessGuide({ actorRole }: { actorRole: UserRole }) {
  const assignable = new Set(assignableRoles(actorRole));
  const guides = listRoleGuides();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<UserRole>(guides[0]?.role ?? "viewer");

  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(OPEN_KEY) === "1");
    } catch {
      // storage unavailable — stays closed
    }
  }, []);

  function setOpenRemembered(next: boolean) {
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  }

  function showRole(role: UserRole) {
    setActive(role);
    setOpenRemembered(true);
  }

  const current = guides.find((guide) => guide.role === active) ?? guides[0];

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-border dark:bg-card">
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-medium">
            <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
            Roles
          </span>
          {guides.map((guide) => (
            <button
              key={guide.role}
              type="button"
              onClick={() => showRole(guide.role)}
              aria-pressed={open && active === guide.role}
              title={guide.summary}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                open && active === guide.role
                  ? "border-slate-400 bg-slate-50 dark:border-white/30 dark:bg-white/5"
                  : "border-slate-200 hover:border-slate-300 dark:border-border",
              )}
            >
              <span
                className={cn(
                  "rounded-full px-1.5 py-px text-[11px] font-medium",
                  ROLE_BADGE_CLASS[guide.role],
                )}
              >
                {guide.label}
              </span>
              <span className="hidden text-muted-foreground md:inline">
                {guide.tagline}
              </span>
              {!assignable.has(guide.role) && (
                <Lock
                  className="h-3 w-3 text-amber-600 dark:text-amber-300"
                  aria-label="You cannot assign this role"
                />
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOpenRemembered(!open)}
          aria-expanded={open}
          aria-controls="role-guide-details"
          className="inline-flex shrink-0 items-center gap-1 self-start text-xs font-medium text-blue-700 hover:underline dark:text-blue-300 sm:self-auto"
        >
          {open ? "Hide details" : "Compare roles"}
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>

      {open && current && (
        <div
          id="role-guide-details"
          className="border-t border-slate-100 px-4 py-4 dark:border-border sm:px-5"
        >
          <div
            role="tablist"
            aria-label="Roles"
            className="flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-white/5"
          >
            {guides.map((guide) => (
              <button
                key={guide.role}
                type="button"
                role="tab"
                aria-selected={active === guide.role}
                onClick={() => setActive(guide.role)}
                className={cn(
                  "flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  active === guide.role
                    ? "bg-white text-foreground shadow-sm dark:bg-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {guide.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="mt-4">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <p className="text-sm font-semibold">{current.tagline}</p>
              {!assignable.has(current.role) && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                  <Lock className="h-3 w-3" />
                  You cannot assign this role
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{current.summary}</p>
            <RoleGuideBody guide={current} />
            <p className="mt-4 text-xs text-muted-foreground">
              Each role opens a fixed set of pages. Give people the smallest
              role that does the job.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function RoleGuideBody({
  guide,
  stacked = false,
}: {
  guide: RoleGuide;
  /** One column (dialogs); otherwise pages / can / cannot side by side. */
  stacked?: boolean;
}) {
  return (
    <div className={cn("mt-3 grid gap-4", !stacked && "md:grid-cols-3")}>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Pages
        </p>
        <ul className="mt-1.5 space-y-1 text-sm">
          {guide.pages.map((page) => (
            <li key={page.href} className="text-slate-700 dark:text-slate-200">
              {page.label}
              {page.note ? (
                <span className="text-muted-foreground"> — {page.note}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
          <Check className="h-3 w-3" />
          Can
        </p>
        <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
          {guide.can.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
          <Ban className="h-3 w-3" />
          Cannot
        </p>
        <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
          {guide.cannot.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
