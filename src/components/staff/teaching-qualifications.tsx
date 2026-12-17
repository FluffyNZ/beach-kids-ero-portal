"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeQualification, saveQualification } from "@/lib/actions/registration";
import type { RegistrationPanelData } from "@/lib/data/registration";
import { NZQA_OPTIONS, QUAL_TYPES, RECOGNITION_OPTIONS, SECTORS, longDateNz, optionLabel, type TeachingQualification } from "@/lib/registration/rules";
import { docName } from "@/components/staff/registration-card";
import { cn } from "@/lib/utils";

type Ready = Extract<RegistrationPanelData, { state: "ready" }>;
const input = "w-full rounded-xl border border-charcoal/15 bg-white px-3 py-2 text-sm text-charcoal focus:border-charcoal focus:outline-none";
const label = "text-xs font-medium text-charcoal/80";

export function TeachingQualifications({ data }: { data: Ready }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const active = data.qualifications.filter((q) => !q.removedAt).sort((a, b) => (b.completedOn ?? "").localeCompare(a.completedOn ?? "") || b.createdAt.localeCompare(a.createdAt));
  const removed = data.qualifications.filter((q) => q.removedAt);
  const done = () => { setEditing(null); setRemoving(null); router.refresh(); };
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 py-5" id="panel-teaching-qualifications" data-teaching-quals>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-charcoal">Teaching qualifications</h2>
          <p className="text-xs text-charcoal/70">Academic qualifications, kept separate from registration and the practising certificate.</p>
        </div>
        {editing === null && <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setEditing("new")} data-qual-add>Add qualification</button>}
      </div>
      {data.qualificationLevel && active.length === 0 && (
        <p className="rounded-xl border border-charcoal/10 bg-canvas px-4 py-3 text-sm text-charcoal/80" data-qual-level-note>
          The Qualification and pay parity section records &quot;{data.qualificationLevel}&quot;. Add the qualification here with its title and institution.
        </p>
      )}
      {editing === "new" && <QualificationForm data={data} q={null} onDone={done} onCancel={() => setEditing(null)} />}
      {active.length === 0 && editing !== "new" && <p className="text-sm text-charcoal/70" data-qual-none>No teaching qualifications recorded yet.</p>}
      <ul className="flex flex-col divide-y divide-charcoal/10">
        {active.map((q) => (
          <li key={q.id} className="py-3" data-qual-row={q.id}>
            {editing === q.id ? (
              <QualificationForm data={data} q={q} onDone={done} onCancel={() => setEditing(null)} />
            ) : removing === q.id ? (
              <RemoveQual staffId={data.staffId} q={q} onDone={done} onCancel={() => setRemoving(null)} />
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-charcoal">{q.title}</p>
                  <span className="text-xs text-charcoal/75">{optionLabel(RECOGNITION_OPTIONS, q.recognition)}</span>
                </div>
                <p className="text-charcoal/80">
                  {[q.nzqfLevel ? `NZQF level ${q.nzqfLevel}` : null, optionLabel(QUAL_TYPES, q.type), optionLabel(SECTORS, q.sector), q.institution, q.country, q.completedOn ? `completed ${longDateNz(q.completedOn)}` : null].filter(Boolean).join(" · ") || "No details recorded"}
                </p>
                {(q.nzqaAssessment || q.nzqaReference) && <p className="text-xs text-charcoal/70">NZQA: {optionLabel(NZQA_OPTIONS, q.nzqaAssessment) ?? "—"}{q.nzqaReference ? ` (${q.nzqaReference})` : ""}</p>}
                {q.documentId && <p className="text-xs text-charcoal/70">Document: {docName(data.documents, q.documentId)}</p>}
                {q.notes && <p className="whitespace-pre-line text-xs text-charcoal/70">{q.notes}</p>}
                <div className="mt-1 flex gap-3 text-xs">
                  <button type="button" className="font-medium text-lilac-700 hover:underline" onClick={() => setEditing(q.id)} data-qual-edit>Edit</button>
                  <button type="button" className="text-charcoal/70 hover:underline" onClick={() => setRemoving(q.id)} data-qual-remove>Added in error?</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <details className="text-sm" data-qual-removed>
          <summary className="cursor-pointer text-charcoal/75">Removed as added in error ({removed.length})</summary>
          <ul className="mt-1 flex flex-col gap-1 pl-4 text-xs text-charcoal/70">{removed.map((q) => <li key={q.id}><span className="line-through">{q.title}</span>: {q.removedReason}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

function QualificationForm({ data, q, onDone, onCancel }: { data: Ready; q: TeachingQualification | null; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({
    title: q?.title ?? "", nzqfLevel: q?.nzqfLevel ? String(q.nzqfLevel) : "", type: q?.type ?? "", institution: q?.institution ?? "", country: q?.country ?? "New Zealand",
    completedOn: q?.completedOn ?? "", sector: q?.sector ?? "", nzqaAssessment: q?.nzqaAssessment ?? "", nzqaReference: q?.nzqaReference ?? "", recognition: q?.recognition ?? "not_checked",
    documentId: q?.documentId ?? "", notes: q?.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const docs = data.documents.filter((d) => d.category === "qualification" || d.category === "other" || d.id === f.documentId);
  const sel = (k: keyof typeof f, list: ReadonlyArray<{ value: string; label: string }>, attr: string, blank = "Not recorded") => (
    <select className={input} value={f[k]} onChange={set(k)} {...{ [attr]: "" }}><option value="">{blank}</option>{list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  );
  return (
    <form className="flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50/40 p-4" data-qual-form
      onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveQualification({ staffId: data.staffId, id: q?.id ?? null, ...f, documentId: f.documentId || null, version: q?.version ?? null }); if (r.ok) onDone(); else setError(r.error); }); }}>
      <p className="text-sm font-medium text-charcoal">{q ? "Edit qualification" : "Add a qualification"}</p>
      <label className="flex flex-col gap-1"><span className={label}>Qualification title</span><input className={input} value={f.title} onChange={set("title")} maxLength={200} data-qual-f-title /></label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1"><span className={label}>NZQF level</span><input className={input} inputMode="numeric" value={f.nzqfLevel} onChange={set("nzqfLevel")} maxLength={2} data-qual-f-level /></label>
        <label className="flex flex-col gap-1"><span className={label}>Type</span>{sel("type", QUAL_TYPES, "data-qual-f-type")}</label>
        <label className="flex flex-col gap-1"><span className={label}>Sector</span>{sel("sector", SECTORS, "data-qual-f-sector")}</label>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 sm:col-span-2"><span className={label}>Institution</span><input className={input} value={f.institution} onChange={set("institution")} maxLength={200} data-qual-f-institution /></label>
        <label className="flex flex-col gap-1"><span className={label}>Country</span><input className={input} value={f.country} onChange={set("country")} maxLength={80} data-qual-f-country /></label>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1"><span className={label}>Completed</span><input type="date" className={input} value={f.completedOn} onChange={set("completedOn")} data-qual-f-completed /></label>
        <label className="flex flex-col gap-1"><span className={label}>NZQA assessment</span>{sel("nzqaAssessment", NZQA_OPTIONS, "data-qual-f-nzqa")}</label>
        <label className="flex flex-col gap-1"><span className={label}>NZQA reference</span><input className={input} value={f.nzqaReference} onChange={set("nzqaReference")} maxLength={80} data-qual-f-nzqa-ref /></label>
      </div>
      <label className="flex flex-col gap-1"><span className={label}>Recognition</span>
        <select className={cn(input, "max-w-md")} value={f.recognition} onChange={set("recognition")} data-qual-f-recognition>{RECOGNITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <label className="flex flex-col gap-1"><span className={label}>Supporting document on the profile</span>
        <select className={input} value={f.documentId} onChange={set("documentId")} data-qual-f-doc><option value="">None</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}</select></label>
      <label className="flex flex-col gap-1"><span className={label}>Notes</span><textarea className={input} rows={2} value={f.notes} onChange={set("notes")} maxLength={1000} data-qual-f-notes /></label>
      {error && <p role="alert" className="text-sm text-charcoal" data-qual-error>{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary min-h-[40px]" disabled={pending} data-qual-save>{pending ? "Saving…" : q ? "Save changes" : "Add qualification"}</button>
        <button type="button" className="btn-ghost min-h-[40px]" onClick={onCancel} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}

function RemoveQual({ staffId, q, onDone, onCancel }: { staffId: string; q: TeachingQualification; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3 text-sm" data-qual-remove-form
      onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await removeQualification({ staffId, id: q.id, reason }); if (r.ok) onDone(); else setError(r.error); }); }}>
      <p>Remove &quot;{q.title}&quot; as added in error? It&apos;s kept, crossed out, with your reason.</p>
      <input className={input} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-qual-f-reason />
      {error && <p role="alert" className="text-charcoal">{error}</p>}
      <div className="flex gap-2"><button type="submit" className="btn-primary min-h-[36px]" disabled={pending} data-qual-remove-go>Remove</button><button type="button" className="btn-ghost min-h-[36px]" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
