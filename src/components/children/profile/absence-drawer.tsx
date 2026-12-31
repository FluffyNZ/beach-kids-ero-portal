"use client";

// Record, review or remove time away for one child (p213). The same drawer
// opens from the profile's day tiles, the Absences list, Attendance and fee
// reviews. It shows what will change before anything is saved, and saves
// only what was shown.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Drawer } from "@/components/ui/drawer";
import { previewChildAbsence, saveChildAbsence, bookedDatesBetween, type AbsenceChoice, type AbsencePreview } from "@/lib/actions/child-absence";
import { AWAY_REASON_LABEL, type AwayReason } from "@/lib/time-away";
import type { WeekDay } from "@/lib/children/child-week";
import { weekLabel } from "@/lib/children/week-format";
import { addDays, cn, formatCurrency } from "@/lib/utils";

const DAY = new Intl.DateTimeFormat("en-NZ", { weekday: "short", timeZone: "UTC" });
const DAY_LONG = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
const DM = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", timeZone: "UTC" });
const at = (d: string) => new Date(`${d}T00:00:00Z`);
const money = (n: number | null) => (n === null ? "—" : formatCurrency(n));

type Ctx = { open: (date?: string | null) => void; canRecord: boolean };
const AbsenceContext = createContext<Ctx | null>(null);
export const useAbsence = () => useContext(AbsenceContext);

const REASONS: Array<{ key: AwayReason; label: string }> = [
  { key: "holiday", label: "Holiday" },
  { key: "family", label: "Family reasons" },
  { key: "medical", label: "Sick" },
  { key: "other", label: "Other" },
];

export function AbsenceProvider({
  childId,
  firstName,
  weekStart,
  days,
  isAdmin,
  canRecord,
  initialDate,
  children,
}: {
  childId: string;
  firstName: string;
  weekStart: string;
  days: WeekDay[];
  isAdmin: boolean;
  /** Enrolled now: time away can be recorded. */
  canRecord: boolean;
  /** Opens straight away on this day (a link from Attendance or a fee review). */
  initialDate?: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState<AwayReason>("holiday");
  const [choice, setChoice] = useState<AbsenceChoice>(isAdmin ? "waive" : "undecided");
  const [note, setNote] = useState("");
  const [longer, setLonger] = useState(false);
  const [range, setRange] = useState({ from: "", to: "" });
  const [preview, setPreview] = useState<AbsencePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [touched, setTouched] = useState(false);
  const [loading, startPreview] = useTransition();
  const [saving, startSave] = useTransition();
  const seq = useRef(0);

  const start = useCallback(
    (date?: string | null) => {
      const d = date ? days.find((x) => x.date === date) : null;
      const firstFree = days.find((x) => x.state === "booked") ?? days.find((x) => x.state === "away");
      const target = d && (d.state === "booked" || d.state === "away") ? d : date ? null : firstFree ?? null;
      setPicked(target ? [target.date] : []);
      const existing = target?.away ?? null;
      setReason((existing?.reason as AwayReason) ?? "holiday");
      setChoice(existing ? existing.charge ?? "undecided" : isAdmin ? "waive" : "undecided");
      setNote("");
      setLonger(false);
      setRange({ from: "", to: "" });
      setPreview(null);
      setError(null);
      setDone(null);
      setConfirmClose(false);
      setTouched(false);
      setOpen(true);
    },
    [days, isAdmin]
  );

  useEffect(() => {
    if (initialDate !== undefined && initialDate !== null) start(initialDate || null);
    // Only when the page first arrives with ?edit=absence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Work out the effect whenever the choice changes. Nothing is saved by this.
  useEffect(() => {
    if (!open || !picked.length) {
      setPreview(null);
      return;
    }
    const mine = ++seq.current;
    startPreview(async () => {
      const r = await previewChildAbsence({ childId, days: picked.map((date) => ({ date, choice })), reason, note }).catch(() => ({ ok: false as const, error: "The effect couldn't be worked out just now. Check your connection and try again." }));
      if (mine === seq.current) setPreview(r);
    });
  }, [open, picked, choice, reason, note, childId]);

  const anyExisting = days.some((d) => picked.includes(d.date) && d.away);
  const close = () => {
    if (touched && !done && !confirmClose) return setConfirmClose(true);
    setOpen(false);
  };
  const toggle = (date: string) => {
    setTouched(true);
    setDone(null);
    setError(null);
    setPicked((p) => (p.includes(date) ? p.filter((x) => x !== date) : [...p, date].sort()));
  };
  const pick = <T,>(set: (v: T) => void) => (v: T) => {
    setTouched(true);
    setDone(null);
    setError(null);
    set(v);
  };
  const chooseReason = (r: AwayReason) => {
    pick(setReason)(r);
    // The usual treatment for the reason; an admin can still choose the other.
    if (isAdmin && choice !== "remove") setChoice(r === "medical" ? "charge" : "waive");
  };
  const loadRange = () => {
    setError(null);
    startPreview(async () => {
      const r = await bookedDatesBetween(childId, range.from, range.to).catch(() => ({ ok: false as const, error: "Those dates couldn't be checked just now." }));
      if (!r.ok) return setError(r.error);
      if (!r.dates.length) return setError("There are no booked days between those dates.");
      setTouched(true);
      setPicked(r.dates);
    });
  };

  const pv = preview && preview.ok ? preview : null;
  const oneWeek = pv && pv.weeks.length === 1 ? pv.weeks[0] : null;
  const updatable = pv ? pv.weeks.filter((w) => w.canUpdateDraft) : [];
  const [updateDrafts, setUpdateDrafts] = useState(true);
  const willUpdate = updatable.length > 0 && updateDrafts;
  const blocked = !pv || !pv.anyChange || pv.anyLocked || loading || saving;
  const label = !picked.length
    ? "Choose a day"
    : !pv
      ? loading ? "Working it out…" : "Save"
      : pv.anyLocked
        ? "Can't save yet"
        : !pv.anyChange
          ? "Already recorded"
          : willUpdate && oneWeek && oneWeek.draftAfter !== null
            ? `Save & update draft to ${formatCurrency(oneWeek.draftAfter)}`
            : willUpdate
              ? "Save & update drafts"
              : choice === "remove"
                ? "Remove absence"
                : "Save absence";

  const save = () => {
    if (!pv) return;
    setError(null);
    startSave(async () => {
      const r = await saveChildAbsence({ childId, days: picked.map((date) => ({ date, choice })), reason, note, stamp: pv.stamp, updateDrafts: willUpdate }).catch(() => ({ ok: false as const, error: "That couldn't be saved. Check your connection, then refresh to see what was recorded." }));
      if (!r.ok) {
        setError(r.error);
        // Show the figures as they are now, so the next save is based on them.
        const again = await previewChildAbsence({ childId, days: picked.map((date) => ({ date, choice })), reason, note }).catch(() => null);
        if (again) setPreview(again);
        router.refresh();
        return;
      }
      setDone(r.message);
      setTouched(false);
      router.refresh();
    });
  };

  const value = useMemo(() => ({ open: start, canRecord }), [start, canRecord]);
  const inWeek = (d: string) => d >= weekStart && d <= addDays(weekStart, 4);
  const others = picked.filter((d) => !inWeek(d));

  return (
    <AbsenceContext.Provider value={value}>
      {children}
      <Drawer
        open={open}
        onRequestClose={close}
        title={anyExisting ? "Review absence" : "Record absence"}
        description={`${firstName} · ${weekLabel(weekStart)}`}
        footer={
          done ? (
            <div className="flex justify-end">
              <button type="button" className="btn-primary min-h-[44px]" onClick={() => setOpen(false)} data-absence-done>Done</button>
            </div>
          ) : confirmClose ? (
            <div className="flex flex-wrap items-center justify-between gap-3" role="alert">
              <p className="text-sm text-charcoal">Close without saving?</p>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirmClose(false)}>Keep editing</button>
                <button type="button" className="btn-primary min-h-[44px]" onClick={() => setOpen(false)} data-absence-discard>Close</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={close}>Cancel</button>
              <button type="button" className="btn-primary min-h-[44px]" disabled={blocked} onClick={save} data-absence-save>{saving ? "Saving…" : label}</button>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-5" data-absence-drawer>
          {done && (
            <p role="status" className="rounded-xl bg-status-readyBg px-3.5 py-3 text-sm font-medium text-charcoal" data-absence-saved>{done}</p>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">Which days?</legend>
            <div className="grid grid-cols-5 gap-1.5">
              {days.map((d) => {
                const on = picked.includes(d.date);
                const off = !(d.state === "booked" || d.state === "away");
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={off || Boolean(done)}
                    aria-pressed={on}
                    onClick={() => toggle(d.date)}
                    data-absence-day={d.date}
                    className={cn(
                      "flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal disabled:opacity-40",
                      on ? "border-lilac-600 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
                    )}
                  >
                    <span>{DAY.format(at(d.date))}</span>
                    <span className="tabular-nums">{at(d.date).getUTCDate()}</span>
                    <span className="sr-only">{off ? ", not a booked day" : d.away ? ", away" : ""}</span>
                  </button>
                );
              })}
            </div>
            {others.length > 0 && <p className="text-sm text-charcoal" data-absence-others>Plus {others.length} booked {others.length === 1 ? "day" : "days"} in other weeks, to {DAY_LONG.format(at(others[others.length - 1])).replace(/,/g, "")}.</p>}
            {!done && (
              longer ? (
                <div className="flex flex-wrap items-end gap-2 rounded-xl bg-sand-50 px-3 py-3">
                  <label className="flex flex-col gap-1 text-sm text-charcoal">First day<input type="date" className="input h-11" value={range.from} min={weekStart} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} data-absence-from /></label>
                  <label className="flex flex-col gap-1 text-sm text-charcoal">Last day<input type="date" className="input h-11" value={range.to} min={range.from || weekStart} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} data-absence-to /></label>
                  <button type="button" className="btn-secondary min-h-[44px]" disabled={!range.from || !range.to || loading} onClick={loadRange} data-absence-range-go>Use these dates</button>
                </div>
              ) : (
                <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setLonger(true)} data-absence-longer>Away for longer than this week</button>
              )
            )}
          </fieldset>

          <fieldset className="flex flex-col gap-2" disabled={Boolean(done)}>
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">Reason</legend>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button key={r.key} type="button" aria-pressed={reason === r.key} onClick={() => chooseReason(r.key)} data-absence-reason={r.key} className={cn("min-h-[40px] rounded-full border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal", reason === r.key ? "border-lilac-600 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50")}>
                  {r.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2" disabled={Boolean(done)}>
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">Fee for {picked.length === 1 ? "this day" : "these days"}</legend>
            {isAdmin ? (
              <div className="flex flex-col gap-2">
                <Choice name="absence-choice" value="waive" current={choice} onChange={pick(setChoice)} title="No charge" text="Planned time away. The day comes off the fee." />
                <Choice name="absence-choice" value="charge" current={choice} onChange={pick(setChoice)} title="Charge as booked" text="Sickness and short-notice absences. The fee stays the same." />
                {anyExisting && <Choice name="absence-choice" value="remove" current={choice} onChange={pick(setChoice)} title="Remove absence" text="Back on the expected roll, charged as booked." />}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Choice name="absence-choice" value="undecided" current={choice} onChange={pick(setChoice)} title="Record time away" text="An admin decides whether the day is charged. Until then it's charged as booked." />
                {anyExisting && <Choice name="absence-choice" value="remove" current={choice} onChange={pick(setChoice)} title="Remove absence" text="Back on the expected roll." />}
              </div>
            )}
          </fieldset>

          <label className="flex flex-col gap-1 text-sm font-semibold text-charcoal">
            Note for staff <span className="font-normal text-charcoal/70">Optional. Whānau don&apos;t see this.</span>
            <input type="text" className="input h-11 font-normal" maxLength={220} value={note} disabled={Boolean(done)} onChange={(e) => pick(setNote)(e.target.value)} data-absence-note />
          </label>

          <section aria-live="polite" className="flex flex-col gap-4" data-absence-preview>
            {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-3 text-sm text-charcoal" data-absence-error>{error}</p>}
            {preview && !preview.ok && <p role="alert" className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-absence-unavailable>{preview.error}</p>}
            {!preview && picked.length > 0 && <p className="text-sm text-charcoal/70">Working out what changes…</p>}
            {pv?.weeks.map((w) => {
              const draft = w.invoice && w.invoice.unissued;
              const beforeLabel = draft ? "Saved family draft" : w.invoice ? `Invoice ${w.invoice.number}` : "Family fee now";
              const beforeAmount = w.invoice ? w.invoice.total : w.familyBefore;
              const afterLabel = draft && w.canUpdateDraft && willUpdate ? "Revised draft" : "Family fee with this change";
              return (
                <div key={w.weekStart} className="flex flex-col gap-3" data-absence-week={w.weekStart}>
                  {pv.weeks.length > 1 && <h3 className="text-sm font-semibold text-charcoal">Week of {weekLabel(w.weekStart)}</h3>}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-sand-50 px-3.5 py-3">
                      <p className="text-xs font-semibold text-charcoal/70">{beforeLabel}</p>
                      <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-charcoal" data-absence-before>{money(beforeAmount)}</p>
                    </div>
                    <div className="rounded-xl bg-lilac-100 px-3.5 py-3">
                      <p className="text-xs font-semibold text-charcoal/70">{afterLabel}</p>
                      <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-charcoal" data-absence-after>{money(w.familyAfter)}</p>
                    </div>
                  </div>
                  <dl className="divide-y divide-charcoal/10 text-sm text-charcoal">
                    {w.children.map((c) => (
                      <div key={c.id} className="flex items-baseline justify-between gap-3 py-2.5" data-absence-child={c.name}>
                        <dt>{c.self ? `${c.name} after WINZ` : `${c.name} · Unchanged`}</dt>
                        <dd className="font-semibold tabular-nums">{c.self && c.before !== c.after ? `${money(c.before)} → ${money(c.after)}` : money(c.after)}</dd>
                      </div>
                    ))}
                  </dl>
                  {w.days.map((d) =>
                    d.locked ? (
                      <p key={d.date} className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-absence-locked={d.date}>
                        <span className="font-semibold">{DAY_LONG.format(at(d.date)).replace(/,/g, "")}: </span>
                        {d.locked.reason}{" "}
                        {d.locked.href && <Link href={d.locked.href} className="font-medium text-lilac-700 underline underline-offset-4">{d.locked.linkLabel}</Link>}
                      </p>
                    ) : d.same ? (
                      <p key={d.date} className="rounded-xl bg-lilac-50 px-3.5 py-3 text-sm text-charcoal" data-absence-same={d.date}>{DAY_LONG.format(at(d.date)).replace(/,/g, "")} is already recorded this way.</p>
                    ) : (
                      <p key={d.date} className="rounded-xl bg-lilac-50 px-3.5 py-3 text-sm text-charcoal" data-absence-note-for={d.date}>
                        {w.days.length > 1 && <span className="font-semibold">{DAY_LONG.format(at(d.date)).replace(/,/g, "")}: </span>}
                        {d.note}
                      </p>
                    )
                  )}
                  {w.canUpdateDraft && (
                    <label className="flex items-start gap-2.5 text-sm text-charcoal">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-700" checked={updateDrafts} onChange={(e) => setUpdateDrafts(e.target.checked)} data-absence-update-draft />
                      <span>Bring draft {w.invoice?.number} up to date, from {money(w.invoice?.total ?? null)} to {money(w.draftAfter)}.</span>
                    </label>
                  )}
                  {w.invoice?.unissued && w.invoice.edited && !w.days.every((d) => d.locked || d.same) && (
                    <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-absence-edited>A fee on draft {w.invoice.number} was changed by hand, so the draft is left as it is. Weekly fees will list it as changed, ready to review.</p>
                  )}
                  <p className="text-xs leading-relaxed text-charcoal/70" data-absence-footnote>
                    {choice !== "remove" && !w.days.every((d) => d.locked || d.same) ? `${firstName} will be off the expected roll for ${w.days.length === 1 ? "this day" : "these days"}. ` : ""}
                    {w.firstBack ? `Expected back ${DAY_LONG.format(at(w.firstBack)).replace(/,/g, "")}. ` : ""}
                    Regular bookings stay the same. {w.invoice ? (w.invoice.unissued ? "The invoice stays a draft." : "The issued invoice isn't changed.") : "No invoice is created."} No email goes out.
                  </p>
                </div>
              );
            })}
          </section>
        </div>
      </Drawer>
    </AbsenceContext.Provider>
  );
}

function Choice<T extends string>({ name, value, current, onChange, title, text }: { name: string; value: T; current: string; onChange: (v: any) => void; title: string; text: string }) {
  const on = current === value;
  return (
    <label className={cn("flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5", on ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15 bg-white")} data-absence-choice={value}>
      <input type="radio" name={name} className="h-4 w-4 shrink-0 accent-lilac-700" checked={on} onChange={() => onChange(value)} />
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-charcoal">{title}</span>
        <span className="text-sm text-charcoal/70">{text}</span>
      </span>
    </label>
  );
}

/** A button that opens the absence drawer, on a given day or with the first booked day chosen. */
export function RecordAbsenceButton({ date, className, children }: { date?: string; className?: string; children: React.ReactNode }) {
  const a = useAbsence();
  if (!a || !a.canRecord) return null;
  return (
    <button type="button" className={className} onClick={() => a.open(date)} data-record-absence={date ?? ""}>
      {children}
    </button>
  );
}
