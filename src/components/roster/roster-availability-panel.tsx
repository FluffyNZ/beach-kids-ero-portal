"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { cn, addDays, formatShortDate } from "@/lib/utils";
import { saveStaffAvailability } from "@/lib/actions/staff";
import { StaffAvailabilityForm } from "@/components/staff/staff-availability-form";
import { AvailabilitySummary } from "@/components/staff/availability-summary";
import { availabilityOn, dayShortLabel, isFortnightly, patternWeekFor, type CentreHours, type LeaveLike, type OneOffChange, usuallyLabel } from "@/lib/staff-availability";
import { CalendarIcon } from "@/components/icons";
import { ChangeAvailabilityDrawer } from "@/components/roster/change-availability-drawer";
import { rosterHref } from "@/lib/roster-links";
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
 * priority, then any one-off changes), and their pattern — both weeks of a fortnightly one — to view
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
  oneOffs,
  oneOffState,
}: {
  weekStartDate: string;
  staff: { id: string; full_name: string; photo_url?: string | null }[];
  byStaff: Record<string, StaffAvailability>;
  leave: LeaveLike[];
  centreDays: Record<string, CentreDay>;
  usualHours: CentreHours;
  fortnightlyReady: boolean;
  today: string;
  oneOffs: OneOffChange[];
  /** "missing" before migration 0164: one-off changes aren't offered. */
  oneOffState: "ready" | "missing" | "error";
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState<{ id: string; mode: "view" | "edit" } | null>(null);
  const [changing, setChanging] = useState<{ id: string; full_name: string; photo_url?: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canChange = oneOffState === "ready";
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
            Each person&apos;s regular pattern for these dates{canChange ? ", with any one-off changes in lilac" : ""}. Approved leave and closures take priority. Availability never creates shifts.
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
      {oneOffState === "error" && (
        <p role="alert" className="border-b border-charcoal/10 bg-status-attentionBg px-5 py-3 text-sm text-charcoal">
          One-off changes couldn&apos;t be read just now, so only regular availability is shown. Refresh the page to try again.
        </p>
      )}
      {notice && (
        <div role="status" className="flex flex-wrap items-start justify-between gap-2 border-b border-charcoal/10 bg-status-readyBg px-5 py-3 text-sm text-charcoal" data-availability-notice>
          <p className="min-w-0 flex-1">
            {notice}{" "}
            <Link href={rosterHref("/roster", weekStartDate)} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Open the roster
            </Link>
          </p>
          <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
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
                      {canChange && (
                        // On a phone the actions column is off to the right, so the main one is here too.
                        <button type="button" className="mt-1 min-h-[40px] text-sm font-medium text-lilac-700 underline-offset-4 hover:underline md:hidden" onClick={() => setChanging(p)}>
                          Change this week
                        </button>
                      )}
                    </th>
                    {days.map((d) => {
                      const day = availabilityOn({ availability: a, staffId: p.id, date: d, leave, centreDay: centreDays[d], usualHours, oneOffs });
                      const oneOff = day.oneOff && !day.closed && !(day.leave && !day.leave.start);
                      const label = dayShortLabel(day);
                      return (
                        <td key={d} className="px-2 py-2 align-top" data-date={d}>
                          <span
                            className={cn("inline-block rounded-lg px-2 py-1 text-xs font-medium", oneOff ? "bg-lilac-100 text-lilac-700 ring-1 ring-inset ring-lilac-400" : TONE[label.tone])}
                            data-availability={label.text}
                            data-one-off={oneOff ? "yes" : undefined}
                          >
                            {oneOff && <CalendarIcon className="-mt-0.5 mr-1 inline h-3 w-3" />}
                            {label.text}
                          </span>
                          {oneOff && <span className="mt-1 block text-[11px] text-charcoal/60">One-off · {usuallyLabel(day)}</span>}
                          {day.requested && <span className="mt-1 block text-[11px] text-status-attention">Leave requested</span>}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top">
                      {canChange && (
                        <button
                          type="button"
                          className="btn-secondary mb-1 min-h-[36px] px-3 py-1.5 max-md:hidden"
                          onClick={() => {
                            setNotice(null);
                            setChanging(p);
                          }}
                          data-change-week={p.full_name}
                        >
                          Change this week
                        </button>
                      )}
                      <span className="block">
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
                        Edit regular availability
                      </button>
                      </span>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {changing && (
        <ChangeAvailabilityDrawer
          key={changing.id}
          person={changing}
          weekStartDate={weekStartDate}
          onClose={() => setChanging(null)}
          onSaved={(message) => {
            setChanging(null);
            setNotice(message);
            startTransition(() => router.refresh());
          }}
        />
      )}
      {openPerson && (
        <div ref={editorRef} className="scroll-mt-24 border-t border-charcoal/10 bg-canvas/60 px-4 py-4 sm:px-5" data-availability-editor={openPerson.full_name}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-charcoal">
              {openPerson.full_name} · {open!.mode === "view" ? "regular availability" : "edit regular availability"}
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
