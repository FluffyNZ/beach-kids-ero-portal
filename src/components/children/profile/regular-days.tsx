"use client";

// Change regular days (p213): a child's booked days from a chosen Monday,
// with what it does to the fee, the signed 20 Hours ECE allocation, time away
// and invoices shown before saving. A one-off day away is an absence, and is
// recorded from the day tiles instead.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Drawer } from "@/components/ui/drawer";
import { previewRegularDays, saveRegularDays, cancelRegularDaysChange, type DayTimes, type RegularDaysPreview } from "@/lib/actions/booking-changes";
import { DAYS, DAY_LABEL, fmtHours, type Day } from "@/lib/fees/agreement";
import { childHref } from "@/lib/children/profile-links";
import { longDate, weekLabel } from "@/lib/children/week-format";
import { addDays, cn, formatCurrency, mondayOfDateString } from "@/lib/utils";

type Ctx = { open: (from?: string) => void };
const DaysContext = createContext<Ctx | null>(null);
const money = (n: number | null) => (n === null ? "—" : formatCurrency(n));
const SHORT = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", timeZone: "UTC" });
const short = (d: string) => SHORT.format(new Date(`${d}T00:00:00Z`)).replace(/,/g, "");

export function ChangeDaysProvider({
  childId,
  firstName,
  thisWeek,
  versions,
  initialFrom,
  children,
}: {
  childId: string;
  firstName: string;
  thisWeek: string;
  /** Every booking version, including changes still waiting to start. */
  versions: Array<{ id: string | null; effective_from: string | null; created_at: string; times: DayTimes }>;
  /** Opens straight away (a link such as "Add times" from Weekly fees). */
  initialFrom?: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(addDays(thisWeek, 7));
  const [times, setTimes] = useState<DayTimes>(() => blank());
  const [preview, setPreview] = useState<RegularDaysPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [loading, startPreview] = useTransition();
  const [saving, startSave] = useTransition();
  const seq = useRef(0);
  const key = useRef<string>("");

  const inEffect = useCallback(
    (week: string): DayTimes => {
      const v = versions.filter((x) => x.effective_from === null || x.effective_from <= week).sort((a, b) => (a.effective_from ?? "").localeCompare(b.effective_from ?? "") || a.created_at.localeCompare(b.created_at)).pop();
      return v ? clone(v.times) : blank();
    },
    [versions]
  );

  const start = useCallback(
    (when?: string) => {
      const f = when && /^\d{4}-\d{2}-\d{2}$/.test(when) ? mondayOfDateString(when) : addDays(thisWeek, 7);
      const week = f < thisWeek ? thisWeek : f;
      setFrom(week);
      setTimes(inEffect(week));
      setPreview(null);
      setError(null);
      setDone(null);
      setTouched(false);
      setConfirmClose(false);
      key.current = crypto.randomUUID();
      setOpen(true);
    },
    [thisWeek, inEffect]
  );

  useEffect(() => {
    if (initialFrom) start(initialFrom);
    // Only when the page first arrives with ?edit=days.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    startPreview(async () => {
      const r = await previewRegularDays({ childId, from, times }).catch(() => ({ ok: false as const, error: "The effect couldn't be worked out just now. Check your connection and try again." }));
      if (mine === seq.current) setPreview(r);
    });
  }, [open, from, times, childId]);

  const mondays = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(thisWeek, i * 7)), [thisWeek]);
  const close = () => {
    if (touched && !done && !confirmClose) return setConfirmClose(true);
    setOpen(false);
  };
  const edit = (d: Day, patch: Partial<{ start: string | null; end: string | null }>) => {
    setTouched(true);
    setDone(null);
    setError(null);
    setTimes((t) => ({ ...t, [d]: { ...t[d], ...patch } }));
  };
  const toggle = (d: Day) => {
    const on = Boolean(times[d].start || times[d].end);
    if (on) return edit(d, { start: null, end: null });
    // The same hours as another booked day, so only the day needs choosing.
    const like = DAYS.map((x) => times[x]).find((x) => x.start && x.end) ?? DAYS.map((x) => inEffect(from)[x]).find((x) => x.start && x.end) ?? { start: "08:30", end: "14:30" };
    edit(d, { start: like.start, end: like.end });
  };
  const changeFrom = (week: string) => {
    setFrom(week);
    if (!touched) setTimes(inEffect(week));
    setDone(null);
    setError(null);
  };

  const pv = preview && preview.ok ? preview : null;
  const clash = pv?.clashes[0] ?? null;
  const blocked = !pv || loading || saving || Boolean(clash) || (pv.same && !pv.pendingId) || pv.needsUpdate;
  const label = !pv ? (loading ? "Working it out…" : "Save change") : clash ? "Review time away first" : pv.needsUpdate ? "Needs a database update" : pv.same ? "Current booking" : pv.immediate ? "Save for this week" : `Save from ${short(pv.from)}`;

  const save = () => {
    if (!pv) return;
    setError(null);
    startSave(async () => {
      const r = await saveRegularDays({ childId, from, times, stamp: pv.stamp, requestKey: key.current }).catch(() => ({ ok: false as const, error: "That couldn't be saved. Check your connection, then refresh to see what was recorded." }));
      if (!r.ok) {
        setError(r.error);
        const again = await previewRegularDays({ childId, from, times }).catch(() => null);
        if (again) setPreview(again);
        return;
      }
      setDone(r.message);
      setTouched(false);
      router.refresh();
    });
  };
  const cancelPending = () => {
    if (!pv?.pendingId) return;
    setError(null);
    startSave(async () => {
      const r = await cancelRegularDaysChange({ childId, changeId: pv.pendingId as string }).catch(() => ({ ok: false as const, error: "That couldn't be cancelled. Refresh and try again." }));
      if (!r.ok) return setError(r.error);
      setDone(r.message);
      setTouched(false);
      router.refresh();
    });
  };

  const value = useMemo(() => ({ open: start }), [start]);
  const self = pv?.children.find((c) => c.self) ?? null;

  return (
    <DaysContext.Provider value={value}>
      {children}
      <Drawer
        open={open}
        onRequestClose={close}
        title="Change regular days"
        description={`${firstName} · From ${longDate(from)}`}
        footer={
          done ? (
            <div className="flex justify-end"><button type="button" className="btn-primary min-h-[44px]" onClick={() => setOpen(false)} data-days-done>Done</button></div>
          ) : confirmClose ? (
            <div className="flex flex-wrap items-center justify-between gap-3" role="alert">
              <p className="text-sm text-charcoal">Close without saving?</p>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirmClose(false)}>Keep editing</button>
                <button type="button" className="btn-primary min-h-[44px]" onClick={() => setOpen(false)}>Close</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={close}>Cancel</button>
              <button type="button" className="btn-primary min-h-[44px]" disabled={blocked} onClick={save} data-days-save>{saving ? "Saving…" : label}</button>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-5" data-days-drawer>
          {done && <p role="status" className="rounded-xl bg-status-readyBg px-3.5 py-3 text-sm font-medium text-charcoal" data-days-saved>{done}</p>}
          <p className="text-sm text-charcoal/70">For a one-off day away, record an absence instead. This changes the days {firstName} is booked every week from the Monday you choose.</p>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-charcoal">
            Starts
            <select className="input h-11 font-normal" value={from} disabled={Boolean(done)} onChange={(e) => changeFrom(e.target.value)} data-days-from>
              {mondays.map((m) => (
                <option key={m} value={m}>{m === thisWeek ? `This week (${weekLabel(m)}), straight away` : `Monday ${short(m)}`}</option>
              ))}
            </select>
          </label>
          <fieldset className="flex flex-col gap-1.5" disabled={Boolean(done)}>
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">Booked days and times</legend>
            {DAYS.map((d) => {
              const on = Boolean(times[d].start || times[d].end);
              return (
                <div key={d} className={cn("flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2", on ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15 bg-white")} data-days-row={d}>
                  <label className="flex min-h-[40px] w-32 cursor-pointer items-center gap-2.5 text-sm font-semibold text-charcoal">
                    <input type="checkbox" className="h-4 w-4 accent-lilac-700" checked={on} onChange={() => toggle(d)} data-days-on={d} />
                    {DAY_LABEL[d]}
                  </label>
                  {on ? (
                    <span className="flex items-center gap-1.5 text-sm text-charcoal">
                      <input type="time" aria-label={`${DAY_LABEL[d]} start`} className="input h-10 w-[7.25rem]" value={times[d].start ?? ""} onChange={(e) => edit(d, { start: e.target.value || null })} data-days-start={d} />
                      <span aria-hidden="true">to</span>
                      <input type="time" aria-label={`${DAY_LABEL[d]} finish`} className="input h-10 w-[7.25rem]" value={times[d].end ?? ""} onChange={(e) => edit(d, { end: e.target.value || null })} data-days-end={d} />
                    </span>
                  ) : (
                    <span className="text-sm text-charcoal/70">Not booked</span>
                  )}
                </div>
              );
            })}
          </fieldset>

          <section aria-live="polite" className="flex flex-col gap-3" data-days-preview>
            {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-3 text-sm text-charcoal" data-days-error>{error}</p>}
            {preview && !preview.ok && <p role="alert" className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-days-problem>{preview.error}</p>}
            {pv && self && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-sand-50 px-3.5 py-3">
                    <p className="text-xs font-semibold text-charcoal/70">{firstName} · {weekLabel(pv.from).replace(/ \d{4}$/, "")}</p>
                    <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-charcoal" data-days-before>{money(self.before)}</p>
                  </div>
                  <div className="rounded-xl bg-lilac-100 px-3.5 py-3">
                    <p className="text-xs font-semibold text-charcoal/70">With these days</p>
                    <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-charcoal" data-days-after>{money(self.after)}</p>
                  </div>
                </div>
                <dl className="divide-y divide-charcoal/10 text-sm text-charcoal">
                  <div className="flex items-baseline justify-between gap-3 py-2.5"><dt>Booked each week</dt><dd className="font-semibold tabular-nums" data-days-hours>{pv.hoursBefore === pv.hoursAfter ? fmtHours(pv.hoursAfter) : `${fmtHours(pv.hoursBefore)} → ${fmtHours(pv.hoursAfter)}`}</dd></div>
                  {pv.ece.status !== "none" && (
                    <div className="flex items-baseline justify-between gap-3 py-2.5" data-days-ece={pv.ece.status}>
                      <dt>Signed 20 Hours ECE allocation<span className="block text-[13px] text-charcoal/70">{pv.ece.status === "fits" ? "Still fits these days" : "Needs checking against the signed form"}</span></dt>
                      <dd className="font-semibold tabular-nums">{fmtHours(pv.ece.total)}</dd>
                    </div>
                  )}
                  {pv.children.filter((c) => !c.self).map((c) => (
                    <div key={c.id} className="flex items-baseline justify-between gap-3 py-2.5"><dt>{c.name} · Unchanged</dt><dd className="font-semibold tabular-nums">{money(c.after)}</dd></div>
                  ))}
                  <div className="flex items-baseline justify-between gap-3 py-2.5"><dt>Expected family fee<span className="block text-[13px] text-charcoal/70">Week of {short(pv.from)}</span></dt><dd className="font-semibold tabular-nums" data-days-family>{money(pv.familyAfter)}</dd></div>
                </dl>
                {pv.ece.status === "review" && (
                  <div className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-days-ece-problems>
                    <p className="font-semibold">The signed 20 Hours ECE allocation no longer fits.</p>
                    <ul className="mt-1 list-disc pl-5">{pv.ece.problems.map((p) => <li key={p}>{p}</li>)}</ul>
                    <p className="mt-1">You can still save. The fee is held for checking until the allocation is confirmed again against a signed form.</p>
                  </div>
                )}
                {pv.clashes.map((c) => (
                  <p key={c.id} className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-days-clash={c.date}>
                    Time away is already recorded for {longDate(c.date)}, a day this change removes.{" "}
                    <Link className="font-medium text-lilac-700 underline underline-offset-4" href={childHref(childId, { tab: "bookings", week: mondayOfDateString(c.date), edit: "absence", day: c.date })}>Review that day</Link> before changing the booking.
                  </p>
                ))}
                {pv.invoices.length > 0 && (
                  <div className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-days-invoices>
                    <p className="font-semibold">Invoices already exist for weeks this covers.</p>
                    <ul className="mt-1 list-disc pl-5">
                      {pv.invoices.map((i) => <li key={i.id}>Week of {short(i.weekStart)}: {i.issued ? `invoice ${i.number} is issued and keeps its amount` : `draft ${i.number} will be listed as changed in Weekly fees, ready to review`}.</li>)}
                    </ul>
                  </div>
                )}
                {pv.needsUpdate && <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-days-needs-update>Saving a change for a later week needs the 0163 database update. You can still see what it would do.</p>}
                <p className="rounded-xl bg-lilac-50 px-3.5 py-3 text-sm text-charcoal" data-days-note>
                  {pv.same ? "These are already the booked days from that week." : pv.immediate ? `This week's roll, room counts and fee change as soon as you save.` : `From ${short(pv.from)}, expected attendance, room counts and fees use the new days. Earlier weeks and their invoices stay as they are.`}
                </p>
                {pv.pendingId && !done && (
                  <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" disabled={saving} onClick={cancelPending} data-days-cancel-pending>
                    Cancel the change already scheduled for {short(pv.from)}
                  </button>
                )}
                <p className="text-xs leading-relaxed text-charcoal/70">No invoice is created and no email goes out.</p>
              </>
            )}
          </section>
        </div>
      </Drawer>
    </DaysContext.Provider>
  );
}

function blank(): DayTimes {
  return Object.fromEntries(DAYS.map((d) => [d, { start: null, end: null }])) as DayTimes;
}
function clone(t: DayTimes): DayTimes {
  return Object.fromEntries(DAYS.map((d) => [d, { start: t[d]?.start ?? null, end: t[d]?.end ?? null }])) as DayTimes;
}

export function ChangeDaysButton({ className, from, children }: { className?: string; from?: string; children: React.ReactNode }) {
  const c = useContext(DaysContext);
  if (!c) return null;
  return (
    <button type="button" className={className} onClick={() => c.open(from)} data-change-days={from ?? ""}>
      {children}
    </button>
  );
}
