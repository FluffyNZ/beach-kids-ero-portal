"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { StaffDocumentRowActions } from "@/components/staff/staff-document-row-actions";
import { amendSafetyCheck, recordSafetyCheck, setSafetyWorkerType, startSafetyCheck, type RecordInput } from "@/lib/actions/safety-checks";
import { DECISION_LABEL, KIND_LABEL, OUTCOME_LABEL, OVERSEAS_EXISTING_DEADLINE, STATUS_LABEL, reminderWords, type HistoryEntry, type SafetyCheckRow, type SafetyStatus } from "@/lib/safety-checks/status";
import type { SafetyPerson } from "@/lib/data/safety-checks";
import { cn } from "@/lib/utils";

const TONE: Record<SafetyStatus, PillTone> = { current: "ready", due_soon: "attention", overdue: "action", needs_review: "attention", missing: "action" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function longDate(d: string | null): string {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

type FormState = { mode: "record" | "amend"; kind: RecordInput["kind"]; check?: SafetyCheckRow; /** Recording an existing upload as a previous check. */ docId?: string; date?: string | null } | null;

/** Staff profile → Documents → Safety Checking (stage 1: records, history, reminders). */
export function SafetyCheckingPanel({ person, meName, isDirector, today }: { person: SafetyPerson; meName: string; isDirector: boolean; today: string }) {
  const [form, setForm] = useState<FormState>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [workerEdit, setWorkerEdit] = useState(false);
  const [starting, setStarting] = useState(false);
  const c = person.current;
  const docOf = (id: string | null) => (id ? person.documents.find((d) => d.id === id) ?? null : null);
  const currentDoc = docOf(c?.document_id ?? null);
  const unlinkedUploads = person.documents.filter((d) => !person.history.some((h) => h.document_id === d.id) && !person.overseasHistory.some((h) => h.document_id === d.id));

  return (
    <Panel id="panel-safety-checking" title="Safety Checking" description="Children's Act 2014 safety checks: recorded, dated and kept. Visible to admin logins only." bodyClassName="border-t border-charcoal/10 px-5 py-5" className="scroll-mt-6">
      <div className="flex flex-col gap-5" data-safety-panel={person.staffId}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-charcoal/70">Status</dt>
          <dd data-safety-status={person.status} className="flex flex-wrap items-center gap-2">
            <StatusPill tone={TONE[person.status]}>{STATUS_LABEL[person.status]}</StatusPill>
            {person.reminder && person.daysLeft !== null && <span className="text-charcoal/80">{reminderWords(person.reminder, person.daysLeft)}</span>}
            {person.status === "needs_review" && !person.notSuitable && <span className="text-charcoal/80">A Safety Checking document is uploaded, but no check has been recorded with its date.</span>}
            {person.notSuitable && <span className="text-charcoal/80">The latest check recorded Not suitable. Management review needed.</span>}
            {person.status === "missing" && <span className="text-charcoal/80">No safety check on file.</span>}
            {person.inProgress && <StatusPill tone="neutral">Check in progress</StatusPill>}
          </dd>
          <dt className="text-charcoal/70">Last completed</dt>
          <dd data-safety-last>{longDate(c?.completed_on ?? null)}</dd>
          <dt className="text-charcoal/70">Next check due</dt>
          <dd data-safety-next>{longDate(c?.next_due ?? null)}</dd>
          <dt className="text-charcoal/70">Completed by</dt>
          <dd>{c?.completed_by_name ?? "—"}</dd>
          <dt className="text-charcoal/70">Check type</dt>
          <dd>{c ? `${KIND_LABEL[c.kind]}${c.source === "recorded" ? " (recorded from paper)" : " (Earlydesk checklist)"}` : "—"}</dd>
          {c?.decision && (
            <>
              <dt className="text-charcoal/70">Decision</dt>
              <dd data-safety-decision={c.decision}>
                {c.decision === "not_suitable" ? <StatusPill tone="action">{DECISION_LABEL[c.decision]}</StatusPill> : DECISION_LABEL[c.decision]}
              </dd>
            </>
          )}
          <dt className="text-charcoal/70">Children&apos;s worker</dt>
          <dd data-safety-worker={person.workerType}>
            {person.workerType === "core" ? "Core" : "Non-core"}
            {person.workerReason && <span className="text-charcoal/70"> · {person.workerReason}</span>}{" "}
            <button type="button" className="ml-1 font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setWorkerEdit((v) => !v)} data-safety-worker-edit>
              Change
            </button>
          </dd>
          <dt className="text-charcoal/70">Overseas convictions</dt>
          <dd data-safety-overseas>
            {person.overseasByTeachingCouncil ? (
              "Certificated teacher: considered by the Teaching Council while the practising certificate is current."
            ) : person.workerType === "non_core" ? (
              "Not required for non-core children's workers."
            ) : person.overseas ? (
              <>
                {OUTCOME_LABEL[person.overseas.outcome!]} · considered {longDate(person.overseas.completed_on)}
                {person.overseas.outcome === "conviction_found" && (
                  <span className="mt-1 block">
                    <StatusPill tone="action">Needs management review</StatusPill>
                  </span>
                )}
              </>
            ) : (
              <span>
                Not yet considered. Required for existing core workers by {longDate(OVERSEAS_EXISTING_DEADLINE)}.{" "}
                <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setForm({ mode: "record", kind: "overseas_convictions" })} data-safety-record-overseas>
                  Record it
                </button>
              </span>
            )}
          </dd>
        </dl>

        {workerEdit && <WorkerTypeForm person={person} onDone={() => setWorkerEdit(false)} />}

        <div className="flex flex-wrap items-center gap-2">
          {person.inProgress ? (
            <Link href={`/staff/${person.staffId}/safety-check?check=${person.inProgress.id}`} className="btn-primary inline-flex min-h-[44px] items-center" data-safety-continue>
              Continue {person.inProgress.kind === "initial" ? "check" : "recheck"}
            </Link>
          ) : (
            <button type="button" className="btn-primary min-h-[44px]" onClick={() => setStarting((v) => !v)} aria-expanded={starting} data-safety-start>
              Start new check
            </button>
          )}
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setForm({ mode: "record", kind: c ? "periodic" : "initial" })} data-safety-record>
            Record an existing check
          </button>
          <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory} data-safety-history-toggle>
            {showHistory ? "Hide history" : "View history"}
          </button>
          {currentDoc && (
            <span className="inline-flex items-center gap-1 text-sm" data-safety-current-doc>
              <span className="text-charcoal/70">Document:</span>
              <StaffDocumentRowActions storagePath={currentDoc.storagePath} filename={currentDoc.filename} />
            </span>
          )}
        </div>
        {starting && !person.inProgress && <StartCheck person={person} onCancel={() => setStarting(false)} />}
        <p className="text-xs text-charcoal/70">Start new check opens the checklist; it saves to this profile with a signed PDF when it&apos;s complete. Use Record an existing check for one done on paper.</p>

        {isDirector && (
          <p className="rounded-xl border border-charcoal/10 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-safety-third-party>
            Owners and operators can&apos;t safety check themselves or a relative. Their checks must be done by an independent third party or an approved safety checking service.
          </p>
        )}
        {unlinkedUploads.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-4 py-3" data-safety-unlinked>
            <p className="text-sm text-charcoal/80">
              {unlinkedUploads.length} Safety Checking {unlinkedUploads.length === 1 ? "document isn't" : "documents aren't"} linked to a recorded check yet. Record {unlinkedUploads.length === 1 ? "it" : "each one"} as a previous check to keep it in the history with its details. An upload isn&apos;t treated as a completed check until you record it.
            </p>
            <ul className="flex flex-col divide-y divide-charcoal/10">
              {unlinkedUploads.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-safety-unlinked-row={d.id}>
                  <span className="min-w-0">
                    <span className="break-all font-medium text-charcoal">{d.filename}</span>
                    <span className="block text-xs text-charcoal/60">Uploaded {longDate(d.uploadedAt.slice(0, 10))}{d.documentDate ? ` · dated ${longDate(d.documentDate)}` : ""}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <StaffDocumentRowActions storagePath={d.storagePath} filename={d.filename} />
                    <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setForm({ mode: "record", kind: c ? "periodic" : "initial", docId: d.id, date: d.documentDate ?? null })} data-safety-record-previous={d.id}>
                      Record as previous check
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {form && <RecordForm person={person} meName={meName} today={today} form={form} onClose={() => setForm(null)} />}

        {showHistory && (
          <div className="flex flex-col gap-4" data-safety-history>
            <HistoryTable title="Safety checks" rows={person.history} person={person} onAmend={(check) => setForm({ mode: "amend", kind: check.kind, check })} />
            {person.overseasHistory.length > 0 && <HistoryTable title="Overseas convictions" rows={person.overseasHistory} person={person} onAmend={(check) => setForm({ mode: "amend", kind: check.kind, check })} />}
          </div>
        )}
      </div>
    </Panel>
  );
}

function HistoryTable({ title, rows, person, onAmend }: { title: string; rows: HistoryEntry[]; person: SafetyPerson; onAmend: (c: SafetyCheckRow) => void }) {
  const amendedBy = useMemo(() => new Map(rows.filter((r) => r.amends_id).map((r) => [r.amends_id!, r])), [rows]);
  if (rows.length === 0) return <p className="text-sm text-charcoal/70">No {title.toLowerCase()} recorded yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="pb-2 text-left font-medium text-charcoal">{title}</caption>
        <thead>
          <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
            <th className="py-2 pr-3 font-medium">Completed</th>
            <th className="py-2 pr-3 font-medium">Check type</th>
            <th className="py-2 pr-3 font-medium">Status</th>
            <th className="py-2 pr-3 font-medium">Document</th>
            <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const doc = r.document_id ? person.documents.find((d) => d.id === r.document_id) : null;
            return (
              <tr key={r.id} className="border-b border-charcoal/5 align-top last:border-0" data-safety-row={r.state}>
                <td className="py-2 pr-3">
                  {longDate(r.completed_on)}
                  <span className="block text-xs text-charcoal/60">by {r.completed_by_name}</span>
                </td>
                <td className="py-2 pr-3">
                  {KIND_LABEL[r.kind]}
                  {r.outcome && <span className="block text-xs text-charcoal/70">{OUTCOME_LABEL[r.outcome]}</span>}
                  {r.amendment_reason && <span className="block text-xs text-charcoal/70">Correction {r.version}: {r.amendment_reason}</span>}
                  {r.notes && <span className="block text-xs text-charcoal/70">{r.notes}</span>}
                </td>
                <td className="py-2 pr-3">
                  <StatusPill tone={r.state === "current" ? "ready" : "neutral"}>{r.state === "current" ? "Current" : r.state === "amended" ? `Corrected ${amendedBy.get(r.id) ? longDate(amendedBy.get(r.id)!.created_at.slice(0, 10)) : ""}` : "Previous check"}</StatusPill>
                </td>
                <td className="py-2 pr-3">{doc ? <StaffDocumentRowActions storagePath={doc.storagePath} filename={doc.filename} /> : <span className="text-charcoal/60">None linked</span>}</td>
                <td className="py-2 text-right">
                  {r.state !== "amended" && (
                    <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => onAmend(r)} data-safety-amend={r.id}>
                      Correct
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RecordForm({ person, meName, today, form, onClose }: { person: SafetyPerson; meName: string; today: string; form: NonNullable<FormState>; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const base = form.check;
  const [kind, setKind] = useState<RecordInput["kind"]>(form.kind);
  const [date, setDate] = useState(base?.completed_on ?? (form.date && form.date <= today ? form.date : ""));
  const [by, setBy] = useState(base?.completed_by_name ?? (form.docId ? "" : meName));
  const [doc, setDoc] = useState(base?.document_id ?? form.docId ?? "");
  const [outcome, setOutcome] = useState<RecordInput["outcome"]>(base?.outcome ?? null);
  const [notes, setNotes] = useState(base?.notes ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const amend = form.mode === "amend";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const input: RecordInput = { staffId: person.staffId, kind, completedOn: date, completedBy: by, documentId: doc || null, outcome: kind === "overseas_convictions" ? outcome : null, notes };
      const r = amend ? await amendSafetyCheck({ ...input, checkId: base!.id, reason }) : await recordSafetyCheck(input);
      if (!r.ok) return setError(r.error);
      onClose();
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-lilac-200 bg-lilac-50/40 p-4" aria-label={amend ? "Correct a safety check" : "Record a safety check"} data-safety-form={form.mode}>
      <p className="text-sm font-medium text-charcoal">{amend ? "Correct this record" : form.docId ? "Record a previous check from this document" : "Record a check that's already been done"}</p>
      {!amend && form.docId && <p className="text-sm text-charcoal/80" data-safety-previous-note>Enter the details from the document: the type of check, the date it was completed and who completed it. It&apos;s kept in the history with the document. If it&apos;s more recent than the current check, it becomes the current one.</p>}
      {amend && <p className="text-sm text-charcoal/80">The original stays exactly as it is. The correction is saved as a new version with your reason.</p>}
      {!amend && (
        <fieldset>
          <legend className="text-sm text-charcoal/80">Type of check</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(["initial", "periodic", "early_recheck", "overseas_convictions"] as const).map((k) => (
              <label key={k} className={cn("cursor-pointer rounded-full border px-3 py-1.5 text-sm", kind === k ? "border-charcoal bg-white font-medium" : "border-charcoal/20")}>
                <input type="radio" className="sr-only" name="safety-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                {k === "initial" ? "Initial safety check" : k === "periodic" ? "Three-yearly recheck" : k === "early_recheck" ? "Early recheck" : "Overseas convictions"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-charcoal/80">{kind === "overseas_convictions" ? "Date considered" : "Date completed (risk assessment signed)"}</span>
          <input type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} required data-safety-date />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-charcoal/80">Completed by</span>
          <input type="text" className="input" value={by} maxLength={120} onChange={(e) => setBy(e.target.value)} required data-safety-by />
        </label>
      </div>
      {kind !== "overseas_convictions" && date && <p className="text-sm text-charcoal/80">Next check due three years later.</p>}
      {kind === "overseas_convictions" && (
        <fieldset>
          <legend className="text-sm text-charcoal/80">Outcome</legend>
          <div className="mt-1 flex flex-col gap-1.5">
            {(["none_found", "not_applicable", "conviction_found"] as const).map((o) => (
              <label key={o} className="flex items-center gap-2 text-sm">
                <input type="radio" name="safety-outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} data-safety-outcome={o} />
                {OUTCOME_LABEL[o]}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-charcoal/70">For anyone who has lived overseas, police certificates from those countries are the usual evidence. Note what was obtained below.</p>
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-charcoal/80">Document</span>
        <select className="input" value={doc} onChange={(e) => setDoc(e.target.value)} data-safety-doc>
          <option value="">{person.documents.length ? "None (choose the uploaded check, if there is one)" : "No Safety Checking documents uploaded"}</option>
          {person.documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.filename}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-charcoal/80">Notes (optional)</span>
        <textarea className="input min-h-[4rem]" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} data-safety-notes />
      </label>
      {amend && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-charcoal/80">Why is it being corrected?</span>
          <input type="text" className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required data-safety-reason />
        </label>
      )}
      <p className="text-xs text-charcoal/70">Recording a check doesn&apos;t decide anyone is safe to work with children. It records the date and outcome of a check you have completed.</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-status-action" data-safety-error>
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary min-h-[44px]" disabled={pending} data-safety-save>
          {pending ? "Saving…" : amend ? "Save correction" : "Save record"}
        </button>
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onClose} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function WorkerTypeForm({ person, onDone }: { person: SafetyPerson; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [type, setType] = useState(person.workerType);
  const [reason, setReason] = useState(person.workerReason ?? "");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setSafetyWorkerType({ staffId: person.staffId, workerType: type, reason });
          if (!r.ok) return setError(r.error);
          onDone();
          router.refresh();
        });
      }}
      data-safety-worker-form
    >
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 text-charcoal/80">Children&apos;s worker type</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="worker" checked={type === "core"} onChange={() => setType("core")} /> Core (has primary responsibility, or may be alone with children)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="worker" checked={type === "non_core"} onChange={() => setType("non_core")} data-safety-noncore /> Non-core (regular but limited contact, never alone with children)
        </label>
      </fieldset>
      {type === "non_core" && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-charcoal/80">Why is this role non-core?</span>
          <input type="text" className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-safety-noncore-reason />
        </label>
      )}
      {error && <p role="alert" className="text-sm font-medium text-status-action">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary min-h-[44px]" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onDone} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function StartCheck({ person, onCancel }: { person: SafetyPerson; onCancel: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<"initial" | "periodic" | "early_recheck">(person.current ? "periodic" : "initial");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const options: Array<{ value: "initial" | "periodic" | "early_recheck"; title: string; text: string }> = [
    { value: "initial", title: "New kaiako (initial check)", text: "Identity, previous names, work history, interview, references, Police vet or practising certificate, overseas convictions, risk assessment." },
    { value: "periodic", title: "Three-yearly recheck", text: "Name changes, practising certificate or a new Police vet, overseas convictions, anything new since the last check, risk assessment." },
    { value: "early_recheck", title: "Early recheck", text: "The same steps as the three-yearly recheck, done before the three years are up. The next check is due three years from this one." },
  ];
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 px-4 py-4" data-safety-start-form>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-charcoal">Which check?</legend>
        {options.map((o) => (
          <label key={o.value} className={cn("flex cursor-pointer gap-3 rounded-xl border px-3 py-3", kind === o.value ? "border-charcoal" : "border-charcoal/15 hover:bg-charcoal/[0.03]")}>
            <input type="radio" name={`start-${person.staffId}`} value={o.value} checked={kind === o.value} onChange={() => setKind(o.value)} className="mt-1 h-4 w-4 accent-lilac-600" />
            <span>
              <span className="block text-sm font-medium text-charcoal">{o.title}</span>
              <span className="block text-xs text-charcoal/75">{o.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary min-h-[44px]"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await startSafetyCheck({ staffId: person.staffId, kind });
              if (res.ok && res.id) router.push(`/staff/${person.staffId}/safety-check?check=${res.id}`);
              else if (!res.ok) setError(res.error);
            })
          }
          data-safety-start-go
        >
          {pending ? "Starting…" : "Start"}
        </button>
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
