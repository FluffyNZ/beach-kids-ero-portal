"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loadAvailabilityWeeks, saveAvailabilityChanges, type AvailabilityDays } from "@/lib/actions/availability-changes";
import { DAY_CHOICES, checkShift, clockTime, draftOfDay, draftProblem, draftChanged, longDay, protectedReason, saveOf, usuallyLabel, withDraft, type DayDraft } from "@/lib/staff-availability";
import { DayChoiceFields } from "./day-choice-fields";
import { savedMessage } from "./change-availability-drawer";

/**
 * One date's availability, recorded without leaving the roster. From a shift
 * that doesn't fit: "Available this day only", starting from the shift's
 * times. From an empty cell: any change for that date. Either can make one
 * other day that week unavailable in the same save.
 */
export function OneDayAvailability({
  staffId,
  staffName,
  weekStartDate,
  date,
  shiftTimes = null,
  onDone,
  onCancel,
  onWholeWeek,
}: {
  staffId: string;
  staffName: string;
  weekStartDate: string;
  date: string;
  /** The shift being looked at, when opened from one. */
  shiftTimes?: { start: string; end: string } | null;
  onDone: (message: string) => void;
  onCancel: () => void;
  onWholeWeek: () => void;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const first = staffName.split(" ")[0];
  const fromShift = shiftTimes !== null;
  const [data, setData] = useState<AvailabilityDays | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<DayDraft | null>(fromShift ? { choice: "available", start: shiftTimes!.start, end: shiftTimes!.end } : null);
  const [swap, setSwap] = useState(false);
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let on = true;
    setError(null);
    loadAvailabilityWeeks(staffId, weekStartDate)
      .catch(() => ({ ok: false as const, error: "Their availability couldn’t be loaded. Check your connection and try again." }))
      .then((r) => {
        if (!on) return;
        if (!r.ok) return setError(r.error);
        setData(r);
        setDraft((p) => p ?? draftOfDay(r.days.find((d) => d.date === date)!));
      });
    return () => void (on = false);
  }, [staffId, weekStartDate, date, attempt]);

  useEffect(() => {
    if (fromShift) box.current?.querySelector<HTMLElement>("input[type=time]")?.focus();
  }, [fromShift]);

  const day = data?.days.find((d) => d.date === date) ?? null;
  const locked = day ? protectedReason(day, first) : null;
  const canSwap = draft?.choice === "available" || draft?.choice === "open_close";
  const others = (data?.days ?? []).filter((d) => d.date !== date);
  const otherDay = others.find((d) => d.date === other) ?? null;
  const otherShifts = otherDay ? data!.shifts[other] ?? [] : [];
  const stillOutside = day && draft && fromShift && !draftProblem(day, draft) && checkShift(withDraft(day, draft), shiftTimes!.start, shiftTimes!.end, first).level === "conflict";
  const ownShifts = day && draft && !fromShift && !draftProblem(day, draft) ? (data!.shifts[date] ?? []).filter((s) => checkShift(withDraft(day, draft), s.start, s.end, first).level === "conflict") : [];
  const changed = Boolean(day && draft && draftChanged(day, draft)) || Boolean(swap && canSwap && otherDay && otherDay.pattern.mode !== "unavailable");

  async function save() {
    if (!day || !draft || busy) return;
    const problem = draftProblem(day, draft);
    if (problem) return setError(problem);
    if (swap && canSwap && !otherDay) return setError("Choose the other day, or untick it.");
    const changes = [
      ...(draftChanged(day, draft) ? [saveOf(day, draft)] : []),
      ...(swap && canSwap && otherDay ? [{ ...saveOf(otherDay, { choice: "unavailable", start: "", end: "" }) }] : []),
    ];
    if (!changes.length) return setError("Nothing has been changed.");
    setBusy(true);
    setError(null);
    const r = await saveAvailabilityChanges({ staffId, firstName: first, changes, link: changes.length > 1 }).catch(() => ({ ok: false as const, error: "The change couldn’t be saved. Check your connection and try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(savedMessage(first, r));
    startTransition(() => router.refresh()); // the warning, markers and suggestions are worked out again
  }

  return (
    <div
      ref={box}
      className={fromShift ? "flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50 p-3.5" : "flex flex-col gap-3"}
      // Sits inside the shift's own form: Enter here must never save the shift.
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          save();
        }
      }}
      role="group"
      aria-label={fromShift ? "Available this day only" : "Availability for this day"}
      data-one-day
    >
      <div>
        <p className="text-sm font-semibold text-charcoal">{fromShift ? "Available this day only" : longDay(date)}</p>
        <p className="text-xs text-charcoal/70">
          {fromShift ? `${longDay(date)}. ` : ""}
          {day ? `${usuallyLabel(day).replace(/^./, (c) => c.toUpperCase())}. ` : ""}
          {first}&apos;s regular availability isn&apos;t changed.
        </p>
      </div>

      {locked ? (
        <p className="rounded-lg bg-charcoal/[0.05] px-3 py-2 text-sm text-charcoal/80">{locked}</p>
      ) : draft ? (
        <>
          <DayChoiceFields label={longDay(date)} value={draft} onChange={(x) => { setDraft(x); setError(null); }} choices={fromShift ? DAY_CHOICES.filter((c) => c.value === "available" || c.value === "open_close") : DAY_CHOICES} suggested={day?.regular.mode === "times" ? { start: day.regular.start, end: day.regular.end } : { start: day?.opens ?? "08:30", end: day?.closes ?? "15:00" }} disabled={busy} />
          {stillOutside && <p className="text-xs text-status-action">The {clockTime(shiftTimes!.start)}–{clockTime(shiftTimes!.end)} shift still won&apos;t fit these hours.</p>}
          {ownShifts.length > 0 && <p className="text-xs text-status-action">{first} is rostered {ownShifts.map((s) => `${clockTime(s.start)}–${clockTime(s.end)}`).join(", ")}. The shift stays and is marked for you to review.</p>}
          {canSwap && (
            <div className="flex flex-col gap-2">
              <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-charcoal">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-charcoal"
                  checked={swap}
                  disabled={busy || !data}
                  onChange={(e) => {
                    setSwap(e.target.checked);
                    setError(null);
                  }}
                />
                Unavailable on another day instead
              </label>
              {swap && (
                <>
                  <select aria-label="Day they're unavailable instead" className="input min-h-[44px] text-base sm:text-sm" value={other} onChange={(e) => { setOther(e.target.value); setError(null); }} disabled={busy}>
                    <option value="">Choose the day…</option>
                    {others.map((d) => {
                      const why = d.closed ? "centre closed" : protectedReason(d, first) ? "on leave" : d.pattern.mode === "unavailable" ? "already unavailable" : null;
                      return (
                        <option key={d.date} value={d.date} disabled={why !== null}>
                          {longDay(d.date)} · {why ?? usuallyLabel(d)}
                        </option>
                      );
                    })}
                  </select>
                  {otherShifts.length > 0 && (
                    <p className="text-xs text-status-action" data-other-clash>
                      {first} is rostered {otherShifts.map((s) => `${clockTime(s.start)}–${clockTime(s.end)}`).join(", ")} that day. The shift stays and is marked for you to review.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </>
      ) : (
        !error && <p role="status" className="text-sm text-charcoal/70">Loading…</p>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!locked && (data || !error) && (
          <button type="button" className="btn-primary min-h-[44px]" onClick={save} disabled={busy || !day || !changed} data-save-day>
            {busy ? "Saving…" : "Save availability"}
          </button>
        )}
        {error && !data && (
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        )}
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="min-h-[44px] rounded px-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={onWholeWeek} disabled={busy}>
          Change more days
        </button>
      </div>
    </div>
  );
}
