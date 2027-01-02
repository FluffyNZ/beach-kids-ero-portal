"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "./dialog";
import { addOffline, endReview, followDecision, recordDecision } from "@/lib/actions/staff-update";
import { CHANNEL_LABEL, DECISION_LABEL, dayMonth, range, stampDay } from "@/lib/staff-update/words";
import { CYCLE_YEARS, addYears } from "@/lib/policies/status";
import type { PolicyChoice } from "@/lib/staff-update/data";
import type { Decision, Manager, RoundView } from "@/lib/staff-update/types";
import type { PolicyReviewCycle } from "@/lib/supabase/database.types";
import { Back, Kpi, KpiBand, Note, Pill, suCard, suField, suLabel, suLink, suPrimary, suSoft } from "./parts";
import { FeedbackList } from "./feedback";
import { ReviewForm } from "./review-form";
import { RoundPeople, type Filter } from "./round-people";
import { cn } from "@/lib/utils";

const box = "h-5 w-5 shrink-0 accent-[#4C3A91]";

/** One policy review from open to decided. Signatures, replies, offline records and the decision are kept apart. */
export function RoundPage({ v, show, choices, managers, staff, backHref }: { v: RoundView; show: Filter; choices: PolicyChoice[] | null; managers: Manager[]; staff: Array<{ id: string; name: string }>; backHref: string }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<null | "offline" | "decide" | "next" | "dates" | "end" | "whanau">(null);
  const r = v.round, c = r.counts, done = () => { setDialog(null); router.refresh(); };
  const newest = v.policy.newest, newer = newest && (newest.number > r.version || (newest.id === r.versionId && newest.status === "approved" && r.purpose === "draft_review")) && !v.replacedBy;
  const open = r.status === "open" && !r.stale;
  const state = r.stale ? "Replaced by a newer version" : r.status === "planned" ? "Not shared yet" : r.status === "open" ? (v.today < r.opensOn ? `Opens ${dayMonth(r.opensOn)}` : v.today > r.dueOn ? "Past its date" : "Open") : r.status === "decided" ? "Decision recorded" : r.status === "replaced" ? "Replaced" : r.status === "withdrawn" ? "Withdrawn" : "Closed";
  return (
    <div className="flex flex-col gap-5" data-su-round-page={r.status}>
      <Back href={backHref}>Responses</Back>
      <section aria-labelledby="su-rt" className={cn(suCard, "p-5 sm:p-7")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-sm font-semibold text-lilac-700">{r.purpose === "draft_review" ? "Draft" : "Approved policy"} · Version {r.version}</p><h2 id="su-rt" className="mt-1 break-words text-2xl font-bold tracking-tight text-charcoal">{r.policyTitle}</h2><p className="mt-1 text-[15px] text-charcoal/75">{range(r.opensOn, r.dueOn)} · Feedback until {dayMonth(r.feedbackUntil)}{r.decisionOn ? ` · Decide by ${dayMonth(r.decisionOn)}` : ""}{r.practiceCheckOn ? ` · Check ${dayMonth(r.practiceCheckOn)}` : ""}</p><p className="text-[15px] text-charcoal/75">Led by {r.leads.map((l) => l.name).join(" and ") || "nobody at the moment"}</p></div>
          <Pill tone={open ? "lilac" : "grey"} data-su-round-state="">{state}</Pill>
        </div>
        {(r.stale || r.statusNote) && <div className="mt-4"><Note tone={r.stale && !v.replacedBy ? "warn" : "info"} data-su-stale="">{r.statusNote ?? r.stale}{v.replacedBy && <> <Link href={`/email/staff-update/reviews/${v.replacedBy}`} className={suLink}>Open the newer review</Link></>}</Note></div>}
        {newer && v.canApprove && <div className="mt-4"><Note tone="warn" data-su-newer=""><p>{newest!.status === "approved" ? `Version ${newest!.number} is now the approved copy.` : `Draft version ${newest!.number} has been uploaded.`} Signatures given for version {r.version} don&apos;t count for it.</p><button type="button" className={cn(suSoft, "mt-2")} onClick={() => setDialog("next")} data-su-next>Ask people to read version {newest!.number}</button></Note></div>}
        <div className="mt-5"><KpiBand><Kpi n={c.signed} of={c.assigned} label="Signed" hint="Exact version" /><Kpi n={c.due + c.upcoming} label={c.upcoming ? "Not signed yet" : "Still due"} hint={c.overdue ? `${c.overdue} overdue` : c.upcoming ? "Opens later" : "Remind privately"} /><Kpi n={c.away} label="Away" hint="Revisit on return" /><Kpi n={c.questions} label="Questions" hint="Need a reply" /></KpiBand></div>
        <div className="mt-5 flex flex-wrap gap-2 border-t border-charcoal/10 pt-4">
          {v.isAdmin && <button type="button" className={suPrimary} disabled={r.status === "planned"} onClick={() => setDialog("decide")} data-su-decide>Record the decision</button>}
          <button type="button" className={suSoft} onClick={() => setDialog("offline")} data-su-offline>Record a conversation or paper copy</button>
          <button type="button" className={suSoft} onClick={() => setDialog("whanau")} data-su-whanau>Ask whānau</button>
          <Link href={`/email/staff-update/reviews/${r.id}?print=1`} className={suSoft} data-su-print>Print a summary</Link>
          {r.status !== "planned" && <Link href={`/email/staff-update/reviews/${r.id}?print=signatures`} className={suSoft} data-su-signoff>Policy and sign-off sheet</Link>}
          {open && <button type="button" className={suSoft} onClick={() => setDialog("dates")}>Change dates or leads</button>}
          {v.canApprove && (open || r.status === "closed") && <button type="button" className={suSoft} onClick={() => setDialog("end")} data-su-end>{r.status === "closed" ? "Reopen" : "Close or withdraw"}</button>}
        </div>
        {!v.isAdmin && <p className="mt-2 text-sm text-charcoal/75">Recording a decision needs an admin login, like every other change to a policy.</p>}
      </section>

      {v.decisions.map((d) => <DecisionCard key={d.id} d={d} today={v.today} onDone={() => router.refresh()} />)}
      {r.status !== "planned" && <RoundPeople key={show} v={v} start={show} onChanged={() => router.refresh()} />}
      <FeedbackList items={v.feedback} hidden={v.hidden} managers={managers} me={v.me} today={v.today} onChanged={() => router.refresh()} />

      <section aria-labelledby="su-off" className={suCard} data-su-offline-list>
        <div className="p-5 pb-3"><h3 id="su-off" className="text-lg font-semibold text-charcoal">In person and on paper</h3><p className="text-sm text-charcoal/75">What a manager recorded. These are never counted as someone&apos;s own signature.</p></div>
        {v.offline.length === 0 ? <p className="border-t border-charcoal/10 p-5 text-[15px] text-charcoal/75">Nothing recorded yet.</p> : <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{v.offline.map((o) => <li key={o.id} className="px-5 py-3 text-[15px]"><p className="text-charcoal"><span className="font-semibold">{o.who === "whanau" ? "Whānau" : o.name}</span> · {o.what === "invited" ? "invited to contribute" : o.what === "read" ? "read it" : "contributed"} · {CHANNEL_LABEL[o.channel]} · {dayMonth(o.on)}</p><p className="whitespace-pre-line text-charcoal/80">{o.summary}</p><p className="text-sm text-charcoal/70">Recorded by {o.by}</p></li>)}</ul>}
      </section>
      <p className="text-sm text-charcoal/75">This review is also kept in <Link href={`/policies/${r.policyId}?tab=review`} className={suLink}>Policies, under Review &amp; history</Link>.</p>

      {dialog === "offline" && <OfflineDialog v={v} staff={staff} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "decide" && <DecideDialog v={v} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "whanau" && <WhanauDialog v={v} onClose={() => setDialog(null)} onRecord={() => setDialog("offline")} />}
      {dialog === "end" && <EndDialog v={v} onClose={() => setDialog(null)} onDone={done} />}
      {(dialog === "next" || dialog === "dates") && choices && <ReviewForm editionId={null} month={`${v.today.slice(0, 7)}-01`} today={v.today} choices={choices} managers={managers} me={v.me} staff={staff} editing={dialog === "dates" ? r : null} after={dialog === "next" ? r : null} onClose={() => setDialog(null)} onSaved={(id) => { setDialog(null); if (dialog === "next") router.push(`/email/staff-update/reviews/${id}`); else router.refresh(); }} />}
    </div>
  );
}

function useSave(run: () => Promise<{ ok: boolean; error?: string }>, onDone: () => void) {
  const [busy, startT] = useTransition(), [error, setError] = useState<string | null>(null);
  return { busy, error, go: () => startT(async () => { const r = await run().catch(() => ({ ok: false, error: "That didn't save. Check your connection and try again." })); if (!r.ok) return setError(r.error ?? "That didn't save."); setError(null); onDone(); }) };
}
const Foot = ({ s, label, onClose, tag }: { s: { busy: boolean; error: string | null; go: () => void }; label: string; onClose: () => void; tag: string }) => (
  <>{s.error && <Note tone="bad" data-su-dialog-error="">{s.error}</Note>}<div className="flex flex-wrap justify-end gap-2"><button type="button" className={suSoft} onClick={onClose} disabled={s.busy}>Cancel</button><button type="button" className={suPrimary} onClick={s.go} disabled={s.busy} {...{ [`data-su-${tag}`]: "" }}>{s.busy ? "Saving…" : label}</button></div></>
);

function DecisionCard({ d, today, onDone }: { d: Decision; today: string; onDone: () => void }) {
  const [summary, setSummary] = useState(d.summary ?? ""), [checked, setChecked] = useState(false), [result, setResult] = useState(""), [on, setOn] = useState(today), [edit, setEdit] = useState<null | "share" | "check">(null);
  const share = useSave(() => followDecision(d.id, { summary, include: true, checked }), () => { setEdit(null); onDone(); }), stop = useSave(() => followDecision(d.id, { summary, include: false }), onDone), check = useSave(() => followDecision(d.id, { practiceResult: result, practiceCheckedOn: on }), () => { setEdit(null); onDone(); });
  const line = (t: string, v: React.ReactNode) => v && <div className="grid gap-x-4 py-2 sm:grid-cols-[150px_minmax(0,1fr)]"><dt className="text-sm font-semibold text-charcoal">{t}</dt><dd className="whitespace-pre-line break-words text-[15px] text-charcoal/85">{v}</dd></div>;
  return (
    <section aria-label="Decision" className={cn(suCard, "p-5 sm:p-6")} data-su-decision={d.decision}>
      <h3 className="text-lg font-semibold text-charcoal">Decision: {DECISION_LABEL[d.decision]}</h3><p className="text-sm text-charcoal/70">{d.by}, {stampDay(d.at)}{d.reviewRecorded ? " · also recorded as a formal policy review" : ""}</p>
      <dl className="mt-2 divide-y divide-charcoal/10">{line("What we heard", d.noFeedback ? "No feedback received" : d.themes)}{line("Why", d.reason)}{line("From", d.effectiveOn && dayMonth(d.effectiveOn))}{line("Next step", d.actionText && `${d.actionText}${d.actionOwner ? ` (${d.actionOwner})` : ""}`)}{line("Practice check", d.practiceCheckedOn ? `${dayMonth(d.practiceCheckedOn)}: ${d.practiceResult}` : d.practiceCheckOn && `Planned for ${dayMonth(d.practiceCheckOn)}`)}{line("For staff", d.includeNext && d.summary)}</dl>
      <div className="mt-3 flex flex-wrap gap-2">{!d.practiceCheckedOn && d.practiceCheckOn && <button type="button" className={suSoft} onClick={() => setEdit(edit === "check" ? null : "check")} data-su-check>Record the practice check</button>}{d.includeNext ? <button type="button" className={suSoft} disabled={stop.busy} onClick={stop.go}>Stop sharing it</button> : <button type="button" className={suSoft} onClick={() => setEdit(edit === "share" ? null : "share")} data-su-outcome>Include outcome next month</button>}</div>
      {edit === "share" && <div className="mt-4 flex flex-col gap-3"><label className="block"><span className={suLabel}>You said, we did</span><textarea className={suField} rows={3} maxLength={1000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What you heard, what you decided and when you'll check it. No names." data-su-summary /></label><label className="flex items-start gap-3 text-[15px]"><input type="checkbox" className={cn(box, "mt-0.5")} checked={checked} onChange={(e) => setChecked(e.target.checked)} data-su-deid /><span>I&apos;ve read it again and nobody can be identified from it</span></label><Foot s={share} label="Suggest it for next month" onClose={() => setEdit(null)} tag="outcome-save" /></div>}
      {edit === "check" && <div className="mt-4 flex flex-col gap-3"><label className="block"><span className={suLabel}>Checked on</span><input type="date" className={suField} max={today} value={on} onChange={(e) => setOn(e.target.value)} /></label><label className="block"><span className={suLabel}>What you found</span><textarea className={suField} rows={3} maxLength={1500} value={result} onChange={(e) => setResult(e.target.value)} data-su-result /></label><Foot s={check} label="Save" onClose={() => setEdit(null)} tag="check-save" /></div>}
    </section>
  );
}

function OfflineDialog({ v, staff, onClose, onDone }: { v: RoundView; staff: Array<{ id: string; name: string }>; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ who: "staff", staffId: "", what: "read", channel: "paper", on: v.today, summary: "" });
  const s = useSave(() => addOffline({ ...f, roundId: v.round.id }), onDone);
  const sel = (k: "who" | "staffId" | "what" | "channel", label: string, opts: Array<[string, string]>) => <label className="block"><span className={suLabel}>{label}</span><select className={suField} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value, ...(k === "who" ? { staffId: "", what: e.target.value === "whanau" ? "invited" : "read" } : {}) })} data-su-o={k}>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>;
  return (
    <Modal open onClose={onClose} title="Record a conversation or paper copy"><div className="flex flex-col gap-4">
      <p className="text-[15px] text-charcoal/80">Write down what happened and who was there. This is your record, not their signature.</p>
      <div className="grid gap-4 sm:grid-cols-2">{sel("who", "Who", [["staff", "A staff member"], ["whanau", "Whānau"]])}{f.who === "staff" && sel("staffId", "Name", [["", "Choose"], ...staff.map((x) => [x.id, x.name] as [string, string])])}{sel("what", "What happened", f.who === "staff" ? [["read", "They read it"], ["contributed", "They gave feedback"], ["invited", "They were invited to"]] : [["invited", "Invited to contribute"], ["contributed", "They contributed"]])}{sel("channel", "How", Object.entries(CHANNEL_LABEL))}<label className="block"><span className={suLabel}>When</span><input type="date" className={suField} max={v.today} value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} data-su-o="on" /></label></div>
      <label className="block"><span className={suLabel}>What happened</span><textarea className={suField} rows={3} maxLength={1500} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} data-su-o="summary" /><span className="mt-1 block text-sm text-charcoal/70">Every manager can read this. Keep private matters, and children&apos;s or families&apos; names, out of it.</span></label>
      <Foot s={s} label="Save record" onClose={onClose} tag="offline-save" /></div></Modal>
  );
}

function DecideDialog({ v, onClose, onDone }: { v: RoundView; onClose: () => void; onDone: () => void }) {
  const years = v.policy.reviewCycle ? CYCLE_YEARS[v.policy.reviewCycle as PolicyReviewCycle] : undefined;
  const [f, setF] = useState({ decision: "", noFeedback: false, themes: "", reason: "", effectiveOn: "", actionText: "", actionOwner: "", practiceCheckOn: v.round.practiceCheckOn && v.round.practiceCheckOn >= v.today ? v.round.practiceCheckOn : "", recordReview: false, reviewedOn: v.today, nextReviewDate: years ? addYears(v.today, years) : "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p })), none = v.feedbackCount === 0 && !v.offline.some((o) => o.what === "contributed");
  const s = useSave(() => recordDecision({ ...f, roundId: v.round.id, noFeedback: none && f.noFeedback }), onDone);
  const t = (k: "themes" | "reason" | "actionText", l: string, h: string, max: number) => <label className="block"><span className={suLabel}>{l}</span><textarea className={suField} rows={2} maxLength={max} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} data-su-d={k} /><span className="mt-1 block text-sm text-charcoal/70">{h}</span></label>;
  const d = (k: "effectiveOn" | "practiceCheckOn" | "reviewedOn" | "nextReviewDate", l: string) => <label className="block"><span className={suLabel}>{l}</span><input type="date" className={suField} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} data-su-d={k} /></label>;
  return (
    <Modal open onClose={onClose} title="Record the decision" size="lg"><div className="flex flex-col gap-4">
      <fieldset><legend className={suLabel}>What did you decide?</legend><div className="flex flex-wrap gap-x-6">{(Object.keys(DECISION_LABEL) as Array<Decision["decision"]>).map((k) => <label key={k} className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-dec" className={box} checked={f.decision === k} onChange={() => set({ decision: k })} data-su-decision-pick={k} />{DECISION_LABEL[k]}</label>)}</div></fieldset>
      {none && <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="checkbox" className={box} checked={f.noFeedback} onChange={(e) => set({ noFeedback: e.target.checked })} />No feedback received</label>}
      {!(none && f.noFeedback) && t("themes", "What you heard, in general", "Themes only. Leave names and private matters out: every manager can read this.", 2000)}
      {t("reason", "Why", "Kept with the policy.", 2000)}
      {t("actionText", "What happens next (optional)", "Such as trying it with a reliever.", 600)}
      <div className="grid gap-4 sm:grid-cols-3"><label className="block"><span className={suLabel}>Who&apos;s doing it</span><input className={suField} maxLength={120} value={f.actionOwner} onChange={(e) => set({ actionOwner: e.target.value })} data-su-d="actionOwner" /></label>{d("effectiveOn", "From")}{d("practiceCheckOn", "Check in practice")}</div>
      <div className="rounded-xl border border-charcoal/10 p-4"><label className="flex items-start gap-3 text-[15px]"><input type="checkbox" className={cn(box, "mt-0.5")} checked={f.recordReview} onChange={(e) => set({ recordReview: e.target.checked })} data-su-formal /><span>Also record this as the policy&apos;s formal review<span className="block text-sm text-charcoal/70">This updates the policy&apos;s last and next review dates. It doesn&apos;t approve a version: that&apos;s still done in Policies.</span></span></label>{f.recordReview && <div className="mt-3 grid gap-4 sm:grid-cols-2">{d("reviewedOn", "Reviewed on")}{d("nextReviewDate", "Next review")}</div>}</div>
      <Foot s={s} label="Record decision" onClose={onClose} tag="decide-save" /></div></Modal>
  );
}

/** A clean message for families: written from the policy's name alone, so nothing staff said can travel with it. */
export const whanauDraft = (policyTitle: string, until: string) => `Kia ora,

We're looking at our ${policyTitle} policy and would like to hear from you before we decide on any changes.

What works well for your whānau now? Is there anything you'd like us to do differently?

You can reply to this email, talk to us at drop-off or pick-up, or ask for a copy to read. We'd love to hear from you by ${dayMonth(until)}.

Ngā mihi,
Beach Kids Waihī`;

function WhanauDialog({ v, onClose, onRecord }: { v: RoundView; onClose: () => void; onRecord: () => void }) {
  const [body, setBody] = useState(whanauDraft(v.round.policyTitle, v.round.feedbackUntil >= v.today ? v.round.feedbackUntil : v.today)), [copied, setCopied] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Ask whānau" size="lg"><div className="flex flex-col gap-4">
      <p className="text-[15px] text-charcoal/80">This is a separate message with nothing in it from staff. Change the words, then copy it into a new email, where you choose the families and check it before it&apos;s sent.</p>
      <label className="block"><span className={suLabel}>Draft message</span><textarea className={suField} rows={12} value={body} onChange={(e) => setBody(e.target.value)} data-su-whanau-body /></label>
      {copied && <Note tone="good">{copied}</Note>}
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className={suSoft} onClick={onRecord} data-su-whanau-record>Record an invitation made in person</button><button type="button" className={suSoft} onClick={async () => { try { await navigator.clipboard.writeText(body); setCopied("Copied. Paste it into the new email."); } catch { setCopied("Select the words above and copy them."); } }} data-su-copy-draft>Copy the message</button><Link href="/email/compose" target="_blank" className={suPrimary}>Open a new email</Link></div></div></Modal>
  );
}

function EndDialog({ v, onClose, onDone }: { v: RoundView; onClose: () => void; onDone: () => void }) {
  const closed = v.round.status === "closed";
  const [to, setTo] = useState<"closed" | "withdrawn" | "open">(closed ? "open" : "closed"), [note, setNote] = useState("");
  const s = useSave(() => endReview(v.round.id, to, note), onDone);
  return (
    <Modal open onClose={onClose} title={closed ? "Reopen this review?" : "Close or withdraw"}><div className="flex flex-col gap-4">
      {closed ? <p className="text-[15px]">People can read, sign and reply again until its dates.</p> : <fieldset>{([["closed", "Close it", "Nobody else can sign or reply. Everything so far is kept."], ["withdrawn", "Withdraw it", "For something shared by mistake. The document closes too, and staff see your reason."]] as const).map(([k, l, h]) => <label key={k} className="flex items-start gap-3 py-2 text-[15px]"><input type="radio" name="su-end" className={cn(box, "mt-0.5")} checked={to === k} onChange={() => setTo(k)} data-su-end-to={k} /><span>{l}<span className="block text-sm text-charcoal/70">{h}</span></span></label>)}<label className="block pt-2"><span className={suLabel}>{to === "withdrawn" ? "Why (staff see this)" : "A note for staff (optional)"}</span><input className={suField} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} data-su-end-note /></label></fieldset>}
      <Foot s={s} label={closed ? "Reopen" : to === "closed" ? "Close review" : "Withdraw review"} onClose={onClose} tag="end-save" /></div></Modal>
  );
}
