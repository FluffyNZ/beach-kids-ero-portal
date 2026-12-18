"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { AddStaffDocumentModal } from "@/components/staff/add-staff-document-modal";
import { recordStaffDocumentUpload, type RecordStaffDocumentFields } from "@/lib/actions/staff";
import { moveRegistration, recordRegisterCheck, removeCertificate, renewCertificate, saveCertificate, saveRegistration } from "@/lib/actions/registration";
import type { RegistrationPanelData, ProfileDoc } from "@/lib/data/registration";
import {
  CATEGORY_OPTIONS,
  STATE_LABEL,
  STATE_TONE,
  STATUS_OPTIONS,
  awaitingVerification,
  categoryLabel,
  certState,
  certificateHistory,
  currentCertificate,
  daysBetween,
  lastCheck,
  longDateNz,
  registerSearchName,
  registerUrl,
  statusLabel,
  verifiedBy,
  type CertCategory,
  type Certificate,
  type RegistrationStatus,
} from "@/lib/registration/rules";
import { cn } from "@/lib/utils";
import { formatNzDateTime } from "@/lib/nz-time";

type Ready = Extract<RegistrationPanelData, { state: "ready" }>;
type Mode = null | "registration" | "certificate" | "renew" | "verify" | "remove";

const input = "w-full rounded-xl border border-charcoal/15 bg-white px-3 py-2 text-sm text-charcoal focus:border-charcoal focus:outline-none";
const label = "text-xs font-medium text-charcoal/80";

export function docName(docs: ProfileDoc[], id: string | null): string | null {
  return id ? docs.find((d) => d.id === id)?.filename ?? "A document no longer on the profile" : null;
}

export function RegistrationCard({ data }: { data: Ready }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [copied, setCopied] = useState(false);
  const [upload, setUpload] = useState(false);
  const [pending, start] = useTransition();
  const [moveError, setMoveError] = useState<string | null>(null);
  const reg = data.registration;
  const cur = currentCertificate(data.certificates);
  const state = certState(cur, data.today);
  const verified = verifiedBy(cur, data.checks);
  const awaiting = awaitingVerification(cur, data.checks);
  const history = certificateHistory(data.certificates);
  const removed = data.certificates.filter((c) => c.removedAt);
  const last = lastCheck(data.checks);
  const nameDiffers = Boolean(reg?.registeredName && reg.registeredName.trim().toLowerCase() !== data.staffName.trim().toLowerCase());
  const days = cur?.expiresOn ? daysBetween(data.today, cur.expiresOn) : null;
  const [doneNote, setDoneNote] = useState<string | null>(null);
  const close = (note?: string) => { setMode(null); setDoneNote(note ?? null); router.refresh(); };

  async function onUpload(fields: RecordStaffDocumentFields) {
    const res = await recordStaffDocumentUpload(data.staffId, fields);
    if (res.success) router.refresh();
    return res;
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-charcoal/10 bg-white px-5 py-5" id="panel-registration" data-registration>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-charcoal">Teaching Council registration</h2>
          <p className="text-xs text-charcoal/70">Registration, practising certificate and register checks. Management logins only.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" data-reg-pills>
          <span data-reg-state={state}><StatusPill tone={STATE_TONE[state]}>{STATE_LABEL[state]}</StatusPill></span>
          {awaiting && <span data-reg-awaiting><StatusPill tone="attention">Awaiting verification</StatusPill></span>}
          {verified && <span data-reg-verified><StatusPill tone="ready">Verified</StatusPill></span>}
        </div>
      </div>

      {data.move.kind === "ready" && (
        <div className="rounded-xl border border-lilac-200 bg-lilac-50/50 px-4 py-3 text-sm text-charcoal" data-reg-move="ready">
          <p className="font-medium">Found in existing records, and they all agree:</p>
          <p className="mt-1">
            {[data.move.registrationNumber && `Registration number ${data.move.registrationNumber}`, data.move.registeredName && `registered as ${data.move.registeredName}`, data.move.category && categoryLabel(data.move.category), data.move.expiry && `expires ${longDateNz(data.move.expiry)}`].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-1 text-xs text-charcoal/70">From: {data.move.sources.map((s) => s.label).join("; ")}. The notes and documents stay as they are. Nothing is marked verified. <a href="/staff/registrations/move" className="font-medium text-lilac-700 hover:underline">See everyone&apos;s existing details</a></p>
          {moveError && <p role="alert" className="mt-2 text-sm text-charcoal">{moveError}</p>}
          <button type="button" className="btn-primary mt-3 min-h-[40px]" disabled={pending} data-reg-move-go
            onClick={() => start(async () => { const r = await moveRegistration(data.staffId); if (r.ok) router.refresh(); else setMoveError(r.error); })}>
            {pending ? "Moving…" : "Move these details in"}
          </button>
        </div>
      )}
      {data.move.kind === "review" && (
        <div className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-reg-move="review">
          <p className="font-medium">Existing records need reviewing before anything is filled in:</p>
          <ul className="mt-1 list-disc pl-5">{data.move.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          <SourcesTable sources={data.move.sources} />
          <p className="mt-2 text-xs text-charcoal/75">Check the register, then enter the right details with Edit registration and Add certificate. The notes and documents stay as they are. <a href="/staff/registrations/move" className="font-medium text-lilac-700 hover:underline">See everyone&apos;s existing details</a></p>
        </div>
      )}
      {data.move.kind === "missing" && !reg && !cur && (
        <p className="rounded-xl border border-charcoal/10 bg-canvas px-4 py-3 text-sm text-charcoal/80" data-reg-move="missing">
          Nothing recorded yet: no {data.move.what.join(", ")} in the existing notes or documents.
        </p>
      )}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]" data-reg-details>
        <dt className="text-charcoal/70">Registered name</dt>
        <dd data-reg-name>
          {reg?.registeredName ?? <span className="text-charcoal/60">Not recorded</span>}
          {nameDiffers && <span className="ml-2 text-xs text-charcoal/70" data-reg-name-differs>Different from everyday name ({data.staffName})</span>}
        </dd>
        <dt className="text-charcoal/70">Registration number</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <span className="font-medium tabular-nums" data-reg-number>{reg?.registrationNumber ?? <span className="font-normal text-charcoal/60">Not recorded</span>}</span>
          {reg?.registrationNumber && (
            <button type="button" className="rounded-lg border border-charcoal/15 px-2 py-0.5 text-xs hover:bg-charcoal/[0.04]" data-reg-copy
              onClick={() => { void navigator.clipboard?.writeText(reg.registrationNumber!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </dd>
        <dt className="text-charcoal/70">Registration status</dt>
        <dd data-reg-status>{reg ? statusLabel(reg.status, reg.statusNote) : "Not yet recorded"}</dd>
        <dt className="text-charcoal/70">Practising certificate</dt>
        <dd data-reg-category>{cur ? categoryLabel(cur.category, cur.categoryOther) : "Not yet recorded"}</dd>
        {cur && cur.category !== "not_held" && (
          <>
            <dt className="text-charcoal/70">Issued</dt>
            <dd>{cur.issuedOn ? longDateNz(cur.issuedOn) : <span className="text-charcoal/60">Not recorded</span>}</dd>
            <dt className="text-charcoal/70">Expires</dt>
            <dd data-reg-expiry>
              {cur.expiresOn ? longDateNz(cur.expiresOn) : <span className="text-charcoal/60">Not recorded</span>}
              {days !== null && <span className="ml-2 text-xs text-charcoal/70">{days < 0 ? `${-days} days ago` : days === 0 ? "today" : `in ${days} days`}</span>}
            </dd>
            <dt className="text-charcoal/70">Annotations or conditions</dt>
            <dd data-reg-annotations>{cur.annotations ?? <span className="text-charcoal/60">None recorded</span>}</dd>
          </>
        )}
        <dt className="text-charcoal/70">Last verified</dt>
        <dd data-reg-last-verified>
          {verified ? `${longDateNz(verified.checkedOn)} by ${verified.checkedByName}` : <span className="text-charcoal/70">Not verified for the current details</span>}
          {last && last !== verified && (
            <span className="block text-xs text-charcoal/70" data-reg-last-check>Last check {longDateNz(last.checkedOn)} by {last.checkedByName}: {last.result === "differs" ? "the register differed" : last.result === "not_found" ? "not found on the register" : "matched an earlier version"}</span>
          )}
        </dd>
        <dt className="text-charcoal/70">Certificate or extract</dt>
        <dd data-reg-doc>{docName(data.documents, cur?.documentId ?? null) ?? <span className="text-charcoal/60">None linked</span>}</dd>
        {reg?.notes && (<><dt className="text-charcoal/70">Notes</dt><dd className="whitespace-pre-line">{reg.notes}</dd></>)}
        {(reg?.sourceNote || cur?.sourceNote) && (<><dt className="text-charcoal/70">Source</dt><dd className="text-charcoal/75" data-reg-source>{cur?.sourceNote ?? reg?.sourceNote}</dd></>)}
      </dl>

      {mode === null && (
        <div className="flex flex-wrap gap-2" data-reg-actions>
          <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setMode("registration")} data-reg-edit>Edit registration</button>
          <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setMode("certificate")} data-reg-cert>{cur ? "Edit certificate" : "Add certificate"}</button>
          {cur && cur.category !== "not_held" && <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setMode("renew")} data-reg-renew>Record renewal</button>}
          <button type="button" className="btn-primary min-h-[40px]" onClick={() => setMode("verify")} data-reg-verify>Verify with Teaching Council</button>
          <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setUpload(true)} data-reg-upload>Upload certificate or extract</button>
          {cur && <button type="button" className="btn-ghost min-h-[40px] text-charcoal/70" onClick={() => setMode("remove")} data-reg-remove>Entered in error?</button>}
        </div>
      )}
      {mode === "registration" && <RegistrationForm data={data} onDone={close} onCancel={() => setMode(null)} />}
      {mode === "certificate" && <CertificateForm data={data} cert={cur} renewal={false} onDone={close} onCancel={() => setMode(null)} />}
      {mode === "renew" && cur && <CertificateForm data={data} cert={cur} renewal onDone={close} onCancel={() => setMode(null)} />}
      {doneNote && mode === null && <p role="status" className="text-sm text-charcoal" data-reg-done-note>{doneNote}</p>}
      {mode === "verify" && <VerifyForm data={data} cert={cur} onDone={close} onCancel={() => setMode(null)} />}
      {mode === "remove" && cur && <RemoveForm staffId={data.staffId} cert={cur} previous={cur.supersedesId ? data.certificates.find((c) => c.id === cur.supersedesId) ?? null : null} onDone={close} onCancel={() => setMode(null)} />}

      {(history.length > 0 || removed.length > 0) && (
        <details className="rounded-xl border border-charcoal/10 px-4 py-3" data-reg-history>
          <summary className="cursor-pointer text-sm font-medium text-charcoal">Certificate history ({history.length + removed.length})</summary>
          <ul className="mt-2 flex flex-col divide-y divide-charcoal/10 text-sm">
            {history.map((c) => (
              <li key={c.id} className="py-2" data-reg-history-row>
                <span className="font-medium">{categoryLabel(c.category, c.categoryOther)}</span>
                <span className="text-charcoal/75"> · {c.issuedOn ? `issued ${longDateNz(c.issuedOn)} · ` : ""}{c.expiresOn ? `expired ${longDateNz(c.expiresOn)}` : "no expiry recorded"}</span>
                {c.annotations && <span className="block text-xs text-charcoal/70">Annotations: {c.annotations}</span>}
                {c.documentId && <span className="block text-xs text-charcoal/70">Document: {docName(data.documents, c.documentId)}</span>}
                {verifiedBy(c, data.checks) && <span className="block text-xs text-charcoal/70">Verified {longDateNz(verifiedBy(c, data.checks)!.checkedOn)} by {verifiedBy(c, data.checks)!.checkedByName}</span>}
              </li>
            ))}
            {removed.map((c) => (
              <li key={c.id} className="py-2 text-charcoal/70" data-reg-removed-row>
                <span className="line-through">{categoryLabel(c.category, c.categoryOther)}{c.expiresOn ? `, expires ${longDateNz(c.expiresOn)}` : ""}</span>
                <span className="block text-xs">Removed as entered in error: {c.removedReason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.checks.length > 0 && (
        <details className="rounded-xl border border-charcoal/10 px-4 py-3" data-reg-checks>
          <summary className="cursor-pointer text-sm font-medium text-charcoal">Register checks ({data.checks.length})</summary>
          <ul className="mt-2 flex flex-col divide-y divide-charcoal/10 text-sm">
            {data.checks.map((k) => (
              <li key={k.id} className="py-2">
                <span className="font-medium">{longDateNz(k.checkedOn)}</span> · {k.checkedByName} ·{" "}
                {k.result === "matches" ? "Matched" : k.result === "differs" ? "Differed from the profile" : "Not found on the register"}
                {k.result !== "not_found" && <span className="block text-xs text-charcoal/70">Saw {k.numberSeen} · {categoryLabel(k.categorySeen)} · {k.expiresSeen ? `expires ${longDateNz(k.expiresSeen)}` : "no expiry"}{k.annotationsSeen ? ` · ${k.annotationsSeen}` : ""}</span>}
                {k.note && <span className="block text-xs text-charcoal/70">{k.note}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <AddStaffDocumentModal open={upload} onClose={() => setUpload(false)} onUpload={onUpload} fixedCategory="qualification" />
    </section>
  );
}

function SourcesTable({ sources }: { sources: Array<{ label: string; registrationNumber: string | null; registeredName: string | null; category: CertCategory | null; expiry: string | null }> }) {
  if (!sources.length) return null;
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left text-xs" data-reg-sources>
        <thead><tr className="text-charcoal/70"><th className="py-1 pr-3 font-medium">Source</th><th className="py-1 pr-3 font-medium">Number</th><th className="py-1 pr-3 font-medium">Registered name</th><th className="py-1 pr-3 font-medium">Category</th><th className="py-1 font-medium">Expiry</th></tr></thead>
        <tbody>
          {sources.map((s, i) => (
            <tr key={i} className="border-t border-charcoal/10"><td className="py-1 pr-3">{s.label}</td><td className="py-1 pr-3">{s.registrationNumber ?? "—"}</td><td className="py-1 pr-3">{s.registeredName ?? "—"}</td><td className="py-1 pr-3">{s.category ? categoryLabel(s.category) : "—"}</td><td className="py-1">{s.expiry ? longDateNz(s.expiry) : "—"}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FormShell({ title, children, error, pending, onSave, onCancel, saveLabel, attr }: { title: string; children: React.ReactNode; error: string | null; pending: boolean; onSave: () => void; onCancel: () => void; saveLabel: string; attr: string }) {
  return (
    <form className="flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50/40 p-4" onSubmit={(e) => { e.preventDefault(); onSave(); }} {...{ [attr]: "" }}>
      <p className="text-sm font-medium text-charcoal">{title}</p>
      {children}
      {error && <p role="alert" className="text-sm text-charcoal" data-reg-error>{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary min-h-[40px]" disabled={pending} data-reg-save>{pending ? "Saving…" : saveLabel}</button>
        <button type="button" className="btn-ghost min-h-[40px]" onClick={onCancel} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}

function RegistrationForm({ data, onDone, onCancel }: { data: Ready; onDone: () => void; onCancel: () => void }) {
  const r = data.registration;
  const [name, setName] = useState(r?.registeredName ?? "");
  const [number, setNumber] = useState(r?.registrationNumber ?? "");
  const [status, setStatus] = useState<RegistrationStatus>(r?.status ?? (r?.registrationNumber ? "registered" : "not_recorded"));
  const [statusNote, setStatusNote] = useState(r?.statusNote ?? "");
  const [notes, setNotes] = useState(r?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <FormShell title="Registration" error={error} pending={pending} onCancel={onCancel} saveLabel="Save registration" attr="data-reg-form"
      onSave={() => start(async () => { const res = await saveRegistration({ staffId: data.staffId, registeredName: name, registrationNumber: number, status, statusNote, notes, version: r?.version ?? null }); if (res.ok) onDone(); else setError(res.error); })}>
      <label className="flex flex-col gap-1"><span className={label}>Registered full name (as on the Teaching Council register)</span>
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={160} data-reg-f-name /></label>
      <span className="-mt-2 text-xs text-charcoal/70">Kept separate from {data.staffName ? `"${data.staffName}"` : "their everyday name"}, for example after a surname change.</span>
      <label className="flex flex-col gap-1"><span className={label}>Registration number</span>
        <input className={cn(input, "max-w-[12rem] tabular-nums")} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={12} data-reg-f-number /></label>
      <label className="flex flex-col gap-1"><span className={label}>Registration status</span>
        <select className={cn(input, "max-w-[16rem]")} value={status} onChange={(e) => setStatus(e.target.value as RegistrationStatus)} data-reg-f-status>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select></label>
      {status === "other" && <label className="flex flex-col gap-1"><span className={label}>Describe the status</span><input className={input} value={statusNote} onChange={(e) => setStatusNote(e.target.value)} maxLength={300} data-reg-f-status-note /></label>}
      <label className="flex flex-col gap-1"><span className={label}>Notes</span><textarea className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} data-reg-f-notes /></label>
    </FormShell>
  );
}

function DocPicker({ docs, value, onChange }: { docs: ProfileDoc[]; value: string; onChange: (v: string) => void }) {
  const offered = docs.filter((d) => d.category === "qualification" || d.category === "other" || d.id === value);
  return (
    <label className="flex flex-col gap-1"><span className={label}>Certificate or register extract on the profile</span>
      <select className={input} value={value} onChange={(e) => onChange(e.target.value)} data-reg-f-doc>
        <option value="">None</option>
        {offered.map((d) => <option key={d.id} value={d.id}>{d.filename}{d.expiry ? ` (expiry ${longDateNz(d.expiry)})` : ""}</option>)}
      </select>
      <span className="text-xs text-charcoal/70">Pick one already on the profile so nothing is uploaded twice. To add a new one, use Upload certificate or extract first.</span>
    </label>
  );
}

function CertificateForm({ data, cert, renewal, onDone, onCancel }: { data: Ready; cert: Certificate | null; renewal: boolean; onDone: (note?: string) => void; onCancel: () => void }) {
  const start0 = renewal ? null : cert;
  const [category, setCategory] = useState<CertCategory | "">(start0?.category ?? (renewal ? cert?.category ?? "" : ""));
  const [other, setOther] = useState(start0?.categoryOther ?? "");
  const [issued, setIssued] = useState(start0?.issuedOn ?? "");
  const [expires, setExpires] = useState(start0?.expiresOn ?? "");
  const [annotations, setAnnotations] = useState(start0?.annotations ?? (renewal ? cert?.annotations ?? "" : ""));
  const [doc, setDoc] = useState(start0?.documentId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const notHeld = category === "not_held";
  return (
    <FormShell title={renewal ? "Record renewal" : cert ? "Correct the current certificate" : "Add the current certificate"} error={error} pending={pending} onCancel={onCancel}
      saveLabel={renewal ? "Record renewal" : "Save certificate"} attr={renewal ? "data-reg-renew-form" : "data-reg-cert-form"}
      onSave={() => start(async () => {
        if (!category) { setError("Choose a certificate category."); return; }
        const base = { staffId: data.staffId, category, categoryOther: other, issuedOn: notHeld ? "" : issued, expiresOn: notHeld ? "" : expires, annotations, documentId: doc || null };
        const res = renewal ? await renewCertificate(base) : await saveCertificate({ ...base, certificateId: cert?.id ?? null, version: cert?.version ?? null });
        if (res.ok) onDone(renewal && res.cancelledReminders ? `Renewal recorded. The reminder scheduled for the old certificate was taken off the schedule; it stays in Email history as a draft and nothing was sent.` : undefined); else setError(res.error);
      })}>
      {renewal && cert && <p className="text-sm text-charcoal/80" data-reg-renew-note>The current certificate ({categoryLabel(cert.category, cert.categoryOther)}{cert.expiresOn ? `, expires ${longDateNz(cert.expiresOn)}` : ""}) moves to Certificate history with its documents. Only the new one drives reminders. The new certificate shows as awaiting verification until you check the register.</p>}
      {renewal && data.scheduledReminder && <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg/50 px-3 py-2 text-sm text-charcoal" data-reg-renew-scheduled>A renewal reminder for the old certificate is scheduled for {formatNzDateTime(data.scheduledReminder.scheduledFor)}. Recording this renewal takes it off the schedule. It stays in Email history as a draft, and nothing is sent.</p>}
      {!renewal && cert && <p className="text-sm text-charcoal/80">Correcting the details means the certificate needs verifying again.</p>}
      <label className="flex flex-col gap-1"><span className={label}>Practising certificate category</span>
        <select className={input} value={category} onChange={(e) => setCategory(e.target.value as CertCategory)} data-reg-f-category>
          <option value="">Choose…</option>
          {CATEGORY_OPTIONS.filter((o) => !(renewal && o.value === "not_held")).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select></label>
      {category === "other" && <label className="flex flex-col gap-1"><span className={label}>Describe the certificate</span><input className={input} value={other} onChange={(e) => setOther(e.target.value)} maxLength={120} data-reg-f-other /></label>}
      {!notHeld && (
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1"><span className={label}>Issue date</span><input type="date" className={cn(input, "max-w-[12rem]")} value={issued} onChange={(e) => setIssued(e.target.value)} data-reg-f-issued /></label>
          <label className="flex flex-col gap-1"><span className={label}>Expiry date</span><input type="date" className={cn(input, "max-w-[12rem]")} value={expires} onChange={(e) => setExpires(e.target.value)} data-reg-f-expires /></label>
        </div>
      )}
      {!notHeld && <label className="flex flex-col gap-1"><span className={label}>Annotations, conditions or restrictions</span><textarea className={input} rows={2} value={annotations} onChange={(e) => setAnnotations(e.target.value)} maxLength={1000} data-reg-f-annotations /></label>}
      {!notHeld && <DocPicker docs={data.documents} value={doc} onChange={setDoc} />}
    </FormShell>
  );
}

function VerifyForm({ data, cert, onDone, onCancel }: { data: Ready; cert: Certificate | null; onDone: () => void; onCancel: () => void }) {
  const reg = data.registration;
  const searchName = registerSearchName(reg?.registeredName || data.staffName);
  const [checkedOn, setCheckedOn] = useState(data.today);
  const [found, setFound] = useState(true);
  const [number, setNumber] = useState(reg?.registrationNumber ?? "");
  const [category, setCategory] = useState<CertCategory | "">("");
  const [other, setOther] = useState("");
  const [expires, setExpires] = useState("");
  const [annotations, setAnnotations] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<null | "differs">(null);
  const [pending, start] = useTransition();
  const save = (updateProfile: boolean) => start(async () => {
    const res = await recordRegisterCheck({ staffId: data.staffId, checkedOn, found, numberSeen: number, categorySeen: category, categoryOtherSeen: other, expiresSeen: expires, annotationsSeen: annotations, note, updateProfile, confirmed });
    if (!res.ok) { setError(res.error); return; }
    if (res.result === "differs") { setResult("differs"); setError(null); return; }
    onDone();
  });
  if (result === "differs") {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-status-attention/40 bg-status-attentionBg p-4 text-sm" data-reg-differs>
        <p className="font-medium text-charcoal">Saved: the register differs from the profile.</p>
        <p className="text-charcoal/80">The register shows {categoryLabel(category || null, other)}{expires ? `, expiring ${longDateNz(expires)}` : ", with no expiry"}. The profile has {cert ? `${categoryLabel(cert.category, cert.categoryOther)}${cert.expiresOn ? `, expiring ${longDateNz(cert.expiresOn)}` : ""}` : "no certificate"}. Nothing on the profile has changed.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary min-h-[40px]" disabled={pending} onClick={() => save(true)} data-reg-update-profile>{pending ? "Saving…" : "Update the profile to match the register"}</button>
          <button type="button" className="btn-ghost min-h-[40px]" onClick={onDone}>Leave the profile as it is</button>
        </div>
        <p className="text-xs text-charcoal/70">Updating records a new certificate if the register's expiry is later (the current one moves to history), or corrects the current one; then it's verified as of {longDateNz(checkedOn)}.</p>
        {error && <p role="alert" className="text-charcoal">{error}</p>}
      </div>
    );
  }
  return (
    <FormShell title="Verify with Teaching Council" error={error} pending={pending} onCancel={onCancel} saveLabel="Record check" attr="data-reg-verify-form" onSave={() => save(false)}>
      <ol className="list-decimal pl-5 text-sm text-charcoal/85">
        <li>
          <a href={registerUrl(reg?.registrationNumber ?? null, reg?.registeredName || data.staffName)} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-reg-open-register>Open the Teaching Council register ↗</a>
          {reg?.registrationNumber
            ? <span> and search registration number <strong className="tabular-nums" data-reg-search-number>{reg.registrationNumber}</strong>.</span>
            : <span> and search by name: <strong data-reg-search-name>{searchName}</strong>. If more than one teacher has this name, use other details (such as a previous certificate or their own confirmation) to be sure which entry is theirs. Never pick one by name alone.</span>}
        </li>
        <li>Enter what the entry shows, including its registration number.</li>
      </ol>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!found} onChange={(e) => setFound(!e.target.checked)} className="h-4 w-4 accent-lilac-600" data-reg-f-notfound /> No entry found on the register</label>
      <label className="flex flex-col gap-1"><span className={label}>Date checked</span><input type="date" className={cn(input, "max-w-[12rem]")} max={data.today} value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} data-reg-f-checked /></label>
      {found && (
        <>
          <label className="flex flex-col gap-1"><span className={label}>Registration number on the entry</span>
            <input className={cn(input, "max-w-[12rem] tabular-nums")} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={12} data-reg-f-seen-number />
            <span className="text-xs text-charcoal/70">{reg?.registrationNumber ? "Must match the number on this profile." : "No number is on this profile yet: this one will be saved to it, and can't be one already on someone else's profile."}</span></label>
          <label className="flex flex-col gap-1"><span className={label}>Certification category shown</span>
            <select className={input} value={category} onChange={(e) => setCategory(e.target.value as CertCategory)} data-reg-f-seen-category>
              <option value="">Choose…</option>
              {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select></label>
          {category === "other" && <label className="flex flex-col gap-1"><span className={label}>As shown</span><input className={input} value={other} onChange={(e) => setOther(e.target.value)} maxLength={120} /></label>}
          <label className="flex flex-col gap-1"><span className={label}>Certification expiry date shown</span><input type="date" className={cn(input, "max-w-[12rem]")} value={expires} onChange={(e) => setExpires(e.target.value)} data-reg-f-seen-expires /></label>
          <label className="flex flex-col gap-1"><span className={label}>Annotations and notes shown</span><input className={input} value={annotations} onChange={(e) => setAnnotations(e.target.value)} maxLength={1000} data-reg-f-seen-annotations /></label>
        </>
      )}
      <label className="flex flex-col gap-1"><span className={label}>Note (optional)</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} data-reg-f-note /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-lilac-600" data-reg-f-confirm />
        <span>I checked the Teaching Council register myself, and I&apos;m sure this entry is {reg?.registeredName || data.staffName}&apos;s. My login is recorded as the person who checked.</span></label>
    </FormShell>
  );
}

function RemoveForm({ staffId, cert, previous, onDone, onCancel }: { staffId: string; cert: Certificate; previous: Certificate | null; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <FormShell title="Remove the current certificate as entered in error" error={error} pending={pending} onCancel={onCancel} saveLabel="Remove" attr="data-reg-remove-form"
      onSave={() => start(async () => { const r = await removeCertificate({ staffId, certificateId: cert.id, reason }); if (r.ok) onDone(); else setError(r.error); })}>
      <p className="text-sm text-charcoal/80">It stays in Certificate history, crossed out, with your reason. {previous ? `The previous certificate (${categoryLabel(previous.category, previous.categoryOther)}${previous.expiresOn ? `, expires ${longDateNz(previous.expiresOn)}` : ""}) becomes current again.` : "There'll be no current certificate."}</p>
      <label className="flex flex-col gap-1"><span className={label}>Reason</span><input className={input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-reg-f-reason /></label>
    </FormShell>
  );
}
