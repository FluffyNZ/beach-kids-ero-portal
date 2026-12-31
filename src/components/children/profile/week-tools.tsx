"use client";

// The week on show in a child's profile, and the day tiles for it (p213).
// Changing week keeps the tab you're on, and the address always says which
// week it is, so a refresh, a link or Back lands on the same week.

import Link from "next/link";
import { useState } from "react";
import { useRecordTab } from "@/components/ui/record-shell";
import { ChevronRightIcon } from "@/components/icons";
import { useAbsence } from "@/components/children/profile/absence-drawer";
import { clock, weekLabel } from "@/lib/children/week-format";
import type { WeekDay } from "@/lib/children/child-week";
import { addDays, cn } from "@/lib/utils";

const DAY = new Intl.DateTimeFormat("en-NZ", { weekday: "short", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const at = (d: string) => new Date(`${d}T00:00:00Z`);

function useWeekHref(childId: string, back: string | null) {
  const { tab } = useRecordTab();
  return (week: string) => {
    const q = new URLSearchParams();
    if (tab !== "overview") q.set("tab", tab);
    q.set("feeWeek", week);
    if (back) q.set("back", back);
    return `/children/${childId}?${q.toString()}`;
  };
}

export function WeekPicker({ childId, weekStart, thisWeek, back }: { childId: string; weekStart: string; thisWeek: string; back: string | null }) {
  const href = useWeekHref(childId, back);
  const arrow = "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal";
  return (
    <div className="flex items-center gap-1.5" data-week-picker={weekStart}>
      <Link href={href(addDays(weekStart, -7))} scroll={false} className={arrow} aria-label="Previous week" data-week-prev>
        <ChevronRightIcon className="h-4 w-4 rotate-180" />
      </Link>
      <div className="flex h-11 min-w-0 flex-col justify-center rounded-xl border border-charcoal/15 bg-white px-3">
        <span className="truncate text-sm font-semibold tabular-nums text-charcoal" data-week-label>{weekLabel(weekStart)}</span>
        {weekStart !== thisWeek && <span className="text-[11px] leading-none text-charcoal/70">{weekStart < thisWeek ? "A past week" : "A future week"}</span>}
      </div>
      <Link href={href(addDays(weekStart, 7))} scroll={false} className={arrow} aria-label="Next week" data-week-next>
        <ChevronRightIcon className="h-4 w-4" />
      </Link>
      {weekStart !== thisWeek && (
        <Link href={href(thisWeek)} scroll={false} className="ml-1 inline-flex h-11 items-center rounded-xl px-2.5 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-week-today>
          This week
        </Link>
      )}
    </div>
  );
}

// "8.30" and " am" apart, so the narrowest phones can drop the suffix and keep the time on one line.
const time = (t: string | null) => clock(t).replace(/ (am|pm)$/, "");
const suffix = (t: string | null) => clock(t).replace(/^[\d.]+/, "");

const STATE_TEXT: Record<string, string> = { closed: "Closed", not_booked: "Off", not_started: "Not started", left: "Left", to_confirm: "To confirm" };

/** Monday to Friday for the week on show. A booked day opens the absence drawer on that day. */
export function DayStrip({ days, stacked = false }: { days: WeekDay[]; stacked?: boolean }) {
  const a = useAbsence();
  return (
    <ul className={cn("grid gap-1.5", stacked ? "grid-cols-1 sm:grid-cols-5" : "grid-cols-5")} data-day-strip>
      {days.map((d) => {
        const can = Boolean(a?.canRecord) && (d.state === "booked" || d.state === "away");
        const away = d.state === "away";
        const label = `${LONG.format(at(d.date)).replace(/,/g, "")}, ${away ? (d.away?.charge === "waive" ? "away, no charge" : d.away?.charge === "charge" ? "away, charged as booked" : "away, fee to decide") : d.state === "booked" ? `booked ${clock(d.start)} to ${clock(d.end)}` : (STATE_TEXT[d.state] ?? "").toLowerCase()}`;
        const body = (
          <>
            <span className={cn("font-semibold text-charcoal", stacked ? "w-16 sm:w-auto" : "")}>
              {DAY.format(at(d.date))} <span className="tabular-nums">{at(d.date).getUTCDate()}</span>
            </span>
            {away ? (
              <span className="flex flex-col leading-tight">
                <span className="font-medium">Away</span>
                <span className="text-xs">{d.attended ? "Attended" : d.away?.charge === "waive" ? "No fee" : d.away?.charge === "charge" ? "Charged" : "Fee to decide"}</span>
              </span>
            ) : d.state === "booked" ? (
              <span className={cn("flex leading-tight tabular-nums", stacked ? "gap-1 sm:flex-col sm:gap-0" : "flex-col")}>
                <span>{time(d.start)}<span className={stacked ? "" : "hidden sm:inline"}>{suffix(d.start)}</span></span>
                <span className={stacked ? "sm:hidden" : "hidden"}>–</span>
                <span>{time(d.end)}<span className={stacked ? "" : "hidden sm:inline"}>{suffix(d.end)}</span></span>
              </span>
            ) : (
              <span className="text-charcoal/70">{d.state === "closed" ? d.closedReason ?? "Closed" : STATE_TEXT[d.state]}</span>
            )}
          </>
        );
        const cls = cn(
          "flex w-full gap-1 rounded-xl border text-left text-[13px] text-charcoal",
          stacked ? "min-h-[48px] flex-row items-center gap-3 px-3 py-2 sm:min-h-[92px] sm:flex-col sm:items-start sm:gap-1 sm:px-2.5 sm:py-2.5" : "min-h-[92px] flex-col px-1.5 py-2.5 sm:px-2.5",
          away ? "border-lilac-400 bg-lilac-100" : d.state === "booked" ? "border-charcoal/10 bg-sand-50" : "border-charcoal/10 bg-white"
        );
        return (
          <li key={d.date} data-day={d.date} data-day-state={d.state} data-day-charge={d.away?.charge ?? (away ? "undecided" : "")}>
            {can ? (
              <button type="button" className={cn(cls, "hover:border-lilac-600 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal")} onClick={() => a?.open(d.date)} aria-label={`${label}. ${away ? "Review this absence" : "Record time away"}`}>
                {body}
              </button>
            ) : (
              <div className={cls} aria-label={label}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A heading that opens to show an editor. Whether it starts open comes from
 * the page (a link that asks for this editor, or something waiting to be
 * confirmed); after that it stays as the person left it, so a save that
 * refreshes the page never snaps it shut over its own "Saved" message.
 */
export function Disclosure({ summary, defaultOpen = false, className, id, section, correctBooking = false, children }: { summary: React.ReactNode; defaultOpen?: boolean; className?: string; id?: string; section?: string; correctBooking?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details id={id} className={className} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} data-section={section} data-correct-booking={correctBooking ? "" : undefined}>
      <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-lilac-700">{summary}</summary>
      {children}
    </details>
  );
}
