"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Drawer } from "@/components/ui/drawer";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { CalendarIcon, ChevronRightIcon, InfoIcon } from "@/components/icons";
import { addDays, cn, formatShortDate, mondayOfDateString } from "@/lib/utils";
import { loadAvailabilityWeeks, saveAvailabilityChanges, type DayShift } from "@/lib/actions/availability-changes";
import { checkShift, clockTime, draftChanged, draftOfDay, draftProblem, longDay, normaliseDraft, protectedReason, saveOf, shortDay, usuallyLabel, withDraft, type DayAvailability, type DayDraft } from "@/lib/staff-availability";
import { DayChoiceFields } from "./day-choice-fields";

export type AvailabilityPerson = { id: string; full_name: string; photo_url?: string | null };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What was saved, in one sentence or two, for the page to show. */
export function savedMessage(name: string, r: { saved: string[]; removed: string[]; conflicts: { date: string }[] }): string {
  const parts: string[] = [];
  if (r.saved.length) parts.push(`One-off availability saved for ${name}: ${list(r.saved.map(shortDay))}.`);
  if (r.removed.length) parts.push(`${name}'s regular availability applies again on ${list(r.removed.map(shortDay))}.`);
  const days = Array.from(new Set(r.conflicts.map((c) => c.date)));
  if (days.length) parts.push(`${name} is still rostered on ${list(days.map(shortDay))}. ${days.length === 1 ? "That shift is" : "Those shifts are"} kept and marked on the roster for you to review.`);
  return parts.join(" ");
}

/**
 * Change availability: one person's Monday to Friday for a week, each date
 * starting from what applies now. Only dates that were really changed are
 * saved, all together, and their regular pattern is never touched.
 */
export function ChangeAvailabilityDrawer({ person, weekStartDate, onClose, onSaved }: { person: AvailabilityPerson; weekStartDate: string; onClose: () => void; onSaved: (message: string) => void }) {
  const first = person.full_name.split(" ")[0];
  const [week, setWeek] = useState(mondayOfDateString(weekStartDate));
  const [days, setDays] = useState<Record<string, DayAvailability>>({});
  const [shifts, setShifts] = useState<Record<string, DayShift[]>>({});
  const [drafts, setDrafts] = useState<Record<string, DayDraft>>({});
  const [note, setNote] = useState<string | null>(null); // null = not touched
  const [noteWeek, setNoteWeek] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "save" | "repeat">(null);
  const [confirming, setConfirming] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const load = useCallback(
    async (from: string, weeks = 1) => {
      const r = await loadAvailabilityWeeks(person.id, from, weeks).catch(() => ({ ok: false as const, error: "Their availability couldn’t be loaded. Check your connection and try again." }));
      if (!r.ok) return r;
      const byDate = Object.fromEntries(r.days.map((d) => [d.date, d]));
      if (alive.current) {
        setDays((p) => ({ ...p, ...byDate }));
        setShifts((p) => ({ ...p, ...r.shifts }));
      }
      return { ok: true as const, byDate };
    },
    [person.id]
  );

  const shown = Array.from({ length: 5 }, (_, i) => addDays(week, i));
  const loaded = shown.every((d) => days[d]);
  const goToWeek = useCallback(
    (to: string) => {
      setWeek(to);
      setMessage(null);
      setLoadError(null);
    },
    []
  );
  useEffect(() => {
    if (loaded) return;
    let on = true;
    load(week).then((r) => on && !r.ok && setLoadError(r.error));
    return () => void (on = false);
  }, [week, loaded, load]);

  const draftFor = (d: string): DayDraft => drafts[d] ?? draftOfDay(days[d]);
  const changed = Object.keys(drafts)
    .filter((d) => days[d] && draftChanged(days[d], drafts[d]))
    .sort();
  const oneOffDates = shown.filter((d) => days[d]?.oneOff && !protectedReason(days[d], first));
  const savedNotes = Array.from(new Set(oneOffDates.map((d) => days[d].oneOff!.note ?? "")));
  const noteValue = note ?? (savedNotes.length === 1 ? savedNotes[0] : "");
  const noteDates = note === null || !noteWeek ? [] : Array.from({ length: 5 }, (_, i) => addDays(noteWeek, i)).filter((d) => days[d]?.oneOff && !protectedReason(days[d], first) && (days[d].oneOff!.note ?? "") !== note.trim());
  const toSave = Array.from(new Set([...changed, ...noteDates])).sort();
  const dirty = toSave.length > 0;
  const anyOneOff = loaded && shown.some((d) => !protectedReason(days[d], first) && draftFor(d).choice !== "regular");

  const set = (d: string, x: DayDraft) => {
    setDrafts((p) => ({ ...p, [d]: x }));
    setError(null);
    setMessage(null);
  };
  const requestClose = useCallback(() => {
    if (busy) return;
    if (dirty) setConfirming(true);
    else onClose();
  }, [busy, dirty, onClose]);

  function suggested(d: DayAvailability) {
    const p = d.pattern.mode === "times" ? d.pattern : d.regular.mode === "times" ? d.regular : null;
    if (p) return { start: p.start, end: p.end };
    const usual = shown.map((x) => days[x]?.regular).find((x) => x?.mode === "times");
    return usual && usual.mode === "times" ? { start: usual.start, end: usual.end } : { start: d.opens ?? "08:30", end: d.closes ?? "15:00" };
  }

  async function repeatWeek() {
    const source = shown.filter((d) => !protectedReason(days[d], first) && normaliseDraft(days[d], draftFor(d)).choice !== "regular");
    const problem = source.map((d) => draftProblem(days[d], draftFor(d))).find(Boolean);
    if (problem) return setError(problem);
    setBusy("repeat");
    setError(null);
    const r = await load(addDays(week, 7), repeat);
    if (!alive.current) return;
    setBusy(null);
    if (!r.ok) return setError(r.error);
    const next: Record<string, DayDraft> = {};
    const skipped: string[] = [];
    for (let w = 1; w <= repeat; w++)
      for (const d of source) {
        const to = addDays(d, 7 * w);
        if (protectedReason(r.byDate[to], first)) skipped.push(to);
        else next[to] = { ...draftFor(d) };
      }
    setDrafts((p) => ({ ...p, ...next }));
    setMessage(`Repeated for the next ${repeat === 1 ? "week" : `${repeat} weeks`}.${skipped.length ? ` Left out ${list(skipped.map(shortDay))}, because leave or a closure already applies.` : ""} Nothing is saved until you press Save changes.`);
  }

  async function save() {
    if (busy) return;
    for (const d of toSave) {
      const problem = draftProblem(days[d], draftFor(d));
      if (problem) {
        if (!shown.includes(d)) setWeek(mondayOfDateString(d));
        return setError(problem);
      }
    }
    setBusy("save");
    setError(null);
    const r = await saveAvailabilityChanges({
      staffId: person.id,
      firstName: first,
      changes: toSave.map((d) => saveOf(days[d], draftFor(d), note === null ? undefined : note)),
    }).catch(() => ({ ok: false as const, error: "The change couldn’t be saved. Check your connection and try again." }));
    if (!alive.current) return;
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onSaved(savedMessage(first, r));
  }

  return (
    <Drawer
      open
      onRequestClose={requestClose}
      title="Change availability"
      description="For particular dates only"
      footer={
        confirming ? (
          <div role="group" aria-label="Unsaved changes" className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-charcoal">You have unsaved changes.</span>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirming(false)}>
                Keep editing
              </button>
              <button type="button" className="btn-ghost min-h-[44px]" onClick={onClose}>
                Discard
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {error && (
              <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
                {error}
              </p>
            )}
            {dirty && (
              <p className="text-sm text-charcoal/70" data-to-save>
                {toSave.length === 1 ? "1 date" : `${toSave.length} dates`} to save: {toSave.length > 6 ? `${shortDay(toSave[0])} to ${shortDay(toSave[toSave.length - 1])}` : list(toSave.map(shortDay))}
              </p>
            )}
            <div className="flex gap-2 sm:justify-end">
              <button type="button" className="btn-secondary min-h-[44px] flex-1 sm:flex-none" onClick={requestClose} disabled={busy !== null}>
                Cancel
              </button>
              <button type="button" className="btn-primary min-h-[44px] flex-1 sm:flex-none" onClick={save} disabled={!dirty || busy !== null} data-save-changes>
                {busy === "save" ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4" data-change-availability={person.full_name}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <StaffAvatar fullName={person.full_name} photoUrl={person.photo_url} size="list" decorative />
            <span className="min-w-0 break-words text-base font-semibold text-charcoal">{person.full_name}</span>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Week">
            <button type="button" aria-label="Previous week" className="grid h-11 w-11 place-items-center rounded-xl border border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/5" onClick={() => goToWeek(addDays(week, -7))} disabled={busy !== null}>
              <ChevronRightIcon className="h-4 w-4 rotate-180" />
            </button>
            <span className="min-w-[8.5rem] text-center text-sm font-semibold text-charcoal" aria-live="polite" data-week={week}>
              {formatShortDate(week)} – {formatShortDate(addDays(week, 4))}
            </span>
            <button type="button" aria-label="Next week" className="grid h-11 w-11 place-items-center rounded-xl border border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/5" onClick={() => goToWeek(addDays(week, 7))} disabled={busy !== null}>
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <p className="flex items-start gap-2 rounded-xl bg-lilac-50 px-3.5 py-3 text-sm text-charcoal">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-lilac-700" />
          These changes apply to the selected dates only. Regular availability will automatically resume afterwards.
        </p>

        {loadError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-status-actionBg px-3.5 py-3 text-sm text-charcoal">
            {loadError}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setLoadError(null);
                load(week).then((r) => !r.ok && setLoadError(r.error));
              }}
            >
              Try again
            </button>
          </div>
        ) : !loaded ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading the week…</span>
            {shown.map((d) => (
              <div key={d} className="h-[4.5rem] animate-pulse rounded-xl bg-charcoal/[0.05]" />
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-charcoal/10 rounded-2xl border border-charcoal/10">
            {shown.map((d) => {
              const day = days[d];
              const draft = draftFor(d);
              const locked = protectedReason(day, first);
              const after = withDraft(day, draft);
              const isChange = draft.choice !== "regular";
              const clashes = draftProblem(day, draft) ? [] : (shifts[d] ?? []).filter((s) => checkShift(after, s.start, s.end, first).level === "conflict");
              return (
                <li key={d} className={cn("flex flex-col gap-2 px-4 py-3.5", isChange && !locked && "bg-lilac-50/70")} data-day={d} data-choice={draft.choice}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-charcoal">{longDay(d)}</p>
                      <p className="text-xs text-charcoal/60" data-usual>
                        {cap(usuallyLabel(day))}
                        {day.week ? ` (week ${day.week} of 2)` : ""}
                      </p>
                    </div>
                    {isChange && (
                      <button type="button" className="-my-1 min-h-[36px] shrink-0 rounded px-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => set(d, { choice: "regular", start: "", end: "" })} aria-label={`Reset ${longDay(d)} to regular`}>
                        Reset
                      </button>
                    )}
                  </div>
                  {locked ? (
                    <p className="rounded-lg bg-charcoal/[0.05] px-3 py-2 text-sm text-charcoal/80" data-protected>
                      {locked}
                      {isChange && " The one-off change recorded here isn't being used; Reset removes it."}
                    </p>
                  ) : (
                    <DayChoiceFields label={longDay(d)} value={draft} onChange={(x) => set(d, x)} suggested={suggested(day)} disabled={busy !== null} />
                  )}
                  {!locked && day.leave?.start && day.leave.end && (
                    <p className="text-xs text-charcoal/70">
                      Approved leave {clockTime(day.leave.start)}–{clockTime(day.leave.end)} still applies.
                    </p>
                  )}
                  {!locked && day.requested && <p className="text-xs text-status-attention">Leave has been requested for this day but isn&apos;t approved yet.</p>}
                  {!locked && clashes.length > 0 && (
                    <p className="text-xs text-status-action" data-shift-clash>
                      {first} is rostered {list(clashes.map((s) => `${clockTime(s.start)}–${clockTime(s.end)}`))}. The shift stays on the roster and is marked for you to review.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {anyOneOff && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-charcoal" data-repeat>
            <label htmlFor="repeat-weeks">Repeat this week&apos;s changes for the next</label>
            <select id="repeat-weeks" className="input min-h-[44px] w-auto" value={repeat} onChange={(e) => setRepeat(Number(e.target.value))} disabled={busy !== null}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "1 week" : `${n} weeks`}
                </option>
              ))}
            </select>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={repeatWeek} disabled={busy !== null}>
              {busy === "repeat" ? "Repeating…" : "Repeat"}
            </button>
          </div>
        )}
        {message && (
          <p role="status" className="flex items-start gap-2 rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
            <CalendarIcon className="mt-0.5 h-4 w-4 shrink-0 text-lilac-700" />
            {message}
          </p>
        )}

        {loaded && (
          <div>
            <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="availability-note">
              Private management note <span className="font-normal text-charcoal/60">(optional)</span>
            </label>
            <textarea
              id="availability-note"
              className="input min-h-[64px] text-base sm:text-sm"
              maxLength={500}
              value={noteValue}
              disabled={busy !== null}
              placeholder={savedNotes.length > 1 && note === null ? "These dates have different notes. Leave blank to keep them." : "e.g. Swapped Wednesday for Tuesday this week"}
              onChange={(e) => {
                setNote(e.target.value);
                setNoteWeek(week);
              }}
            />
            <p className="mt-1 text-xs text-charcoal/60">Managers and admins only. It&apos;s saved with the dates you change here.</p>
          </div>
        )}
      </div>
    </Drawer>
  );
}
