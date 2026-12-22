"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { IE_DECISIONS, IE_RESULTS, IMPACT_FIELDS, NOTE_KINDS, decisionLabel, ieDate, ieDateTime, resultLabel } from "@/lib/evaluation/constants";
import type { IeAction, IeExcerpt, IeFinding, IeImpact, IePerson, IeRoom } from "@/lib/evaluation/types";
import { ieActionNote, ieAddToTasks, ieSaveAction, ieSaveImpact } from "@/lib/actions/evaluation";
import { Messages, Sel, TA, TI, newKey, panel, useRun } from "./ui";

type Props = {
  evaluationId: string;
  isLead: boolean;
  isMgmt: boolean;
  viewerId: string;
  today: string;
  rooms: IeRoom[];
  people: IePerson[];
  actions: IeAction[];
  impacts: IeImpact[];
  findings: IeFinding[];
  excerpts: IeExcerpt[];
};

export function ActionsImpactTab(p: Props) {
  const plan = p.isLead || p.isMgmt;
  const [adding, setAdding] = React.useState(false);
  const roomNames = (ids: string[]) => (ids.length ? ids.map((id) => p.rooms.find((r) => r.id === id)?.name ?? "").filter(Boolean).join(", ") : "All rooms");
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="ie-try-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ie-try-title" className="text-lg font-semibold">Try a change</h2>
          {plan && !adding && <button type="button" className="btn-primary min-h-[44px]" onClick={() => setAdding(true)} data-ie-action-new>Agree a change</button>}
        </div>
        <p className="text-sm text-charcoal/70">A trial, or a reasoned choice to keep good practice. Finishing a task doesn&apos;t, on its own, show that learning improved — that&apos;s what Check impact is for.</p>
        {adding && <ActionForm {...p} a={null} onDone={() => setAdding(false)} />}
        {p.actions.length === 0 && !adding && <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">{plan ? "Nothing agreed yet." : "Nothing to try yet. When the team agrees a change, it'll appear here with what to do."}</p>}
        {p.actions.map((a) => (
          <ActionCard key={a.id} {...p} a={a} roomNames={roomNames} />
        ))}
      </section>

      <Impact {...p} />
    </div>
  );
}

function ActionForm(p: Props & { a: IeAction | null; onDone: () => void; parent?: IeAction | null }) {
  const a = p.a;
  const [kind, setKind] = React.useState(a?.kind ?? "trial");
  const [decision, setDecision] = React.useState(a?.decision ?? "");
  const [reason, setReason] = React.useState(a?.reason ?? "");
  const [baseline, setBaseline] = React.useState(a?.baseline ?? "");
  const [sign, setSign] = React.useState(a?.progressSign ?? "");
  const [instr, setInstr] = React.useState(a?.instructions ?? "");
  const [owner, setOwner] = React.useState(a?.ownerProfileId ?? "");
  const [rooms, setRooms] = React.useState<string[]>(a?.roomIds ?? []);
  const [from, setFrom] = React.useState(a?.trialFrom ?? "");
  const [to, setTo] = React.useState(a?.trialTo ?? "");
  const [rev, setRev] = React.useState(a?.revisitDate ?? "");
  const [finding, setFinding] = React.useState(a?.findingId ?? p.findings.find((f) => f.status === "published")?.id ?? "");
  const { busy, error, run } = useRun();
  return (
    <div className={cn(panel, "flex flex-col gap-3")} data-ie-action-form>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 text-sm font-medium">What kind of decision?</legend>
        {[["trial", "Try something new"], ["retain", "Keep what's working, and say why"]].map(([v, l]) => (
          <label key={v} className="flex min-h-[40px] items-center gap-2"><input type="radio" name="ie-kind" checked={kind === v} onChange={() => setKind(v)} /> {l}</label>
        ))}
      </fieldset>
      <TA id="a-dec" label="What we agreed" value={decision} onChange={setDecision} rows={2} maxLength={1000} />
      <TA id="a-why" label="Why" value={reason} onChange={setReason} rows={2} maxLength={2000} />
      {p.findings.length > 0 && <Sel id="a-find" label="Linked finding" value={finding} onChange={setFinding} placeholder="None" options={p.findings.map((f, i) => ({ value: f.id, label: `Finding ${i + 1}${f.status === "published" ? " (shared)" : ""}` }))} />}
      <TA id="a-base" label="Starting point (baseline)" hint="What the earlier examples showed. Use reviewed excerpts, not names." value={baseline} onChange={setBaseline} rows={2} maxLength={2000} optional />
      <TA id="a-sign" label="What we'll look for" value={sign} onChange={setSign} rows={2} maxLength={1000} optional />
      <TA id="a-ins" label="Instructions for kaiako" hint="Shown to the staff taking part, with the due date." value={instr} onChange={setInstr} rows={2} maxLength={2000} optional />
      <Sel id="a-owner" label="Responsible person" hint="Only current staff with an active login. A kaiako can be invited to lead." value={owner} onChange={setOwner} placeholder="Choose…" options={p.people.map((x) => ({ value: x.profileId, label: x.name }))} />
      <fieldset className="text-sm">
        <legend className="mb-1 font-medium">Rooms</legend>
        <div className="flex flex-wrap gap-3">
          {p.rooms.map((r) => (
            <label key={r.id} className="flex min-h-[40px] items-center gap-2">
              <input type="checkbox" checked={rooms.includes(r.id)} onChange={() => setRooms((x) => (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]))} /> {r.name}
            </label>
          ))}
        </div>
        <p className="text-xs text-charcoal/70">None ticked means all rooms.</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <TI id="a-from" label="Trial from" type="date" value={from} onChange={setFrom} />
        <TI id="a-to" label="Trial to" type="date" value={to} onChange={setTo} />
        <TI id="a-rev" label="Revisit on" type="date" value={rev} onChange={setRev} />
      </div>
      <Messages error={error} />
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!!busy}
          data-ie-action-save
          onClick={() =>
            run("a", () =>
              ieSaveAction({ evaluationId: p.evaluationId, ...(a ? { id: a.id, expectedVersion: a.version, status: a.status } : {}), kind, decision, reason, baseline, progressSign: sign, instructions: instr, ownerProfileId: owner || null, roomIds: rooms, trialFrom: from || null, trialTo: to || null, revisitDate: rev || null, findingId: finding || null })
            ).then((r) => r?.ok && p.onDone())
          }
        >
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={p.onDone}>Cancel</button>
      </div>
    </div>
  );
}

function ActionCard(p: Props & { a: IeAction; roomNames: (ids: string[]) => string }) {
  const a = p.a;
  const plan = p.isLead || p.isMgmt;
  const [edit, setEdit] = React.useState(false);
  const tasks = useRun();
  if (edit) return <ActionForm {...p} a={a} onDone={() => setEdit(false)} />;
  const notes = (a.notes ?? []).filter((n) => n.kind !== "history");
  const history = (a.notes ?? []).filter((n) => n.kind === "history");
  const parent = a.parentActionId ? p.actions.find((x) => x.id === a.parentActionId) : null;
  return (
    <article className={cn(panel, "flex flex-col gap-2")} data-ie-action={a.id} data-status={a.status}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("rounded-full px-2.5 py-0.5 font-semibold", a.status === "active" ? "bg-lilac-100 text-lilac-700" : a.status === "done" ? "bg-status-readyBg text-[#2F6B4A]" : "bg-charcoal/[0.06]")}>{a.status === "active" ? (a.kind === "retain" ? "Keeping" : "Trying now") : a.status === "done" ? "Finished" : "Stopped"}</span>
        <span className="text-charcoal/70">{p.roomNames(a.roomIds)}</span>
        {a.trialFrom && <span className="text-charcoal/70">· {ieDate(a.trialFrom, { year: false })} to {ieDate(a.trialTo)}</span>}
        {a.revisitDate && <span className="text-charcoal/70">· Revisit {ieDate(a.revisitDate)}</span>}
      </div>
      <h3 className="text-base font-semibold">{a.decision}</h3>
      {parent && <p className="text-xs text-charcoal/70">Adapted from: {parent.decision}</p>}
      {a.reason && <p className="text-sm text-charcoal/80"><span className="font-medium">Why:</span> {a.reason}</p>}
      {a.instructions && <p className="rounded-xl bg-lilac-50 p-3 text-sm"><span className="font-medium">What to do:</span> {a.instructions}{a.trialTo ? ` By ${ieDate(a.trialTo)}.` : ""}</p>}
      {a.progressSign && <p className="text-sm text-charcoal/80"><span className="font-medium">What we&apos;ll look for:</span> {a.progressSign}</p>}
      {a.baseline && <p className="text-sm text-charcoal/80"><span className="font-medium">Starting point:</span> {a.baseline}</p>}
      <p className="text-sm text-charcoal/80"><span className="font-medium">Responsible:</span> {a.ownerName ?? "Not chosen yet"}</p>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" data-ie-notes>
          {notes.map((n) => (
            <li key={n.id} className="rounded-xl bg-[#FAF8F5] px-3 py-2"><span className="text-xs text-charcoal/70">{ieDate(n.noteDate)} · {NOTE_KINDS.find((k) => k.key === n.kind)?.label} · {n.authorName}</span><br />{n.body}</li>
          ))}
        </ul>
      )}
      {history.length > 0 && (
        <details className="text-sm" data-ie-action-history>
          <summary className="cursor-pointer font-medium text-charcoal/80">Changes to this trial ({history.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {history.map((n) => <li key={n.id} className="text-charcoal/75">{ieDateTime(n.createdAt)} · {n.authorName}: {n.body}</li>)}
          </ul>
        </details>
      )}
      {(a.mine || p.isLead) && a.status === "active" && <AddNote actionId={a.id} today={p.today} />}
      <Messages error={tasks.error} done={tasks.done} />
      <div className="flex flex-wrap gap-2">
        {plan && <button type="button" className="btn-secondary" onClick={() => setEdit(true)} data-ie-action-edit>Edit</button>}
        {p.isMgmt && (
          a.taskState === "linked" ? (
            <Link className="btn-ghost" href="/tasks" data-ie-task-linked>In Tasks</Link>
          ) : (
            <button type="button" className="btn-secondary" disabled={!!tasks.busy} onClick={() => tasks.run("t", () => ieAddToTasks(p.evaluationId, a.id), "Added to Tasks.")} data-ie-add-task>
              {tasks.busy ? "Adding…" : tasks.error || a.taskState === "failed" || a.taskState === "pending" ? "Try adding to Tasks again" : "Add to Tasks"}
            </button>
          )
        )}
      </div>
    </article>
  );
}

function AddNote({ actionId, today }: { actionId: string; today: string }) {
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState("implementation");
  const [body, setBody] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [key, setKey] = React.useState(newKey);
  const { busy, error, run } = useRun();
  if (!open) return <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-ie-note-new>Add a dated note</button>;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#FAF8F5] p-3" data-ie-note-form>
      <div className="grid gap-3 sm:grid-cols-2">
        <Sel id={`n-k-${actionId}`} label="Kind" value={kind} onChange={setKind} options={NOTE_KINDS.map((k) => ({ value: k.key, label: k.label }))} />
        <TI id={`n-d-${actionId}`} label="Date" type="date" value={date} onChange={setDate} max={today} />
      </div>
      <TA id={`n-b-${actionId}`} label="Note" value={body} onChange={setBody} rows={2} maxLength={3000} />
      <Messages error={error} />
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={!!busy} data-ie-note-save onClick={() => run("n", () => ieActionNote({ actionId, kind, body, noteDate: date, clientKey: key })).then((r) => { if (r?.ok) { setOpen(false); setBody(""); setKey(newKey()); } })}>
          Save note
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

function Impact(p: Props) {
  const plan = p.isLead || p.isMgmt;
  const [adding, setAdding] = React.useState(false);
  if (!plan && !p.impacts.length) return null;
  return (
    <section aria-labelledby="ie-impact-title" className="flex flex-col gap-3" data-ie-impact>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ie-impact-title" className="text-lg font-semibold">Check impact</h2>
        {plan && !adding && <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setAdding(true)} data-ie-impact-new>Check the difference</button>}
      </div>
      {plan && <p className="text-sm text-charcoal/70">Compare the earlier examples with what you&apos;ve seen since. Two separate questions: did we try what we agreed, and what difference did it make, and for whom?</p>}
      {adding && <ImpactForm {...p} i={null} onDone={() => setAdding(false)} />}
      {p.impacts.map((i) => (
        <ImpactCard key={i.id} {...p} i={i} />
      ))}
    </section>
  );
}

function ImpactForm(p: Props & { i: IeImpact | null; onDone: () => void }) {
  const i = p.i;
  const [action, setAction] = React.useState(i?.action_id ?? p.actions.find((a) => a.status === "active")?.id ?? "");
  const [impl, setImpl] = React.useState(i?.implemented ?? "");
  const [diff, setDiff] = React.useState(i?.difference ?? "");
  const [detail, setDetail] = React.useState<Record<string, string>>(i?.detail ?? {});
  const [result, setResult] = React.useState(i?.result ?? "");
  const before = p.excerpts.filter((x) => x.phase === "before");
  const after = p.excerpts.filter((x) => x.phase === "follow_up");
  const { busy, error, run } = useRun();
  return (
    <div className={cn(panel, "flex flex-col gap-3")} data-ie-impact-form>
      <div className="grid gap-3 md:grid-cols-2" data-ie-compare>
        <div className="rounded-xl bg-[#FAF8F5] p-3 text-sm"><p className="font-semibold">Before ({before.length})</p><ul className="mt-1 list-disc pl-5">{before.slice(0, 4).map((x) => <li key={x.id}>{x.excerpt}</li>)}</ul></div>
        <div className="rounded-xl bg-[#FAF8F5] p-3 text-sm"><p className="font-semibold">Since the change ({after.length})</p>{after.length ? <ul className="mt-1 list-disc pl-5">{after.slice(0, 4).map((x) => <li key={x.id}>{x.excerpt}</li>)}</ul> : <p className="mt-1 text-charcoal/70">No reviewed follow-ups yet. That&apos;s missing evidence, not &ldquo;no change&rdquo;.</p>}</div>
      </div>
      {p.actions.length > 0 && <Sel id="im-a" label="Which change" value={action} onChange={setAction} placeholder="None" options={p.actions.map((a) => ({ value: a.id, label: a.decision.slice(0, 80) }))} />}
      <TA id="im-impl" label="Did we try what we agreed?" value={impl} onChange={setImpl} rows={2} />
      <TA id="im-diff" label="What difference did it make, and for whom?" value={diff} onChange={setDiff} rows={3} />
      <div className="grid gap-3 md:grid-cols-2">
        {IMPACT_FIELDS.map((f) => (
          <TA key={f.key} id={`im-${f.key}`} label={f.label} value={detail[f.key] ?? ""} onChange={(v) => setDetail((x) => ({ ...x, [f.key]: v }))} rows={2} optional />
        ))}
      </div>
      <fieldset className="text-sm">
        <legend className="mb-1 font-medium">Result</legend>
        <div className="flex flex-wrap gap-3">
          {IE_RESULTS.map((r) => (
            <label key={r.key} className="flex min-h-[40px] items-center gap-2"><input type="radio" name="ie-result" checked={result === r.key} onChange={() => setResult(r.key)} data-ie-result={r.key} /> {r.label}</label>
          ))}
        </div>
        <p className="text-xs text-charcoal/70">Nothing is chosen for you.</p>
      </fieldset>
      <Messages error={error} />
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={!!busy} data-ie-impact-save onClick={() => run("i", () => ieSaveImpact({ evaluationId: p.evaluationId, ...(i ? { id: i.id, expectedVersion: i.version } : {}), actionId: action || null, implemented: impl, difference: diff, detail, result: result || null })).then((r) => r?.ok && p.onDone())}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={p.onDone}>Cancel</button>
      </div>
    </div>
  );
}

function ImpactCard(p: Props & { i: IeImpact }) {
  const i = p.i;
  const plan = p.isLead || p.isMgmt;
  const [edit, setEdit] = React.useState(false);
  const [dec, setDec] = React.useState("");
  const [why, setWhy] = React.useState("");
  const [next, setNext] = React.useState("");
  const [rev, setRev] = React.useState("");
  const [sure, setSure] = React.useState(false);
  const { busy, error, done, run } = useRun();
  if (edit) return <ImpactForm {...p} i={i} onDone={() => setEdit(false)} />;
  const confirmed = !!i.confirmed_at;
  return (
    <article className={cn(panel, "flex flex-col gap-2")} data-ie-impact-card={i.id} data-status={confirmed ? "confirmed" : "draft"}>
      <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">{confirmed ? `Decided ${ieDateTime(i.confirmed_at)}` : "Impact check, not decided yet"}</p>
      <p className="text-base font-semibold">{resultLabel(i.result)}{confirmed ? ` · ${decisionLabel(i.decision)}` : ""}</p>
      {i.implemented && <p className="text-sm"><span className="font-medium">Did we try it?</span> {i.implemented}</p>}
      {i.difference && <p className="text-sm"><span className="font-medium">What difference, for whom?</span> {i.difference}</p>}
      {plan && i.detail && IMPACT_FIELDS.filter((f) => i.detail?.[f.key]).map((f) => <p key={f.key} className="text-sm text-charcoal/80"><span className="font-medium">{f.label}:</span> {i.detail![f.key]}</p>)}
      {confirmed && i.decision_reason && <p className="text-sm"><span className="font-medium">Why:</span> {i.decision_reason}</p>}
      {confirmed && i.next_review_date && <p className="text-sm text-charcoal/80">Next review {ieDate(i.next_review_date)}</p>}
      <Messages error={error} done={done} />
      {plan && !confirmed && <button type="button" className="btn-secondary self-start" onClick={() => setEdit(true)}>Edit</button>}
      {p.isMgmt && !confirmed && (
        <div className="mt-2 flex flex-col gap-3 rounded-xl bg-[#FAF8F5] p-3" data-ie-decide>
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium">What happens next?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {IE_DECISIONS.map((d) => (
                <label key={d.key} className={cn("flex items-start gap-2 rounded-xl border p-3", dec === d.key ? "border-lilac-400 bg-lilac-100" : "border-charcoal/10 bg-white")}>
                  <input type="radio" name={`dec-${i.id}`} className="mt-1" checked={dec === d.key} onChange={() => setDec(d.key)} data-ie-decision={d.key} />
                  <span><span className="font-medium">{d.label}</span><span className="block text-xs text-charcoal/70">{d.hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <TA id={`dw-${i.id}`} label="Why" value={why} onChange={setWhy} rows={2} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Sel id={`dn-${i.id}`} label="Next owner" value={next} onChange={setNext} placeholder="Choose…" options={p.people.map((x) => ({ value: x.profileId, label: x.name }))} />
            <TI id={`dr-${i.id}`} label="Review date" type="date" value={rev} onChange={setRev} />
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} data-ie-decide-sure /> I&apos;ve read the impact check and this is management&apos;s decision.</label>
          <button
            type="button"
            className="btn-primary self-start"
            disabled={!!busy || !sure || !dec}
            data-ie-decide-go
            onClick={() => run("d", () => ieSaveImpact({ evaluationId: p.evaluationId, id: i.id, expectedVersion: i.version, step: "decide", decision: dec, decisionReason: why, nextOwnerProfileId: next || null, nextReviewDate: rev || null }), dec === "adapt" ? "Decided. A linked trial was started from the earlier one." : dec === "gather_more" ? "Decided. The evaluation is back at Notice; earlier work is kept." : "Decided.")}
          >
            Confirm decision
          </button>
        </div>
      )}
    </article>
  );
}
