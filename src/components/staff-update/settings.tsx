"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "./dialog";
import { saveOccasion, saveUpdateSettings, setApprover } from "@/lib/actions/staff-update";
import { OCCASION_IDEAS, PLAN_2027 } from "@/lib/staff-update/ideas";
import { range, weekdayLong } from "@/lib/staff-update/words";
import { addDays, weekdayKeyOfDateString } from "@/lib/utils";
import type { HomeData, Occasion } from "@/lib/staff-update/types";
import { Back, Note, Pill, suCard, suField, suLabel, suLink, suPrimary, suSoft } from "./parts";
import { cn } from "@/lib/utils";

const box = "h-5 w-5 shrink-0 accent-[#4C3A91]";

export function UpdateSettings({ d, occasions }: { d: HomeData; occasions: Occasion[] | null }) {
  const router = useRouter();
  const s = d.settings;
  const [f, setF] = useState({ autoPrepare: s.autoPrepare, prepareDay: s.prepareDay, sendTime: s.sendTime, signoff: s.signoff, signoffNames: s.signoffNames, replyLead: s.replyLead ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [busy, startT] = useTransition(), [edit, setEdit] = useState<Partial<Occasion> | null>(null);
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setMsg(null); };
  const save = () => startT(async () => { const r = await saveUpdateSettings(f); setMsg(r.ok ? { ok: true, text: "Settings saved. Drafts already prepared don't change." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return (
    <div className="flex flex-col gap-6" data-su-settings>
      <Back href="/email/staff-update">Staff Update</Back>
      {d.noLogin > 0 && <Note tone="warn" data-su-nologin="">{d.noLogin === 1 ? "1 active staff member doesn't" : `${d.noLogin} active staff don't`} have a linked Earlydesk login, so they can&apos;t read or sign online. <Link href="/settings" className={suLink}>Set up logins in Settings</Link>, or plan a paper copy.</Note>}
      <section aria-labelledby="su-auto" className={cn(suCard, "flex flex-col gap-4 p-5 sm:p-7")}>
        <div><h2 id="su-auto" className="text-xl font-bold tracking-tight text-charcoal">Each month</h2><p className="text-[15px] text-charcoal/75">These are starting points. You can change any of them in a month&apos;s draft.</p></div>
        <fieldset disabled={!d.canApprove} className="flex flex-col gap-4">
          <label className="flex items-start gap-3 text-[15px] text-charcoal"><input type="checkbox" className={cn(box, "mt-0.5")} checked={f.autoPrepare} onChange={(e) => set({ autoPrepare: e.target.checked })} data-su-auto /><span><span className="font-medium">Prepare a draft automatically</span><span className="block text-charcoal/75">It gathers suggestions only. Nothing is ever sent without someone approving it.</span></span></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className={suLabel}>Prepare next month on the</span><select className={suField} value={f.prepareDay} disabled={!f.autoPrepare} onChange={(e) => set({ prepareDay: Number(e.target.value) })}>{[20, 21, 22, 23, 24, 25, 26, 27, 28].map((n) => <option key={n} value={n}>{n}{n === 21 ? "st" : n === 22 ? "nd" : n === 23 ? "rd" : "th"}</option>)}</select></label>
            <label className="block"><span className={suLabel}>Suggest sending at</span><input type="time" className={suField} value={f.sendTime} onChange={(e) => e.target.value && set({ sendTime: e.target.value })} /></label>
            <label className="block"><span className={suLabel}>Closing line</span><input className={suField} maxLength={300} value={f.signoff} onChange={(e) => set({ signoff: e.target.value })} /></label>
            <label className="block"><span className={suLabel}>From</span><input className={suField} maxLength={120} placeholder="Such as Ethan & Amy" value={f.signoffNames} onChange={(e) => set({ signoffNames: e.target.value })} data-su-s="names" /></label>
            <label className="block"><span className={suLabel}>Private replies go to</span><select className={suField} value={f.replyLead} onChange={(e) => set({ replyLead: e.target.value })}><option value="">Nobody</option>{d.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          </div>
        </fieldset>
        {msg && <Note tone={msg.ok ? "good" : "bad"}>{msg.text}</Note>}
        {d.canApprove ? <button type="button" className={cn(suPrimary, "self-start")} disabled={busy} onClick={save} data-su-settings-save>{busy ? "Saving…" : "Save settings"}</button> : <p className="text-sm text-charcoal/75">Only people who can approve updates can change these.</p>}
      </section>

      <section aria-labelledby="su-who" className={cn(suCard, "p-5 sm:p-7")}>
        <h2 id="su-who" className="text-xl font-bold tracking-tight text-charcoal">Who can approve and send</h2>
        <p className="text-[15px] text-charcoal/75">Every manager can prepare a draft. Approving one is separate from approving a policy, and doesn&apos;t let anyone read private replies.</p>
        <ul className="mt-3 divide-y divide-charcoal/10">{d.managers.map((m) => <li key={m.id} className="flex min-h-[52px] items-center justify-between gap-3 text-[15px]"><span className="text-charcoal">{m.name}<span className="text-charcoal/70"> · {m.role === "admin" ? "Admin" : "Manager"}</span></span>{m.role === "admin" ? <Pill tone="green">Can approve</Pill> : <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className={box} checked={m.canApprove} disabled={!d.isAdmin || busy} onChange={(e) => startT(async () => { const r = await setApprover(m.id, e.target.checked); if (!r.ok) setMsg({ ok: false, text: r.error }); router.refresh(); })} data-su-approver={m.name} />Can approve</label>}</li>)}</ul>
      </section>

      <section id="occasions" aria-labelledby="su-occ" className={cn(suCard, "scroll-mt-4 p-5 sm:p-7")} data-su-occasions>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-72"><h2 id="su-occ" className="text-xl font-bold tracking-tight text-charcoal">Celebrations and occasions</h2><p className="text-[15px] text-charcoal/75">You choose what matters here. Confirm each date yourself, and invite people rather than assume who celebrates.</p></div><button type="button" className={suSoft} onClick={() => setEdit({ relevant: true })} data-su-occasion-add>Add an occasion</button></div>
        {occasions === null ? <div className="mt-3"><Note tone="warn">Occasions couldn&apos;t be loaded. Refresh to try again.</Note></div> : occasions.length > 0 && <ul className="mt-3 divide-y divide-charcoal/10">{occasions.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-su-occasion={o.title}><div className="min-w-0"><p className="font-medium text-charcoal">{o.title}</p><p className="text-sm text-charcoal/75">{weekdayLong(o.startsOn)} {o.startsOn.slice(0, 4)}{o.observedOn ? ` · observed ${weekdayLong(o.observedOn)}` : ""} · {o.sourceName}{o.prepareBy ? ` · ready by ${weekdayLong(o.prepareBy)}` : ""}</p></div><span className="flex items-center gap-3">{!o.relevant ? <Pill tone="grey">Not this year</Pill> : o.confirmed ? <Pill tone="green">Date confirmed</Pill> : <Pill tone="amber">Confirm the date</Pill>}<button type="button" className={cn(suLink, "min-h-[44px] text-sm")} onClick={() => setEdit(o)}>Edit</button></span></li>)}</ul>}
        <p className={cn(suLabel, "mt-5")}>Ideas to start from</p>
        <div className="flex flex-wrap gap-2">{OCCASION_IDEAS.filter((i) => !(occasions ?? []).some((o) => o.title.toLowerCase() === i.title.toLowerCase())).map((i) => { const y = Object.entries(i.dates ?? {}).find(([, v]) => v >= d.today)?.[1]; return <button key={i.title} type="button" className="inline-flex min-h-[44px] items-center rounded-full border border-charcoal/15 bg-white px-3.5 text-sm font-medium text-charcoal hover:border-lilac-400 sm:min-h-[36px]" onClick={() => setEdit({ title: i.title, startsOn: y, sourceName: i.where, sourceUrl: i.url ?? null, invitation: i.invitation, relevant: true, prepareBy: y ? back(addDays(y, -14)) : null })} data-su-occasion-idea={i.title}>{i.title}</button>; })}</div>
      </section>

      <section aria-labelledby="su-plan27" className={cn(suCard, "overflow-hidden")} data-su-plan>
        <div className="p-5 sm:p-7"><h2 id="su-plan27" className="text-xl font-bold tracking-tight text-charcoal">One good question each month</h2><p className="text-[15px] text-charcoal/75">A proposed plan for 2027. Nothing here is booked. The dates and question are offered when you add a review that month. December is kept for follow-up.</p></div>
        <ul className="border-t border-charcoal/10">{PLAN_2027.map((p, i) => <li key={p.month} className={cn("grid gap-x-5 gap-y-1 px-5 py-3.5 sm:grid-cols-[120px_200px_minmax(0,1fr)] sm:px-7", p.month.slice(0, 7) === d.today.slice(0, 7) ? "bg-lilac-100" : i % 2 ? "bg-charcoal/[0.03]" : "")}><span className="text-[15px] font-semibold text-lilac-700">{range(p.opens, p.due, true)}</span><span className="text-[15px] font-semibold text-charcoal">{p.focus}</span><span className="text-[15px] text-charcoal/85">{p.ask}</span></li>)}</ul>
      </section>
      {edit && <OccasionForm o={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); router.refresh(); }} />}
    </div>
  );
}

/** Never a weekend. */
const back = (d: string) => { let x = d; while (!weekdayKeyOfDateString(x)) x = addDays(x, -1); return x; };

function OccasionForm({ o, onClose, onSaved }: { o: Partial<Occasion>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: o.title ?? "", startsOn: o.startsOn ?? "", endsOn: o.endsOn ?? "", observedOn: o.observedOn ?? "", sourceName: o.sourceName ?? "", sourceUrl: o.sourceUrl ?? "", confirmed: o.confirmed ?? false, whyHere: o.whyHere ?? "", guidance: o.guidance ?? "", resourceUrl: o.resourceUrl ?? "", invitation: o.invitation ?? "", roomLead: o.roomLead ?? "", prepareBy: o.prepareBy ?? "", relevant: o.relevant ?? true });
  const [error, setError] = useState<string | null>(null), [busy, startT] = useTransition();
  const t = (k: keyof typeof f, l: string, max: number, h?: string, rows = 1, type = "text") => <label className="block"><span className={suLabel}>{l}</span>{rows > 1 ? <textarea className={suField} rows={rows} maxLength={max} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-su-oc={k} /> : <input type={type} className={suField} maxLength={max} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-su-oc={k} />}{h && <span className="mt-1 block text-sm text-charcoal/70">{h}</span>}</label>;
  const tick = (k: "confirmed" | "relevant", l: string) => <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="checkbox" className={box} checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} data-su-oc={k} />{l}</label>;
  return (
    <Modal open onClose={onClose} title={o.id ? "Edit occasion" : "Add an occasion"} size="lg"><div className="flex flex-col gap-4">
      {t("title", "Occasion", 120)}
      <div className="grid gap-4 sm:grid-cols-3">{t("startsOn", "Date", 10, undefined, 1, "date")}{t("endsOn", "Until (optional)", 10, undefined, 1, "date")}{t("observedOn", "Observed on (if different)", 10, undefined, 1, "date")}</div>
      <div className="grid gap-4 sm:grid-cols-2">{t("sourceName", "Where you checked the date", 200)}{t("sourceUrl", "Link (optional)", 400, undefined, 1, "url")}</div>
      {tick("confirmed", "I've checked the date for this year")}
      {t("whyHere", "Why it matters here", 600, "In your own words. Don't name families.", 2)}
      {t("invitation", "An invitation to whānau", 400, "Shown to staff as the note beside the date.", 2)}
      <div className="grid gap-4 sm:grid-cols-2">{t("roomLead", "Who's leading it", 120)}{t("prepareBy", "Ready by", 10, undefined, 1, "date")}{t("guidance", "Local guidance (optional)", 600)}{t("resourceUrl", "Resource link (optional)", 400, undefined, 1, "url")}</div>
      {tick("relevant", "Relevant to Beach Kids this year")}
      <p className="text-sm text-charcoal/75">This doesn&apos;t change the centre&apos;s hours or the calendar.</p>
      {error && <Note tone="bad">{error}</Note>}
      <div className="flex justify-end gap-2"><button type="button" className={suSoft} onClick={onClose}>Cancel</button><button type="button" className={suPrimary} disabled={busy} onClick={() => startT(async () => { const r = await saveOccasion({ ...f, id: o.id ?? null }); if (!r.ok) return setError(r.error); onSaved(); })} data-su-occasion-save>{busy ? "Saving…" : "Save"}</button></div></div></Modal>
  );
}
