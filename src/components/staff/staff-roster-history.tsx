import Link from "next/link";
import { StatusPill } from "@/components/ui/status-pill";
import { RosterHistoryRange } from "@/components/staff/roster-history-range";
import { STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { isPhLeaveType } from "@/lib/public-holiday-leave";
import { rosterHref } from "@/lib/roster-links";
import { formatAmount, formatMinutes, type HistoryRange, type HistoryWeek, type DayLeave } from "@/lib/roster-history";
import type { StaffRosterHistory } from "@/lib/data/roster-history";
import { formatShortDate, formatTime } from "@/lib/utils";

const dayLabel = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};
const longDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};
const leaveName = (type: string) => STAFF_LEAVE_TYPE_LABEL[type as keyof typeof STAFF_LEAVE_TYPE_LABEL] ?? type;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function WeekStatus({ status }: { status: HistoryWeek["status"] }) {
  if (status === "approved") return <StatusPill tone="ready">Approved</StatusPill>;
  if (status === "draft") return <StatusPill tone="attention">Draft</StatusPill>;
  return <StatusPill tone="neutral">No roster saved</StatusPill>;
}

function LeaveLine({ l }: { l: DayLeave }) {
  const kind = l.cls === "paid" ? "paid" : l.cls === "unpaid" ? "unpaid" : l.cls === "other" ? "not counted as paid or unpaid" : "not leave";
  return (
    <span className="block" data-leave={l.type}>
      <span className="font-medium">{l.cls === "not_leave" || isPhLeaveType(l.type) ? leaveName(l.type) : `${leaveName(l.type)} leave`}</span>
      {" · "}
      {l.time ? `${formatTime(l.time.start)}–${formatTime(l.time.end)} (${formatMinutes(l.time.minutes)})` : "1 day"}
      <span className="text-charcoal/60">
        {" "}
        ({l.status === "approved" ? kind : `${l.status}, not counted`})
      </span>
      {l.coveredBy.length > 0 && (
        <span className="block text-xs text-charcoal/70" data-covered-by>
          Covered by {l.coveredBy.map((c) => c.replace(/(\d\d:\d\d)–(\d\d:\d\d)$/, (_m, a, b) => `${formatTime(a)}–${formatTime(b)}`)).join(", ")}
        </span>
      )}
    </span>
  );
}

/** The Roster history tab on a staff profile. */
export function StaffRosterHistory({
  staffId,
  firstName,
  range,
  history,
  roomId,
}: {
  staffId: string;
  firstName: string;
  range: HistoryRange;
  history: StaffRosterHistory;
  roomId: string | null;
}) {
  const backWeek = range.openWeek;

  const shortRange = (from: string, to: string) => {
    const [, m1, d1] = from.split("-").map(Number);
    const [, m2, d2] = to.split("-").map(Number);
    const mon = (m: number) => new Intl.DateTimeFormat("en-NZ", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m - 1, 1)));
    return m1 === m2 ? `${d1}–${d2} ${mon(m2)}` : `${d1} ${mon(m1)} – ${d2} ${mon(m2)}`;
  };
  const leaveBits = (w: HistoryWeek) =>
    [
      w.paidLeave.days || w.paidLeave.minutes ? `${formatAmount(w.paidLeave)} paid leave` : null,
      w.unpaidLeave.days || w.unpaidLeave.minutes ? `${formatAmount(w.unpaidLeave)} unpaid leave` : null,
      w.otherLeave.days || w.otherLeave.minutes ? `${formatAmount(w.otherLeave)} other leave` : null,
    ].filter(Boolean);

  return (
    <div className="flex flex-col gap-4" data-roster-history>
      {backWeek && (
        <Link
          href={rosterHref("/roster", backWeek, roomId)}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
          data-back-to-roster
        >
          ← Back to the roster · week of {formatShortDate(backWeek)}
        </Link>
      )}

      <section className="rounded-[1.25rem] border border-charcoal/10 bg-white" aria-labelledby="roster-history-heading">
        <div className="flex flex-col gap-3 px-5 pb-3 pt-5 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="roster-history-heading" className="text-lg font-semibold text-charcoal">
              Roster history
            </h2>
            <p className="text-sm text-charcoal/70" data-range>
              {longDate(range.from)} – {longDate(range.to)}
            </p>
          </div>
          <RosterHistoryRange staffId={staffId} active={range.key} from={range.from} to={range.to} roomId={roomId} weekView={Boolean(range.openWeek)} />
          {range.note && <p className="text-sm text-charcoal/70">{range.note}</p>}
        </div>

      {!history.ok ? (
        <p className="mx-5 mb-5 rounded-xl border border-status-action/30 bg-status-actionBg px-4 py-3 text-sm text-status-action sm:mx-6">
          Roster history couldn&apos;t be loaded ({history.error}). Nothing is shown rather than totals that might be wrong.
        </p>
      ) : (
        <>
          <dl className="mx-5 grid grid-cols-2 gap-y-3 rounded-2xl bg-lilac-50 px-1 py-3 sm:mx-6 lg:grid-cols-4" data-summary>
            {[
              {
                label: "Rostered hours",
                value: formatMinutes(history.summary.rosteredMinutes),
                hint: "Approved rosters only",
                key: "hours",
              },
              {
                label: "Days rostered",
                value: String(history.summary.daysRostered),
                hint: plural(history.summary.shiftCount, "shift"),
                key: "days",
              },
              {
                label: "Paid leave",
                value: formatAmount(history.summary.paidLeave),
                hint:
                  Object.entries(history.summary.paidByType)
                    .map(([t, a]) => `${leaveName(t)} ${formatAmount(a)}`)
                    .join(" · ") || "Annual and sick leave",
                key: "paid",
              },
              {
                label: "Unpaid leave",
                value: formatAmount(history.summary.unpaidLeave),
                hint: "Unpaid leave records",
                key: "unpaid",
              },
            ].map((t, i) => (
              <div key={t.key} className={`px-4 ${i % 2 === 1 ? "border-l border-charcoal/10" : ""} ${i === 2 ? "lg:border-l lg:border-charcoal/10" : ""}`} data-tile={t.key}>
                <dt className="text-sm text-charcoal/70">{t.label}</dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-charcoal" data-value>
                  {t.value}
                </dd>
                <dd className="text-xs text-charcoal/60" data-hint>
                  {t.hint}
                </dd>
              </div>
            ))}
          </dl>

          <div className="px-5 pt-3 sm:px-6">
          {history.summary.onlyDrafts ? (
            <p className="rounded-xl border-l-4 border-status-attention bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-only-drafts>
              Only draft rosters in this period — none of {firstName}&apos;s shifts are in an approved roster yet, so they
              aren&apos;t in the totals. Drafts: {formatMinutes(history.summary.draftMinutes)} across{" "}
              {plural(history.summary.draftShiftCount, "shift")}.
            </p>
          ) : history.summary.draftShiftCount > 0 ? (
            <p className="text-sm text-charcoal/70" data-draft-note>
              Not in the totals: {formatMinutes(history.summary.draftMinutes)} ({plural(history.summary.draftShiftCount, "shift")}) in{" "}
              {plural(history.summary.draftWeeks, "draft week")}.
            </p>
          ) : null}
          {(history.summary.otherLeave.days > 0 || history.summary.otherLeave.minutes > 0) && (
            <p className="text-sm text-charcoal/70">
              Other leave: {formatAmount(history.summary.otherLeave)} — listed below, not counted as paid or unpaid.
            </p>
          )}
          </div>

          <ul className="mt-2 divide-y divide-charcoal/10 border-t border-charcoal/10" data-weeks>
            {history.weeks.map((w) => (
              <li key={w.weekStart}>
                <details open={w.weekStart === range.openWeek} className="group" data-week={w.weekStart}>
                  <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-5 py-3.5 hover:bg-charcoal/[0.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal sm:grid-cols-[6.5rem_auto_1fr_auto_auto] sm:px-6 [&::-webkit-details-marker]:hidden">
                    <span className="font-semibold text-charcoal">{shortRange(w.from, w.to)}</span>
                    <span className="justify-self-end sm:justify-self-start">
                      <WeekStatus status={w.status} />
                    </span>
                    <span className="text-sm text-charcoal/70" data-week-totals>
                      {w.shiftCount === 0 ? "No shifts" : `${plural(w.shiftCount, "shift")} · ${plural(w.daysRostered, "day")}`}
                      {w.status === "draft" && w.shiftCount > 0 ? " (draft — not in totals)" : ""}
                      {leaveBits(w).length > 0 ? ` · ${leaveBits(w).join(" · ")}` : ""}
                    </span>
                    <span className="text-right font-semibold tabular-nums text-charcoal" data-week-hours>
                      {w.shiftCount === 0 ? "" : formatMinutes(w.rosteredMinutes)}
                    </span>
                    <span aria-hidden="true" className="hidden text-charcoal/50 transition-transform group-open:rotate-90 sm:inline">
                      ›
                    </span>
                  </summary>
                  <div className="border-t border-charcoal/10 bg-canvas/40 px-5 pb-3 pt-2 sm:px-6">
                    {w.partial && (
                      <p className="pb-1 text-xs text-charcoal/60">
                        Only {formatShortDate(w.from)} – {formatShortDate(w.to)} are inside the dates chosen.
                      </p>
                    )}
                    <ul className="divide-y divide-charcoal/5">
                      {w.days.map((d) => (
                        <li key={d.date} className="grid grid-cols-[5.5rem_1fr] gap-3 py-2 text-sm sm:grid-cols-[7rem_1fr]" data-day={d.date}>
                          <span className="text-charcoal/70">{dayLabel(d.date)}</span>
                          <span className="min-w-0 text-charcoal">
                            {d.shifts.map((s) => (
                              <span key={s.id} className="block" data-day-shift>
                                <span className="tabular-nums">
                                  {formatTime(s.start)}–{formatTime(s.end)}
                                </span>{" "}
                                · <span className="font-medium">{s.label}</span>
                                {s.cover && (
                                  <span className="text-charcoal/70">
                                    {" "}
                                    (covering {s.cover.room} {formatTime(s.cover.from)}–{formatTime(s.cover.to)})
                                  </span>
                                )}{" "}
                                <span className="text-charcoal/60">· {formatMinutes(s.minutes)}</span>
                                {s.coveringFor && <span className="text-charcoal/70"> · covering {s.coveringFor}</span>}
                                {s.notes && <span className="block text-xs text-charcoal/60">{s.notes}</span>}
                              </span>
                            ))}
                            {d.leave.map((l) => (
                              <LeaveLine key={l.id} l={l} />
                            ))}
                            {d.shifts.length === 0 && d.leave.length === 0 && <span className="text-charcoal/50">Not rostered</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <Link
                      href={rosterHref("/roster", w.weekStart, roomId)}
                      className="mt-2 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
                      data-open-roster-week
                    >
                      Open the roster for the week of {formatShortDate(w.weekStart)} →
                    </Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>

          <p className="border-t border-charcoal/10 px-5 py-4 text-xs text-charcoal/60 sm:px-6">
            Approved shifts only: these are planned hours, not clocked hours. Rostered time is scheduled time from saved rosters — Float, Admin and Event shifts count towards hours without
            being assigned to a room, and each shift shows the room or role it was saved with. Hours worked aren&apos;t shown:
            Earlydesk has no attendance or timesheet record for staff. Leave counts approved leave records on weekdays; leave
            saved as whole days shows as days, not hours.
          </p>
        </>
      )}
      </section>
    </div>
  );
}
