"use client";

import { useState, useTransition } from "react";
import { Modal } from "./dialog";
import { remindPeople, setDue } from "@/lib/actions/staff-update";
import { dayMonth, dayMon, STATE_LABEL, stampDay } from "@/lib/staff-update/words";
import { addDays, weekdayKeyOfDateString } from "@/lib/utils";
import type { PersonState, RoundPerson, RoundView } from "@/lib/staff-update/types";
import { Note, Pill, suCard, suField, suLabel, suLink, suPrimary, suSoft, type Tone } from "./parts";
import { cn } from "@/lib/utils";

export type Filter = "all" | "signed" | "due" | "away" | "questions" | "ended";
const TONE: Record<PersonState, Tone> = { signed: "green", removed: "grey", withdrawn: "grey", superseded: "grey", deferred: "amber", closed: "grey", upcoming: "lilac", away: "amber", overdue: "red", awaiting: "lilac" };
const GROUP: Record<Exclude<Filter, "all" | "questions">, PersonState[]> = { signed: ["signed"], due: ["awaiting", "overdue", "upcoming"], away: ["away", "deferred"], ended: ["closed", "superseded", "withdrawn", "removed"] };
const matches = (p: RoundPerson, f: Filter) => (f === "all" ? true : f === "questions" ? p.openItems > 0 : GROUP[f].includes(p.state));

function when(p: RoundPerson): string {
  if (p.state === "signed") return `Signed ${stampDay(p.signedAt!)}, receipt ${p.receipt}`;
  if (p.state === "away") return p.awayUntil ? `On leave until ${dayMonth(p.awayUntil)}` : "On leave";
  if (p.state === "deferred") return p.note ?? "Set aside for now";
  if (["awaiting", "overdue", "upcoming"].includes(p.state)) return `${p.state === "overdue" ? "Was due" : "Due"} ${dayMonth(p.dueOn)}`;
  return p.note ?? "";
}

/** Who still needs time. A list to help people, never a leaderboard. */
export function RoundPeople({ v, start, onChanged }: { v: RoundView; start: Filter; onChanged: () => void }) {
  const [filter, setFilter] = useState<Filter>(start), [picked, setPicked] = useState<string[] | null>(null), [edit, setEdit] = useState<RoundPerson | null>(null), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, startT] = useTransition();
  const people = v.people.filter((p) => p.state !== "removed" || filter === "ended"), shown = people.filter((p) => matches(p, filter));
  const can = (p: RoundPerson) => ["awaiting", "overdue"].includes(p.state) && p.current && v.canApprove && v.round.status === "open";
  const remindable = people.filter(can), chosen = picked ?? remindable.map((p) => p.staffId!);
  const tabs: Array<[Filter, string]> = [["all", "Everyone"], ["due", "Still due"], ["signed", "Signed"], ["away", "Away"], ["questions", "Questions"], ["ended", "Ended"]];
  const remind = () =>
    startT(async () => {
      const r = await remindPeople(v.round.id, chosen).catch(() => ({ ok: false as const, error: "Reminders couldn't be sent. Try again." }));
      setNote(r.ok ? { ok: r.queued > 0, text: r.queued ? `${r.queued === 1 ? "1 private reminder is" : `${r.queued} private reminders are`} on the way.${r.skipped ? ` ${r.skipped} skipped: reminded in the last three days, or no usable email address.` : ""}` : "Nobody was reminded: each person was reminded in the last three days or has no usable email address." } : { ok: false, text: r.error });
      onChanged();
    });
  return (
    <section aria-labelledby="su-people-title" className={suCard} data-su-round-people>
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3"><h3 id="su-people-title" className="text-lg font-semibold text-charcoal">People</h3>
        {remindable.length > 0 && <button type="button" className={suSoft} disabled={busy || !chosen.length} onClick={remind} data-su-remind>{busy ? "Sending…" : `Remind privately (${chosen.length})`}</button>}</div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2 px-5 pb-3">
        {tabs.map(([k, l]) => { const n = k === "all" ? people.length : v.people.filter((p) => matches(p, k)).length; return (n > 0 || k === "all" || k === filter) && <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn("min-h-[44px] rounded-full border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 sm:min-h-[36px]", filter === k ? "border-lilac-700 bg-lilac-700 text-white" : "border-charcoal/15 bg-white text-charcoal")} data-su-filter={k}>{l} {n}</button>; })}
      </div>
      {note && <div className="px-5 pb-3"><Note tone={note.ok ? "good" : "warn"} data-su-remind-note="">{note.text}</Note></div>}
      {shown.length === 0 ? <p className="border-t border-charcoal/10 p-5 text-[15px] text-charcoal/75">Nobody here.</p> : (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {shown.map((p) => (
            <li key={p.assignmentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-su-person={p.name} data-state={p.state}>
              {can(p) && <input type="checkbox" aria-label={`Remind ${p.name}`} className="h-5 w-5 accent-[#4C3A91]" checked={chosen.includes(p.staffId!)} onChange={(e) => setPicked(e.target.checked ? [...chosen, p.staffId!] : chosen.filter((x) => x !== p.staffId))} />}
              <div className="min-w-0 flex-1 basis-44"><p className="break-words font-medium text-charcoal">{p.name}{!p.current && <span className="font-normal text-charcoal/70"> (has left)</span>}</p>
                <p className="text-sm text-charcoal/75">{[when(p), p.openItems ? `${p.openItems === 1 ? "waiting for a reply" : `waiting for ${p.openItems} replies`}` : "", p.offline ? "read on paper or in person" : "", !p.hasLogin && p.current && p.state !== "signed" ? "no Earlydesk login" : "", p.remindedAt && p.state !== "signed" ? `reminded ${stampDay(p.remindedAt)}` : ""].filter(Boolean).join(" · ")}</p></div>
              <Pill tone={TONE[p.state]}>{STATE_LABEL[p.state]}</Pill>
              {v.canApprove && v.round.status === "open" && !["signed", "superseded", "withdrawn", "closed"].includes(p.state) && p.current && <button type="button" className={cn(suLink, "min-h-[44px] text-sm")} onClick={() => setEdit(p)} data-su-due>{p.state === "away" ? "Plan their return" : p.state === "deferred" || p.state === "removed" ? "Bring back" : "Change"}</button>}
            </li>
          ))}
        </ul>
      )}
      {edit && <DueDialog p={edit} v={v} onClose={() => setEdit(null)} onDone={() => { setEdit(null); onChanged(); }} />}
    </section>
  );
}

function DueDialog({ p, v, onClose, onDone }: { p: RoundPerson; v: RoundView; onClose: () => void; onDone: () => void }) {
  // A week of working days after they're back, or from today.
  let suggest = addDays(p.awayUntil ?? v.today, 7);
  while (!weekdayKeyOfDateString(suggest)) suggest = addDays(suggest, 1);
  const [act, setAct] = useState<"due" | "defer" | "remove">("due"), [due, setDate] = useState(suggest), [reopen, setReopen] = useState(false), [note, setNote] = useState(""), [error, setError] = useState<string | null>(null), [busy, startT] = useTransition();
  const late = v.round.feedbackUntil < due;
  const save = () => startT(async () => { const r = await setDue(p.assignmentId, { do: act, dueOn: act === "due" ? due : null, reopen, note }); if (!r.ok) return setError(r.error); onDone(); });
  return (
    <Modal open onClose={onClose} title={p.name}>
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col"><legend className="sr-only">What to do</legend>{([["due", "Give them a new date"], ["defer", "Set aside for now"], ["remove", "Take them off this review"]] as const).map(([k, l]) => <label key={k} className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-due" className="h-5 w-5 accent-[#4C3A91]" checked={act === k} onChange={() => setAct(k)} data-su-act={k} />{l}</label>)}</fieldset>
        {act === "due" && <><label className="block"><span className={suLabel}>Sign by</span><input type="date" className={suField} min={v.today} value={due} onChange={(e) => setDate(e.target.value)} data-su-due-date /><span className="mt-1 block text-sm text-charcoal/70">{p.awayUntil ? `They're on leave until ${dayMonth(p.awayUntil)}. This gives them a week once they're back.` : "A week from now."}</span></label>
          {late && <label className="flex items-start gap-3 text-[15px]"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#4C3A91]" checked={reopen} onChange={(e) => setReopen(e.target.checked)} data-su-reopen /><span>Reopen feedback for them too<span className="block text-sm text-charcoal/70">Feedback {v.round.feedbackUntil < v.today ? "closed" : "closes"} on {dayMon(v.round.feedbackUntil)}. It stays that way unless you tick this.</span></span></label>}</>}
        {act !== "due" && <label className="block"><span className={suLabel}>A short reason (they can see this)</span><input className={suField} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
        {error && <Note tone="bad">{error}</Note>}
        <div className="flex justify-end gap-2"><button type="button" className={suSoft} onClick={onClose}>Cancel</button><button type="button" className={suPrimary} disabled={busy} onClick={save} data-su-due-save>{busy ? "Saving…" : "Save"}</button></div>
      </div>
    </Modal>
  );
}
