"use client";

import { childHref } from "@/lib/children/profile-links";
import { mondayOfDateString as weekStartOf } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SearchIcon } from "@/components/icons";
import { Modal } from "@/components/ui/modal";
import { AttendanceTabs } from "./attendance-tabs";
import { cancelPlannedAbsence, savePlannedAbsences } from "@/lib/actions/planned-absences";
import { isValidDate, longDate, rangeTitle, shortDate } from "@/lib/calendar/dates";
import { getRoomColorClasses } from "@/lib/constants";
import type { AbsenceCell, AbsenceCharge, AbsenceRow, AbsenceWeek } from "@/lib/planned-absences";
import { AWAY_REASON_LABEL, awayDatesLabel, type AwayReason } from "@/lib/time-away";
import { addDays, cn, formatCurrency, mondayOfDateString } from "@/lib/utils";

type Props = { week: AbsenceWeek; initialRoom: string };
type Detail = { row: AbsenceRow; cell: AbsenceCell };

const dayLabel = (date: string) => shortDate(date, date.slice(0, 4));
const canTick = (cell: AbsenceCell) => !cell.blocked && !cell.existing;
const normalise = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const feeLabel = (charge: AbsenceCharge | null) =>
  charge === "charge" ? "Charge as booked" : charge === "waive" ? "No charge" : "Time away";
const tickStyle = "h-5 w-5 shrink-0 cursor-pointer rounded accent-charcoal disabled:cursor-default disabled:opacity-40";

// A group tick only changes the eligible rows in view. A partially ticked
// group fills in the missing dates instead of clearing the existing ticks.
function GroupTick({ count, total, label, onChange }: {
  count: number; total: number; label: string; onChange: (checked: boolean) => void;
}) {
  return (
    <input type="checkbox" className={tickStyle} aria-label={label}
      ref={(input) => { if (input) input.indeterminate = count > 0 && count < total; }}
      disabled={!total} checked={total > 0 && count === total} onChange={(e) => onChange(e.target.checked)} />
  );
}

export function PlannedAbsences(props: Props) {
  return <WeekGrid key={props.week.weekStart} {...props} />;
}

function WeekGrid({ week, initialRoom }: Props) {
  const router = useRouter();
  const { weekStart, today, dates, rows } = week;
  const [room, setRoom] = useState(() =>
    rows.some((row) => (row.roomId ?? "none") === initialRoom) ? initialRoom : "");
  const [query, setQuery] = useState("");
  // An empty set means a child is selected for the date buttons, but
  // no absence is going to be saved for them until a date is ticked.
  const [ticks, setTicks] = useState(new Map<string, Set<string>>());
  const [review, setReview] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reason, setReason] = useState<AwayReason>("holiday");
  const [note, setNote] = useState("");
  const [charge, setCharge] = useState<AbsenceCharge | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = saving || pending;

  const rooms = new Map(rows.map((row) => [row.roomId ?? "none", row.roomName ?? "No room"]));
  const visible = rows.filter((row) => (!room || (row.roomId ?? "none") === room) && normalise(row.name).includes(normalise(query)));
  const eligible = visible.filter((row) => row.cells.some(canTick));
  const selected = eligible.filter((row) => ticks.has(row.childId));
  const groups = rows.map((row) => ({
    row, days: row.cells.filter((cell) => ticks.get(row.childId)?.has(cell.date)),
  })).filter(({ days }) => days.length > 0);
  const count = groups.reduce((total, g) => total + g.days.length, 0);
  const hidden = groups.filter(({ row }) => !visible.includes(row)).length;
  const summary = count + (count === 1 ? " day" : " days") + " for " + groups.length + (groups.length === 1 ? " child" : " children");
  const fixed = groups.filter(({ row }) => row.fixed);
  const reduction = fixed.reduce((total, { row, days }) => total + (row.fixedWaiverAmounts?.[days.length] ?? 0), 0);
  const existing = detail?.cell.existing;
  const range = rangeTitle(weekStart, addDays(weekStart, 4));

  useEffect(() => {
    if (!count) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    function guardLink(e: MouseEvent) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element)?.closest?.("a[href]");
      if (link && link.getAttribute("target") !== "_blank" && !window.confirm("Leave without saving the ticked dates?")) {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guardLink, true);
    };
  }, [count]);

  function changeWeek(date: string) {
    if (!isValidDate(date)) return;
    const monday = mondayOfDateString(date);
    if (monday === weekStart || (count && !window.confirm("Change week and discard the ticked dates?"))) return;
    const params = new URLSearchParams({ week: monday });
    if (room) params.set("room", room);
    startTransition(() => router.push("/children/hours/absences?" + params));
  }

  function tick(targets: AbsenceRow[], checked: boolean, date?: string) {
    const next = new Map(ticks);
    for (const { childId } of targets) {
      const days = new Set(next.get(childId));
      if (!date && !checked) next.delete(childId);
      else {
        if (date && checked) days.add(date);
        if (date && !checked) days.delete(date);
        next.set(childId, days);
      }
    }
    // A fee choice was for the previous group of child/dates only.
    setCharge(null);
    setTicks(next);
    setMessage("");
  }

  function clear() {
    setTicks(new Map());
    setCharge(null);
    setNote("");
    setReason("holiday");
  }

  function closeDialog() {
    setReview(false);
    setDetail(null);
    setError("");
  }

  async function submit() {
    if (busy || (!detail && !charge)) return;
    setSaving(true);
    setError("");
    try {
      if (detail && existing) {
        const result = await cancelPlannedAbsence({
          weekStart, childId: detail.row.childId, date: detail.cell.date, id: existing.id,
        });
        if (!result.ok) return setError(result.error);
        setMessage("Absence cancelled. You can now tick that day again to change the fee.");
      } else if (review && charge) {
        const entries = groups.flatMap(({ row, days }) =>
          days.map(({ date }) => ({ childId: row.childId, date, charge })));
        const result = await savePlannedAbsences({ weekStart, entries, reason, note: note.trim() });
        if (!result.ok) return setError(result.error);
        setMessage("Saved " + summary + " · " + feeLabel(charge));
        clear();
      }
      closeDialog();
      startTransition(() => router.refresh());
    } catch {
      setError("Couldn’t confirm this change. Check the week before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Planned absences" className="min-w-0 space-y-3 text-sm">
      <AttendanceTabs week={weekStart} room={room} planned />
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="space-y-3 rounded-2xl border border-charcoal/10 bg-white p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary px-3" aria-label="Previous week" onClick={() => changeWeek(addDays(weekStart, -7))}>←</button>
            <strong className="flex-1 text-center font-semibold sm:flex-none sm:px-2">{range}</strong>
            <button className="btn-secondary px-3" aria-label="Next week" onClick={() => changeWeek(addDays(weekStart, 7))}>→</button>
            <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
              <button className="btn-ghost whitespace-nowrap" onClick={() => changeWeek(today)}>This week</button>
              <input type="date" className="input min-w-0" aria-label="Jump to the week containing this date"
                value={weekStart} onChange={(e) => changeWeek(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-0 flex-[2_1_12rem]">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/60" />
              <input type="search" className="input pl-9" placeholder="Find a child" aria-label="Find a child"
                value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <select aria-label="Filter by room" className="input min-w-0 flex-[1_1_8rem]" value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">All rooms</option>
              {Array.from(rooms, ([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        </div>

        <p className="text-charcoal/80">
          Tick each day away, or select children first and tick a date at the top for all selected children in view.
          Choose whether to charge when you review.
        </p>
        {dates.some((day) => day.closed || day.reduced) && (
          <div className="rounded-xl bg-status-attentionBg px-3 py-2 text-xs">
            {dates.map(({ date, closed, reduced }) => (closed || reduced) && (
              <p key={date}><strong>{dayLabel(date)}</strong> · {closed ? "Closed · " + closed : reduced}</p>
            ))}
          </div>
        )}
        {message && <p role="status" className="rounded-xl bg-status-readyBg px-3 py-2">{message}</p>}

        {visible.length > 0 ? (
          <div className="max-h-[65vh] overflow-auto rounded-2xl border border-charcoal/10 bg-white"
            role="region" tabIndex={0} aria-label="Days away by child">
            <table className="w-full min-w-[340px] table-fixed border-separate border-spacing-0 text-center text-xs sm:text-sm">
              <caption className="sr-only">Planned absences for {range}. Only available booked days can be ticked.</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 top-0 z-30 w-[116px] border-b border-charcoal/10 bg-canvas text-left sm:w-[30%]">
                    <label className="flex min-h-16 cursor-pointer items-center gap-2 p-2 sm:px-4">
                      <GroupTick count={selected.length} total={eligible.length} label="Select all eligible children in view"
                        onChange={(checked) => tick(eligible, checked)} />
                      <span>Children<span className="block font-normal text-charcoal/70">{selected.length} selected</span></span>
                    </label>
                  </th>
                  {dates.map(({ date, closed }, i) => {
                    const targets = selected.filter((row) => canTick(row.cells[i]));
                    const ticked = targets.filter((row) => ticks.get(row.childId)?.has(date)).length;
                    return (
                      <th scope="col" key={date} className={cn("sticky top-0 z-20 border-b border-charcoal/10", date === today ? "bg-lilac-100" : "bg-canvas")}>
                        <label className="flex min-h-16 flex-col items-center justify-center gap-1 py-2">
                          <span className="sm:hidden">{dayLabel(date).split(" ")[0]}<br />{Number(date.slice(-2))}</span>
                          <span className="hidden sm:inline">{dayLabel(date)}</span>
                          {closed ? <span className="text-[10px] font-normal">Closed</span> : (
                            <GroupTick count={ticked} total={targets.length} label={"Tick " + longDate(date) + " for selected children in view"}
                              onChange={(checked) => tick(targets, checked, date)} />
                          )}
                        </label>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const chosen = ticks.get(row.childId);
                  return (
                    <tr key={row.childId} className="group">
                      <th scope="row" className={cn("sticky left-0 z-10 border-b border-charcoal/10 text-left font-medium", chosen ? "bg-lilac-100" : "bg-white group-hover:bg-canvas")}>
                        <label className="flex min-h-14 items-center gap-2 p-2 sm:px-4">
                          <input type="checkbox" aria-label={"Select " + row.name} checked={!!chosen} disabled={!row.cells.some(canTick)}
                            className={tickStyle} onChange={(e) => tick([row], e.target.checked)} />
                          <span className="min-w-0 break-words">
                            {row.name}
                            <span className="block text-[11px] font-normal text-charcoal/70 sm:text-xs">
                              <span className={cn("mr-1 inline-block h-2 w-2 rounded-full", getRoomColorClasses(row.roomColor).chip)} />
                              {row.roomName ?? "No room"}
                            </span>
                          </span>
                        </label>
                      </th>
                      {row.cells.map((cell) => {
                        const { date, existing: away, blocked, hours } = cell;
                        const checked = chosen?.has(date) ?? false;
                        const label = row.name + ", " + longDate(date);
                        return (
                          <td key={date} className={cn("border-b border-charcoal/10", checked ? "bg-lilac-100" : chosen ? "bg-lilac-50" : "group-hover:bg-canvas")}>
                            {away ? (
                              <button className={cn("min-h-11 w-full rounded-lg px-0.5 text-[11px] font-medium leading-tight hover:underline sm:w-auto sm:px-2 sm:text-xs",
                                away.charge === "waive" ? "bg-status-readyBg" : "bg-lilac-100 text-lilac-700")}
                                aria-label={label + ", away, " + feeLabel(away.charge)} onClick={() => setDetail({ row, cell })}>
                                {away.charge === "charge" ? "Charge" : feeLabel(away.charge)}
                              </button>
                            ) : blocked ? (
                              <button title={blocked} aria-label={label + ": " + blocked} className="min-h-11 w-full text-charcoal/60 hover:text-charcoal"
                                onClick={() => setDetail({ row, cell })}>—</button>
                            ) : (
                              <label className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1">
                                <input type="checkbox" className={tickStyle} checked={checked} aria-label={label + ", " + hours + " hours booked"}
                                  onChange={(e) => tick([row], e.target.checked, date)} />
                                <span className="text-[11px] leading-none text-charcoal/70">{Number(hours.toFixed(2))}h</span>
                              </label>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-2xl border border-charcoal/10 bg-white px-4 py-8 text-center">
            {rows.length ? "No children match those filters." : "No children to show this week."}
            {(query || room) && <button className="btn-ghost" onClick={() => { setQuery(""); setRoom(""); }}>Clear filters</button>}
          </div>
        )}

        <div className="sticky bottom-2 z-30 flex flex-wrap items-center gap-2 rounded-2xl border border-charcoal/10 bg-white p-3 shadow-card">
          <div className="mr-auto">
            <p className="font-semibold" aria-live="polite">{count ? summary : "No dates ticked"}</p>
            {hidden > 0 && <p className="text-xs">Includes {hidden} {hidden === 1 ? "child" : "children"} hidden by filters</p>}
          </div>
          {ticks.size > 0 && <button className="btn-ghost px-2" onClick={clear}>Clear all</button>}
          <button className="btn-primary" disabled={!count} onClick={() => setReview(true)}>Review &amp; set fees</button>
        </div>
        <p className="text-xs text-charcoal/70">Tap a saved absence to see details, or a dash to see why a date is unavailable.</p>
      </fieldset>

      <Modal open={review || !!detail} title={review ? "Review absences" : existing ? "Planned absence" : "Date unavailable"}
        onClose={() => { if (!busy) closeDialog(); }}>
        {review ? (
          <div className="space-y-4">
            <p><strong>{summary}</strong> · {range}</p>
            <ul className="max-h-40 divide-y divide-charcoal/10 overflow-auto rounded-xl bg-canvas px-3">
              {groups.map(({ row, days }) => (
                <li key={row.childId} className="py-2">
                  <span className="font-medium">{row.name}</span>
                  <span className="text-xs text-charcoal/70"> · {row.roomName ?? "No room"}{row.fixed && " · Fixed fee"}</span>
                  <p className="text-xs">{days.map(({ date }) => dayLabel(date)).join(", ")}</p>
                </li>
              ))}
            </ul>
            <fieldset disabled={busy}>
              <legend className="mb-2 font-medium">Fees for all ticked days</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["charge", "waive"] as const).map((mode) => (
                  <label key={mode} className={cn("flex cursor-pointer items-center gap-2 rounded-xl border p-3 font-medium",
                    charge === mode ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15")}>
                    <input type="radio" className={tickStyle} name="charge" value={mode}
                      checked={charge === mode} onChange={() => setCharge(mode)} />
                    {feeLabel(mode)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-charcoal/75">
                Children won’t be expected. Their regular bookings stay the same. Reduced hours still apply.
                Save charged and uncharged days separately.
              </p>
              {charge === "waive" && fixed.length > 0 && (
                <p className="mt-2 rounded-xl bg-lilac-50 p-3">
                  {fixed.every(({ row }) => row.fixedWaiverAmounts) ?
                    <strong>Fixed fee reduction: {formatCurrency(reduction)} before WINZ. </strong> :
                    <strong>Some fixed fees need checking in Fees before the total can be shown. </strong>}
                  Fixed weekly fees are split equally across open booked weekdays.
                </p>
              )}
            </fieldset>
            <label className="block">
              <span className="mb-1 block font-medium">Reason</span>
              <select className="input" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value as AwayReason)}>
                {Object.entries(AWAY_REASON_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium">Note for all selected children <span className="font-normal text-charcoal/70">(optional)</span></span>
              <input className="input" value={note} maxLength={220} disabled={busy} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
        ) : detail && (
          <div className="space-y-3">
            <p><strong>{detail.row.name}</strong> · {existing ? awayDatesLabel(existing.start, existing.end) : longDate(detail.cell.date)}</p>
            {existing && (
              <>
                <p>{AWAY_REASON_LABEL[existing.reason]} · {feeLabel(existing.charge)}</p>
                {existing.note && <p className="break-words rounded-lg bg-canvas p-3">{existing.note}</p>}
              </>
            )}
            {existing && existing.start !== existing.end ? (
              <p>This day is part of a longer absence.{" "}
                <Link className="font-medium text-lilac-700 underline" href={childHref(detail.row.childId, { tab: "bookings", week: weekStartOf(detail.cell.date), edit: "absence", day: detail.cell.date, back: "/children/hours/absences?week=" + weekStartOf(detail.cell.date) })} data-open-absence>
                  Change this day or its fee
                </Link>{" "}
                without re-entering the rest.
              </p>
            ) : existing && detail.cell.canCancel ? (
              <p>Cancelling removes the absence and its fee choice. To change the fee, cancel first, then tick this day again.</p>
            ) : (
              <p>
                {detail.cell.blocked ?? "This absence can’t be changed here."}{" "}
                {existing && (
                  <Link className="font-medium text-lilac-700 underline" href={childHref(detail.row.childId, { tab: "bookings", week: weekStartOf(detail.cell.date), edit: "absence", day: detail.cell.date, back: "/children/hours/absences?week=" + weekStartOf(detail.cell.date) })} data-open-absence>
                    Open it on their profile
                  </Link>
                )}
              </p>
            )}
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded-lg bg-status-actionBg p-3">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button className="btn-secondary" disabled={busy} onClick={closeDialog}>{review ? "Back to dates" : "Close"}</button>
          {review ? (
            <button className="btn-primary" disabled={busy || !charge || !count} onClick={submit}>{busy ? "Saving…" : "Save absences"}</button>
          ) : existing && existing.start === existing.end && detail?.cell.canCancel && (
            <button className="btn-danger" disabled={busy} onClick={submit}>{busy ? "Cancelling…" : "Cancel absence"}</button>
          )}
        </div>
      </Modal>
    </section>
  );
}
