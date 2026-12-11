"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { cn, addDays, formatShortDate } from "@/lib/utils";
import { saveStaffAvailability } from "@/lib/actions/staff";
import { StaffAvailabilityForm } from "@/components/staff/staff-availability-form";
import { AvailabilitySummary } from "@/components/staff/availability-summary";
import { availabilityOn, dayShortLabel, isFortnightly, patternWeekFor, type CentreHours, type LeaveLike } from "@/lib/staff-availability";
import type { CentreDay } from "@/lib/centre-days";
import type { StaffAvailability } from "@/lib/types";

const TONE = {
  ready: "bg-status-readyBg text-charcoal",
  lilac: "bg-lilac-100 text-charcoal",
  neutral: "bg-charcoal/[0.06] text-charcoal/80",
  action: "bg-status-actionBg text-status-action",
  muted: "text-charcoal/50",
} as const;

/** Roster → Leave & availability: everyone's availability for the week on
 * screen (their regular pattern, with approved leave and closures taking
 * priority), and their pattern — both weeks of a fortnightly one — to view
 * or edit in place. Availability only; shifts are never created here. */
export function RosterAvailabilityPanel({
  weekStartDate,
  staff,
  byStaff,
  leave,
  centreDays,
  usualHours,
  fortnightlyReady,
  today,
}: {
  weekStartDate: string;
  staff: { id: string; full_name: string }[];
  byStaff: Record<string, StaffAvailability>;
  leave: LeaveLike[];
  centreDays: Record<string, CentreDay>;
  usualHours: CentreHours;
  fortnightlyReady: boolean;
  today: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState<{ id: string; mode: "view" | "edit" } | null>(null);
  const days = Array.from({ length: 5 }, (_, i) => addDays(weekStartDate, i));
  const editorRef = useRef<HTMLDivElement>(null);
  const openPerson = open ? staff.find((p) => p.id === open.id) ?? null : null;
  const openAvailability = openPerson ? byStaff[openPerson.id] ?? null : null;
  useEffect(() => {
    if (open) editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open]);

  return (
    <section className="card overflow-hidden p-0" aria-labelledby="availability-heading" data-availability-panel>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-charcoal/10 px-5 py-4">
        <div>
          <h2 id="availability-heading" className="text-base font-semibold text-charcoal">
            Availability this week
          </h2>
          <p className="mt-0.5 text-sm text-charcoal/70">
            Each person&apos;s regular pattern for these dates. Approved leave and closures take priority. Availability never creates shifts.
          </p>
        </div>
        {(!usualHours.opens || !usualHours.closes) && (
          <p className="max-w-xs text-xs text-charcoal/70" data-hours-missing>
            The centre&apos;s usual opening hours aren&apos;t set, so open-or-close days can&apos;t show times.{" "}
            <Link href="/settings" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Add them in Settings
            </Link>
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-charcoal/10 bg-canvas text-left text-xs text-charcoal/70">
              <th className="w-[13rem] px-5 py-2 font-medium">Staff</th>
              {days.map((d) => (
                <th key={d} className="px-2 py-2 font-medium">
                  {formatShortDate(d)}
                </th>
              ))}
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {staff.map((p) => {
              const a = byStaff[p.id] ?? null;
              const week = patternWeekFor(a, weekStartDate);
              const isOpen = open?.id === p.id;
              return (
                <Fragment key={p.id}>
                  <tr data-staff-row={p.full_name}>
                    <th scope="row" className="px-5 py-2.5 text-left align-top font-medium text-charcoal">
                      {p.full_name}
                      <span className="block text-xs font-normal text-charcoal/60">
                        {!a ? "Not recorded" : isFortnightly(a) ? `Every 2 weeks · Week ${week} this week` : "Every week"}
                      </span>
                    </th>
                    {days.map((d) => {
                      const day = availabilityOn({ availability: a, staffId: p.id, date: d, leave, centreDay: centreDays[d], usualHours });
                      const label = dayShortLabel(day);
                      return (
                        <td key={d} className="px-2 py-2 align-top" data-date={d}>
                          <span className={cn("inline-block rounded-lg px-2 py-1 text-xs font-medium", TONE[label.tone])} data-availability={label.text}>
                            {label.text}
                          </span>
                          {day.requested && <span className="mt-1 block text-[11px] text-status-attention">Leave requested</span>}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top">
                      <button
                        type="button"
                        className="rounded px-2 py-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
                        aria-expanded={isOpen && open?.mode === "view"}
                        onClick={() => setOpen(isOpen && open?.mode === "view" ? null : { id: p.id, mode: "view" })}
                      >
                        Pattern
                      </button>
                      <button
                        type="button"
                        className="rounded px-2 py-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
                        aria-expanded={isOpen && open?.mode === "edit"}
                        onClick={() => setOpen(isOpen && open?.mode === "edit" ? null : { id: p.id, mode: "edit" })}
                        data-edit-availability={p.full_name}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {openPerson && (
        <div ref={editorRef} className="scroll-mt-24 border-t border-charcoal/10 bg-canvas/60 px-4 py-4 sm:px-5" data-availability-editor={openPerson.full_name}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-charcoal">
              {openPerson.full_name} · {open!.mode === "view" ? "regular availability" : "edit availability"}
            </h3>
            <button type="button" className="rounded px-2 py-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(null)}>
              Close
            </button>
          </div>
          {open!.mode === "view" ? (
            <div className="max-w-2xl overflow-hidden rounded-xl border border-charcoal/10 bg-white pt-3">
              <AvailabilitySummary availability={openAvailability} today={today} />
              {openAvailability?.notes && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal">{openAvailability.notes}</p>}
            </div>
          ) : (
            <StaffAvailabilityForm
              key={openPerson.id}
              availability={openAvailability}
              fortnightlyReady={fortnightlyReady}
              today={today}
              onCancel={() => setOpen(null)}
              onDone={() => {
                setOpen({ id: openPerson.id, mode: "view" });
                startTransition(() => router.refresh());
              }}
              onSave={(draft) => saveStaffAvailability(openPerson.id, draft)}
            />
          )}
        </div>
      )}
    </section>
  );
}
