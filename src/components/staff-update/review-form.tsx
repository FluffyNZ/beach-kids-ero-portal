"use client";

import { useState, useTransition } from "react";
import { Modal } from "./dialog";
import { nextReview, saveReview } from "@/lib/actions/staff-update";
import { PLAN_2027 } from "@/lib/staff-update/ideas";
import { addMonth, dayMonth } from "@/lib/staff-update/words";
import { reviewOf } from "@/lib/policies/status";
import { addDays, weekdayKeyOfDateString } from "@/lib/utils";
import type { PolicyChoice } from "@/lib/staff-update/data";
import type { Manager, RoundRow } from "@/lib/staff-update/types";
import { Note, suField, suLabel, suPrimary, suSoft } from "./parts";

const workday = (d: string) => { let x = d; while (!weekdayKeyOfDateString(x)) x = addDays(x, 1); return x; };

type Props = {
  editionId: string | null; month: string; today: string; choices: PolicyChoice[]; managers: Array<Pick<Manager, "id" | "name">>; me: string;
  staff: Array<{ id: string; name: string }>; editing: RoundRow | null;
  /** Following on from a finished review: the same people, a newer version. */
  after?: RoundRow | null;
  onClose: () => void; onSaved: (id: string) => void;
};

/** Which exact version, what to ask, who leads it and when. Never changes the policy register. */
export function ReviewForm({ editionId, month, today, choices, managers, me, staff, editing, after = null, onClose, onSaved }: Props) {
  const plan = PLAN_2027.find((p) => p.month === month);
  const order = (c: PolicyChoice) => ({ overdue: 0, due_soon: 1, scheduled: 2, none: 3 })[reviewOf(c.nextReviewDate, today).key];
  const sorted = [...choices].filter((c) => c.versions.length && (!after || c.id === after.policyId)).sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title, "en-NZ"));
  const base = editing ?? after;
  const newest = after ? sorted[0]?.versions.find((v) => v.id !== after.versionId || after.purpose === "draft_review") ?? sorted[0]?.versions[0] : null;
  const opensDefault = after ? today : plan?.opens && plan.opens >= today ? plan.opens : workday(addDays(month > today ? month : today, month > today ? 10 : 1));
  const [f, setF] = useState({
    policyId: base?.policyId ?? "", versionId: editing?.versionId ?? newest?.id ?? "", heading: editing?.heading ?? "", scenario: editing?.scenario ?? "", question: editing?.question ?? (after ? after.question : plan?.ask ?? ""), about: editing?.about ?? "",
    changeSummary: editing?.changeSummary ?? newest?.changeSummary ?? "", compare: editing ? Boolean(editing.compareVersionId) : true,
    opensOn: editing?.opensOn ?? opensDefault, dueOn: editing?.dueOn ?? (after ? workday(addDays(today, 11)) : plan?.due && plan.due > opensDefault ? plan.due : workday(addDays(opensDefault, 14))), feedbackUntil: editing?.feedbackUntil ?? "", decisionOn: editing?.decisionOn ?? (after ? "" : plan?.decision ?? ""), practiceCheckOn: editing?.practiceCheckOn ?? (after ? "" : plan?.check ?? ""),
    minutes: editing?.minutes ? String(editing.minutes) : "", leads: base?.leads.map((l) => l.id) ?? [me], everyone: editing ? editing.assignMode === "recipients" : true, assignees: editing?.assignMode === "chosen" ? editing.assignees : ([] as string[]),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const policy = choices.find((c) => c.id === f.policyId);
  const version = policy?.versions.find((v) => v.id === f.versionId) ?? null;
  const approved = policy?.versions.find((v) => v.current) ?? null;
  const open = editing?.status === "open";

  const save = () =>
    startT(async () => {
      setError(null);
      if (!f.versionId) return setError("Choose a policy and the exact version.");
      const p = {
        ...(editing ? { id: editing.id, version: editing.rev } : {}), editionId: after ? null : editionId, versionId: f.versionId, compareVersionId: f.compare && version?.status === "draft" ? approved?.id ?? null : null, heading: f.heading, scenario: f.scenario, question: f.question, about: f.about, changeSummary: f.changeSummary,
        opensOn: f.opensOn, dueOn: f.dueOn, feedbackUntil: f.feedbackUntil || f.dueOn, decisionOn: f.decisionOn || null, practiceCheckOn: f.practiceCheckOn || null, minutes: f.minutes || null, leads: f.leads, ...(after || open ? {} : { assignees: f.everyone ? null : f.assignees }),
      };
      const r = after ? await nextReview(after.id, p) : await saveReview(p);
      if (!r.ok) return setError(r.error);
      onSaved(r.id);
    });

  const text = (k: "heading" | "scenario" | "question" | "about" | "changeSummary", label: string, hint: string, rows = 1, max = 300) => (
    <label className="block">
      <span className={suLabel}>{label}</span>
      {rows > 1 ? <textarea className={suField} rows={rows} maxLength={max} value={f[k]} disabled={open} onChange={(e) => set({ [k]: e.target.value })} data-su-r={k} /> : <input className={suField} maxLength={max} value={f[k]} disabled={open} onChange={(e) => set({ [k]: e.target.value })} data-su-r={k} />}
      <span className="mt-1 block text-sm text-charcoal/70">{hint}</span>
    </label>
  );
  const date = (k: "opensOn" | "dueOn" | "feedbackUntil" | "decisionOn" | "practiceCheckOn", label: string, off = false) => (
    <label className="block">
      <span className={suLabel}>{label}</span>
      <input type="date" className={suField} value={f[k]} disabled={off} onChange={(e) => set({ [k]: e.target.value })} data-su-r={k} />
    </label>
  );

  return (
    <Modal open onClose={() => (busy ? undefined : onClose())} title={after ? "Ask people to read the newer version" : editing ? "Change this review" : "Add a policy review"} size="lg">
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }} data-su-review-form>
        {open && <Note>This review is open, so its words and version can&apos;t change. You can change the later dates and the leads.</Note>}
        {after && <Note>Everyone asked before gets a fresh review. Signatures already given stay with version {after.version}.</Note>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={suLabel}>Policy</span>
            <select className={suField} value={f.policyId} disabled={Boolean(base)} onChange={(e) => { const c = choices.find((x) => x.id === e.target.value); const v = c?.versions[0]; set({ policyId: e.target.value, versionId: v?.id ?? "", changeSummary: v?.changeSummary ?? "" }); }} data-su-r="policy">
              <option value="">Choose a policy</option>
              {sorted.map((c) => { const r = reviewOf(c.nextReviewDate, today); return <option key={c.id} value={c.id}>{c.title}{r.key === "overdue" ? " · review overdue" : r.key === "due_soon" ? " · review due soon" : ""}</option>; })}
            </select>
          </label>
          <label className="block">
            <span className={suLabel}>Exact version</span>
            <select className={suField} value={f.versionId} disabled={!policy || Boolean(editing)} onChange={(e) => set({ versionId: e.target.value, changeSummary: policy?.versions.find((v) => v.id === e.target.value)?.changeSummary ?? "" })} data-su-r="version">
              {!policy && <option value="">Choose a policy first</option>}
              {policy?.versions.map((v) => <option key={v.id} value={v.id}>Version {v.number} · {v.status === "approved" ? "approved copy" : "draft"}</option>)}
            </select>
          </label>
        </div>
        {version && <p className="-mt-2 text-sm text-charcoal/75">{version.status === "draft" ? "Staff review the draft and can suggest changes. Their signature says they've read it, not that they agree." : "Staff confirm they've read the approved policy."}</p>}
        {text("heading", "Headline", "A friendly title, such as “Who's picking up today?”", 1, 120)}
        {text("scenario", "A real moment from the day", "A few sentences staff will recognise. Shown in the email.", 3, 800)}
        {text("question", "The question to ask", "Such as “What would help on a busy day?”", 1, 300)}
        {text("about", "Why you're asking", "Shown above the document in My day.", 2, 600)}
        {text("changeSummary", "What changed", after ? "Say what's different from the version they read." : "Leave it empty if nothing has changed.", 2, 1500)}
        {version?.status === "draft" && approved && !open && (
          <label className="flex min-h-[44px] items-center gap-3 text-[15px] text-charcoal"><input type="checkbox" className="h-5 w-5 accent-[#4C3A91]" checked={f.compare} onChange={(e) => set({ compare: e.target.checked })} />Let staff compare it with approved version {approved.number}</label>
        )}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {date("opensOn", "Opens", open)}{date("dueOn", "Sign by")}
          <label className="block"><span className={suLabel}>Minutes to read</span><input type="number" min={1} max={240} className={suField} value={f.minutes} onChange={(e) => set({ minutes: e.target.value })} data-su-r="minutes" placeholder="If you know" /></label>
          {date("feedbackUntil", "Feedback until")}{date("decisionOn", "Decide by")}{date("practiceCheckOn", "Check in practice")}
        </div>
        <p className="-mt-2 text-sm text-charcoal/70">Feedback closes on the sign-by date unless you choose another.{f.decisionOn ? ` Decision planned for ${dayMonth(f.decisionOn)}.` : ""}</p>
        <fieldset>
          <legend className={suLabel}>Review leads</legend>
          <p className="mb-2 text-sm text-charcoal/70">Only these people can read replies and private kōrero requests. Staff see their names before they write.</p>
          <div className="flex flex-wrap gap-2">
            {managers.map((m) => <label key={m.id} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-charcoal/15 px-3 text-sm text-charcoal"><input type="checkbox" className="h-4 w-4 accent-[#4C3A91]" checked={f.leads.includes(m.id)} onChange={(e) => set({ leads: e.target.checked ? [...f.leads, m.id] : f.leads.filter((x) => x !== m.id) })} data-su-lead={m.name} />{m.name}</label>)}
          </div>
        </fieldset>
        {!after && !open && (
          <fieldset>
            <legend className={suLabel}>Who&apos;s asked to sign</legend>
            <div className="flex flex-col gap-1">
              <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-who" className="h-5 w-5 accent-[#4C3A91]" checked={f.everyone} onChange={() => set({ everyone: true })} />Everyone receiving this update</label>
              <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-who" className="h-5 w-5 accent-[#4C3A91]" checked={!f.everyone} onChange={() => set({ everyone: false })} data-su-chosen />Only people I choose</label>
            </div>
            {!f.everyone && <div className="mt-2 grid max-h-56 gap-x-4 overflow-auto rounded-xl border border-charcoal/10 p-3 sm:grid-cols-2">{staff.map((s) => <label key={s.id} className="flex min-h-[40px] items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#4C3A91]" checked={f.assignees.includes(s.id)} onChange={(e) => set({ assignees: e.target.checked ? [...f.assignees, s.id] : f.assignees.filter((x) => x !== s.id) })} data-su-assignee={s.name} />{s.name}</label>)}</div>}
          </fieldset>
        )}
        {error && <Note tone="bad" data-su-form-error="">{error}</Note>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className={suSoft} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className={suPrimary} disabled={busy} data-su-review-save>{busy ? "Saving…" : after ? "Share with the same people" : "Save review"}</button>
        </div>
      </form>
    </Modal>
  );
}
