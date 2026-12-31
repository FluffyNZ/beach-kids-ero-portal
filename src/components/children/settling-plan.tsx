"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSettlingPlan } from "@/lib/actions/settling";
import {
  DURATIONS, QUICK_NOTES, STATUS_LABEL, addDays, visitsFingerprint, applyTimes, byDate, copyWeek, isActive, longDay, mondayOf, planFlags, planProblems, planWeeks, reschedule, shortDate, shortDayName, toggleDay, weekday,
  type Duration, type PlanContext, type SettlingPlan, type SettlingVisit, type VisitStatus,
} from "@/lib/settling/plan";
import { cn } from "@/lib/utils";

const field = "rounded-lg border border-charcoal/15 px-2 py-1.5 text-sm";
const STATUS_CHOICES: VisitStatus[] = ["planned", "confirmed", "attended", "did_not_attend", "cancelled"];

/**
 * A child's Settling-in Plan: weeks of Monday–Friday visits, each with its
 * own times and notes, independent of the regular bookings. Used on the
 * child's Bookings tab and inside Prepare welcome email (same records).
 */
export function SettlingPlanEditor({ plan: initial, context, childName, compact = false, onSaved }: { plan: SettlingPlan; context: PlanContext; childName: string; compact?: boolean; onSaved?: () => void }) {
  const router = useRouter();
  const [plan, setPlan] = useState<SettlingPlan>(initial);
  const [extraWeeks, setExtraWeeks] = useState(0);
  const [weekTimes, setWeekTimes] = useState<Record<string, { start: string; end: string }>>({});
  const [adding, setAdding] = useState<{ date: string; start: string; end: string } | null>(null);
  const [moving, setMoving] = useState<{ visit: SettlingVisit; date: string } | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  // After a save the page reloads the plan: take the saved copy (new version, visit ids) as the starting point.
  useEffect(() => { setPlan(initial); }, [initial.version, initial.childId]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(plan) !== JSON.stringify(initial);
  const set = (patch: Partial<SettlingPlan>) => { setPlan((p) => ({ ...p, ...patch })); setMsg(null); };
  const setVisits = (fn: (v: SettlingVisit[]) => SettlingVisit[]) => set({ visits: fn(plan.visits) });
  const patchVisit = (v: SettlingVisit, patch: Partial<SettlingVisit>) => setVisits((list) => list.map((x) => (x === v ? { ...x, ...patch } : x)));

  const weeks = useMemo(() => planWeeks(plan, extraWeeks), [plan, extraWeeks]);
  const flags = useMemo(() => planFlags(plan, context), [plan, context]);
  const problems = useMemo(() => planProblems(plan.visits), [plan.visits]);
  const active = plan.visits.filter(isActive);
  const gone = plan.visits.filter((v) => !isActive(v) && v.status !== "attended" && v.status !== "did_not_attend");
  // Compared with what the family's welcome showed (the saved plan, and what's on screen now).
  const sentChanged = initial.sent ? visitsFingerprint(initial.visits, initial.free) !== initial.sent.fingerprint : false;
  const editingSent = initial.sent ? visitsFingerprint(plan.visits, plan.free) !== initial.sent.fingerprint : false;

  const save = () =>
    start(async () => {
      const res = await saveSettlingPlan({ childId: plan.childId, version: plan.version, free: plan.free, duration: plan.duration, firstVisit: plan.firstVisit, internalNote: plan.internalNote, visits: plan.visits });
      if (!res.ok) { setMsg({ text: res.error, error: true }); return; }
      setMsg({ text: "Saved. Nothing has been sent to the family.", error: false });
      setExtraWeeks(0);
      router.refresh();
      onSaved?.();
    });

  const visitOn = (date: string) => plan.visits.find((v) => v.date === date && (isActive(v) || v.status === "attended" || v.status === "did_not_attend"));

  return (
    <div className="flex flex-col gap-4" data-settling-editor={plan.childId}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-charcoal/70">Settling visits
          <select className={field} value={plan.duration} onChange={(e) => set({ duration: e.target.value as Duration })} data-settling-duration>
            {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </label>
        {plan.duration !== "none" && (
          <label className="flex flex-col gap-1 text-xs text-charcoal/70">First visit
            <input type="date" className={field} value={plan.firstVisit ?? ""} onChange={(e) => set({ firstVisit: e.target.value || null })} data-settling-first />
          </label>
        )}
        <p className="text-xs text-charcoal/70" data-settling-start>Regular start date: <span className="font-medium text-charcoal">{context.startDate ? longDay(context.startDate, true) : "not set yet"}</span>. Visits never change it.</p>
      </div>
      <label className="flex items-start gap-2 text-sm text-charcoal">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={plan.free} onChange={(e) => set({ free: e.target.checked })} data-settling-free />
        <span>Mention in the welcome email that visits are free <span className="block text-xs text-charcoal/60">This only changes the wording of the welcome email. Visits never go on an invoice or change fees, ticked or not.</span></span>
      </label>
      {initial.sent && (sentChanged || editingSent) && (
        <p className="rounded-xl bg-[#fdf0dc] px-3 py-2 text-sm text-charcoal" data-settling-sent="changed">
          {sentChanged ? "The visits have changed" : "These changes differ from what was sent"} since the family&apos;s welcome email on {shortDate(initial.sent.at.slice(0, 10))}. They may need an updated schedule. Nothing is sent automatically.
          {sentChanged && !dirty && !compact && (
            <Link href={`/children/welcome?child=${plan.childId}&update=1`} className="mt-1 block font-medium text-lilac-700 hover:underline" data-settling-prepare-update>Prepare updated visit email</Link>
          )}
        </p>
      )}
      {initial.sent && !sentChanged && !editingSent && <p className="text-xs text-charcoal/60" data-settling-sent="same">These are the visits the family was sent on {shortDate(initial.sent.at.slice(0, 10))}.</p>}

      {plan.duration === "none" && active.length === 0 && <p className="text-sm text-charcoal/70" data-settling-none>No settling visits planned for {childName}.</p>}

      {weeks.map((monday, wi) => {
        const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
        const weekend = plan.visits.filter((v) => mondayOf(v.date) === monday && weekday(v.date) > 4 && (isActive(v) || v.status === "attended" || v.status === "did_not_attend"));
        const ticked = days.filter((d) => visitOn(d) && isActive(visitOn(d)!));
        const wt = weekTimes[monday] ?? { start: "", end: "" };
        const rows = [...days.map((d) => ({ date: d, v: visitOn(d) })), ...weekend.map((v) => ({ date: v.date, v }))];
        return (
          <section key={monday} className="rounded-xl border border-charcoal/10" data-settling-week={monday}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 bg-[#f5f3ee] px-3 py-2">
              <p className="text-sm font-semibold text-charcoal">Week {wi + 1} <span className="font-normal text-charcoal/70">from {longDay(monday)}</span></p>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-charcoal/70">Same times for ticked days</span>
                <input type="time" className={cn(field, "py-1")} value={wt.start} onChange={(e) => setWeekTimes({ ...weekTimes, [monday]: { ...wt, start: e.target.value } })} aria-label="Start time for ticked days" data-settling-week-start />
                <input type="time" className={cn(field, "py-1")} value={wt.end} onChange={(e) => setWeekTimes({ ...weekTimes, [monday]: { ...wt, end: e.target.value } })} aria-label="Finish time for ticked days" data-settling-week-end />
                <button type="button" className="btn-ghost min-h-[32px] px-2" disabled={!ticked.length || (!wt.start && !wt.end)} onClick={() => setVisits((l) => applyTimes(l, ticked, wt.start || null, wt.end || null))} data-settling-apply>Apply</button>
                <button type="button" className="btn-ghost min-h-[32px] px-2" disabled={!ticked.length} onClick={() => { setVisits((l) => copyWeek(l, monday)); if (wi === weeks.length - 1) setExtraWeeks((n) => n + 1); }} data-settling-copy>Copy to next week</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead className="text-xs text-charcoal/60"><tr><th className="px-3 py-1.5">Visit</th><th className="px-2 py-1.5">Day</th><th className="px-2 py-1.5">Start</th><th className="px-2 py-1.5">Finish</th><th className="px-2 py-1.5">Note for the family</th>{!compact && <th className="px-2 py-1.5">Teacher note</th>}<th className="px-2 py-1.5">Status</th><th /></tr></thead>
                <tbody className="divide-y divide-charcoal/5">
                  {rows.map(({ date, v }) => {
                    const on = Boolean(v && isActive(v));
                    const quick = v && QUICK_NOTES.includes(v.parentNote) ? v.parentNote : v?.parentNote ? "custom" : "";
                    return (
                      <tr key={date} className={cn(!v && "text-charcoal/50")} data-settling-day={date} data-settling-on={on ? "yes" : "no"}>
                        <td className="px-3 py-1.5">
                          {v && !isActive(v) ? <span className="text-xs">{STATUS_LABEL[v.status]}</span> : (
                            <input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={on} onChange={(e) => setVisits((l) => toggleDay(l, date, e.target.checked))} aria-label={`Visit on ${longDay(date)}`} data-settling-tick={date} />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">{shortDayName(date)} {shortDate(date)}</td>
                        <td className="px-2 py-1.5">{v && <input type="time" className={field} value={v.start ?? ""} disabled={!on} onChange={(e) => patchVisit(v, { start: e.target.value || null })} aria-label={`Start on ${longDay(date)}`} data-settling-start-time={date} />}</td>
                        <td className="px-2 py-1.5">{v && <input type="time" className={field} value={v.end ?? ""} disabled={!on} onChange={(e) => patchVisit(v, { end: e.target.value || null })} aria-label={`Finish on ${longDay(date)}`} data-settling-end-time={date} />}</td>
                        <td className="px-2 py-1.5">
                          {v && (
                            <div className="flex flex-col gap-1">
                              <select className={field} value={quick} disabled={!on} onChange={(e) => patchVisit(v, { parentNote: e.target.value === "custom" ? (QUICK_NOTES.includes(v.parentNote) ? "" : v.parentNote) || " " : e.target.value })} aria-label={`Note for the family on ${longDay(date)}`} data-settling-quick={date}>
                                <option value="">No note</option>
                                {QUICK_NOTES.map((n) => <option key={n} value={n}>{n}</option>)}
                                <option value="custom">Custom note…</option>
                              </select>
                              {quick === "custom" && <input className={field} maxLength={300} value={v.parentNote.trimStart()} disabled={!on} onChange={(e) => patchVisit(v, { parentNote: e.target.value })} placeholder="Note for the family" data-settling-note={date} />}
                            </div>
                          )}
                        </td>
                        {!compact && <td className="px-2 py-1.5">{v && <input className={field} maxLength={500} value={v.teacherNote} onChange={(e) => patchVisit(v, { teacherNote: e.target.value })} placeholder="Only for teachers" data-settling-teacher={date} />}</td>}
                        <td className="px-2 py-1.5">{v && <select className={field} value={v.status} onChange={(e) => patchVisit(v, { status: e.target.value as VisitStatus })} aria-label={`Status on ${longDay(date)}`} data-settling-status={date}>{STATUS_CHOICES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>}</td>
                        <td className="px-2 py-1.5">{v && on && <button type="button" className="btn-ghost min-h-[32px] px-2 text-xs" onClick={() => setMoving({ visit: v, date: "" })} data-settling-move={date}>Reschedule</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {moving && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-[#f5f3ee] px-3 py-2 text-sm" data-settling-moving>
          <span>Move {longDay(moving.visit.date)} to</span>
          <input type="date" className={field} value={moving.date} onChange={(e) => setMoving({ ...moving, date: e.target.value })} data-settling-move-date />
          <button type="button" className="btn-secondary min-h-[36px]" disabled={!moving.date || Boolean(visitOn(moving.date))} onClick={() => { setVisits((l) => reschedule(l, moving.visit, moving.date)); setMoving(null); }} data-settling-move-go>Move visit</button>
          <button type="button" className="btn-ghost min-h-[36px]" onClick={() => setMoving(null)}>Keep it</button>
          {moving.date && visitOn(moving.date) && <span className="text-xs">There&apos;s already a visit that day.</span>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {plan.duration !== "none" && <button type="button" className="btn-ghost min-h-[36px]" disabled={!plan.firstVisit && !active.length} onClick={() => setExtraWeeks((n) => n + 1)} data-settling-add-week>Add another week</button>}
        {!adding && <button type="button" className="btn-ghost min-h-[36px]" onClick={() => setAdding({ date: "", start: "", end: "" })} data-settling-add-visit>Add individual visit</button>}
      </div>
      {adding && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-[#f5f3ee] px-3 py-2 text-sm" data-settling-adding>
          <label className="flex flex-col text-xs">Date<input type="date" className={field} value={adding.date} onChange={(e) => setAdding({ ...adding, date: e.target.value })} data-settling-add-date /></label>
          <label className="flex flex-col text-xs">Start<input type="time" className={field} value={adding.start} onChange={(e) => setAdding({ ...adding, start: e.target.value })} data-settling-add-start /></label>
          <label className="flex flex-col text-xs">Finish<input type="time" className={field} value={adding.end} onChange={(e) => setAdding({ ...adding, end: e.target.value })} data-settling-add-end /></label>
          <button type="button" className="btn-secondary min-h-[36px]" disabled={!adding.date || Boolean(visitOn(adding.date))} onClick={() => { setVisits((l) => toggleDay(l, adding.date, true, { start: adding.start || null, end: adding.end || null })); if (plan.duration === "none") set({ duration: "custom" }); setAdding(null); }} data-settling-add-go>Add visit</button>
          <button type="button" className="btn-ghost min-h-[36px]" onClick={() => setAdding(null)}>Cancel</button>
          {adding.date && visitOn(adding.date) && <span className="text-xs">There&apos;s already a visit that day.</span>}
        </div>
      )}

      {gone.length > 0 && (
        <details className="text-sm text-charcoal/80" data-settling-gone>
          <summary className="cursor-pointer">{gone.length} cancelled or moved</summary>
          <ul className="mt-1 flex flex-col gap-0.5">{[...gone].sort(byDate).map((v, i) => <li key={`${v.date}-${i}`}>{longDay(v.date)} · {STATUS_LABEL[v.status]}</li>)}</ul>
        </details>
      )}

      {!compact && (
        <label className="flex flex-col gap-1 text-xs text-charcoal/70">Internal note (not shown to the family)
          <textarea className={cn(field, "min-h-[3rem]")} maxLength={1000} value={plan.internalNote} onChange={(e) => set({ internalNote: e.target.value })} data-settling-internal />
        </label>
      )}

      {(flags.length > 0 || problems.length > 0) && (
        <ul className="flex flex-col gap-1 rounded-xl bg-[#fdf0dc] px-3 py-2 text-sm text-charcoal" data-settling-flags>
          {problems.map((p) => <li key={p} data-settling-problem>● {p}</li>)}
          {flags.map((f, i) => <li key={i} data-settling-flag={f.serious ? "serious" : "note"}>{f.serious ? "●" : "○"} {f.text}</li>)}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary min-h-[40px]" disabled={pending || !dirty || problems.length > 0} onClick={save} data-settling-save>{pending ? "Saving…" : "Save plan"}</button>
        <span className="text-xs text-charcoal/60" data-settling-count>{active.length} {active.length === 1 ? "visit" : "visits"} planned{dirty ? " · not saved yet" : ""}</span>
        {msg && <span role={msg.error ? "alert" : "status"} className="text-sm text-charcoal" data-settling-msg>{msg.text}</span>}
      </div>
    </div>
  );
}
