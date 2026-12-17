"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { createClient } from "@/lib/supabase/client";
import { correctPoliceVet, destroyPoliceVet, movePoliceVetDocument, openPoliceVet, preparePoliceVetUpload, recordPoliceVet, type VetDetails } from "@/lib/actions/police-vets";
import type { PoliceVetPanelData } from "@/lib/data/police-vets";
import { ACTION_LABEL, CONSENT_WORDING, KIND_LABEL, MAX_FILE_BYTES, OUTCOME_LABEL, resultTitle, shortDate, storedExtension, type PoliceVetResult } from "@/lib/police-vets/rules";
import { cn } from "@/lib/utils";

type Ready = Extract<PoliceVetPanelData, { state: "ready" }>;

const EMPTY: VetDetails = { kind: "nz_police", country: null, vetDate: null, reference: null, outcome: null, receivedOn: null };
const when = (iso: string) => new Date(iso).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Staff profile → Documents → Police vet results (admin logins only). */
export function PoliceVetPanel({ staffId, name, data, notNeeded = false }: { staffId: string; name: string; data: Ready; /** Qualified staff: the Teaching Council does their Police vet. */ notNeeded?: boolean }) {
  const [adding, setAdding] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const live = data.results.filter((r) => !r.destroyedAt);
  const destroyed = data.results.filter((r) => r.destroyedAt);
  return (
    <Panel
      id="panel-police-vets"
      title="Police vet results"
      description="Kept in protected storage. Admin logins only, and every view is logged."
      bodyClassName="border-t border-charcoal/10 px-5 py-5"
      className="scroll-mt-6"
    >
      <div className="flex flex-col gap-5" data-police-vets={staffId}>
        {data.due.length > 0 && (
          <p role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-pv-due>
            {name} has left, so {data.due.length === 1 ? "this result is" : `these ${data.due.length} results are`} due for secure destruction. Nothing is destroyed until you press Destroy.
          </p>
        )}

        {data.legacy.length > 0 && (
          <section className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-4 py-3" aria-label="Uploads still in Documents" data-pv-legacy>
            <h3 className="text-sm font-semibold text-charcoal">Still in Documents, not protected ({data.legacy.length})</h3>
            <p className="text-xs text-charcoal/70">Move each one: it&apos;s copied into protected storage, checked, then removed from Documents.</p>
            <ul className="flex flex-col divide-y divide-charcoal/10">
              {data.legacy.map((d) => (
                <LegacyRow key={d.id} staffId={staffId} doc={d} />
              ))}
            </ul>
          </section>
        )}

        {live.length === 0 ? (
          <p className="text-sm text-charcoal/75" data-pv-none>
            {notNeeded && !data.legacy.length
              ? "Not needed: the Teaching Council Police vets qualified, certificated teachers while their practising certificate is current. Add one here only if you hold a result for them."
              : `No Police vet result in protected storage${data.legacy.length ? " yet" : ""}.`}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" aria-label="Police vet results">
            {live.map((r) => (
              <ResultRow key={r.id} staffId={staffId} r={r} due={data.due.includes(r.id)} />
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary min-h-[44px]" onClick={() => setAdding((v) => !v)} aria-expanded={adding} data-pv-add>
            Add Police vet result
          </button>
          <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setShowLog((v) => !v)} aria-expanded={showLog} data-pv-log-toggle>
            {showLog ? "Hide viewing log" : "Viewing log"}
          </button>
        </div>
        {adding && <AddForm staffId={staffId} onDone={() => setAdding(false)} />}

        {destroyed.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-charcoal/80" aria-label="Destroyed results" data-pv-destroyed>
            {destroyed.map((r) => (
              <li key={r.id}>
                <StatusPill tone="neutral">Destroyed</StatusPill> <span className="ml-1">{resultTitle(r)}: {shortDate(r.destroyedAt)} by {r.destroyedByName ?? "an admin"}. {r.destructionReason}</span>
              </li>
            ))}
          </ul>
        )}

        {showLog && (
          <div className="overflow-x-auto" data-pv-log>
            {data.log.length === 0 ? (
              <p className="text-sm text-charcoal/70">Nothing recorded yet.</p>
            ) : (
              <table className="w-full text-sm">
                <caption className="pb-2 text-left font-medium text-charcoal">Who has done what (newest first)</caption>
                <thead>
                  <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
                    <th scope="col" className="py-2 pr-3 font-medium">When</th>
                    <th scope="col" className="py-2 pr-3 font-medium">What</th>
                    <th scope="col" className="py-2 font-medium">Who</th>
                  </tr>
                </thead>
                <tbody>
                  {data.log.map((l, i) => (
                    <tr key={i} className="border-b border-charcoal/5 last:border-0">
                      <td className="whitespace-nowrap py-1.5 pr-3">{when(l.at)}</td>
                      <td className="py-1.5 pr-3">
                        {ACTION_LABEL[l.action] ?? l.action}
                        {l.note && <span className="text-charcoal/70">: {l.note}</span>}
                      </td>
                      <td className="py-1.5">{l.who}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <p className="rounded-xl bg-lilac-50 px-4 py-3 text-xs text-charcoal" data-pv-consent>
          <span className="font-medium">For your vetting consent pack:</span> “{CONSENT_WORDING}”
        </p>
      </div>
    </Panel>
  );
}

function DetailsFields({ value, onChange, disabled }: { value: VetDetails; onChange: (v: VetDetails) => void; disabled?: boolean }) {
  const set = (patch: Partial<VetDetails>) => onChange({ ...value, ...patch });
  const input = "input";
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-pv-details>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Kind</span>
        <select className={input} value={value.kind} disabled={disabled} onChange={(e) => set({ kind: e.target.value as VetDetails["kind"], country: null })} data-pv-kind>
          <option value="nz_police">{KIND_LABEL.nz_police}</option>
          <option value="overseas_certificate">{KIND_LABEL.overseas_certificate}</option>
        </select>
      </label>
      {value.kind === "overseas_certificate" && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-charcoal">Country</span>
          <input className={input} value={value.country ?? ""} disabled={disabled} maxLength={80} onChange={(e) => set({ country: e.target.value || null })} data-pv-country />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Date of the result</span>
        <input type="date" className={input} value={value.vetDate ?? ""} disabled={disabled} onChange={(e) => set({ vetDate: e.target.value || null })} data-pv-date />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Result</span>
        <select className={input} value={value.outcome ?? ""} disabled={disabled} onChange={(e) => set({ outcome: (e.target.value || null) as VetDetails["outcome"] })} data-pv-outcome>
          <option value="">Not recorded yet</option>
          <option value="no_information">{OUTCOME_LABEL.no_information}</option>
          <option value="information_released">{OUTCOME_LABEL.information_released}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Reference (optional)</span>
        <input className={input} value={value.reference ?? ""} disabled={disabled} maxLength={80} onChange={(e) => set({ reference: e.target.value || null })} data-pv-reference />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Received (optional)</span>
        <input type="date" className={input} value={value.receivedOn ?? ""} disabled={disabled} onChange={(e) => set({ receivedOn: e.target.value || null })} data-pv-received />
      </label>
    </div>
  );
}

function ResultRow({ staffId, r, due }: { staffId: string; r: PoliceVetResult; due: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"none" | "correct" | "destroy">("none");
  const [form, setForm] = useState<VetDetails>({ kind: r.kind, country: r.country, vetDate: r.vetDate, reference: r.reference, outcome: r.outcome, receivedOn: r.receivedOn });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = (download: boolean) =>
    start(async () => {
      setError(null);
      const res = await openPoliceVet({ id: r.id, download });
      if (!res.ok) return setError(res.error);
      window.open(res.url, "_blank", "noopener,noreferrer");
      router.refresh();
    });
  return (
    <li className="flex flex-col gap-2 px-4 py-3" data-pv-result={r.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-charcoal">{resultTitle(r)}</p>
          <p className="text-xs text-charcoal/70">
            {[r.receivedOn ? `Received ${shortDate(r.receivedOn)}` : null, `${r.movedFromDocumentId ? "Moved" : "Uploaded"} ${shortDate(r.uploadedAt)}${r.uploadedByName ? ` by ${r.uploadedByName}` : ""}`].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {r.outcome ? <StatusPill tone={r.outcome === "no_information" ? "ready" : "attention"}>{OUTCOME_LABEL[r.outcome]}</StatusPill> : <StatusPill tone="neutral">Result not recorded</StatusPill>}
            {due && <StatusPill tone="action">Due for destruction</StatusPill>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn-ghost min-h-[40px] text-sm" disabled={pending} onClick={() => open(false)} data-pv-open>
            Open
          </button>
          <button type="button" className="btn-ghost min-h-[40px] text-sm" disabled={pending} onClick={() => open(true)} data-pv-download>
            Download
          </button>
          <button type="button" className="btn-ghost min-h-[40px] text-sm" disabled={pending} onClick={() => setMode(mode === "correct" ? "none" : "correct")} data-pv-correct>
            Correct
          </button>
          <button type="button" className={cn("btn-ghost min-h-[40px] text-sm", due && "font-semibold")} disabled={pending} onClick={() => setMode(mode === "destroy" ? "none" : "destroy")} data-pv-destroy>
            Destroy
          </button>
        </div>
      </div>
      {mode === "correct" && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 px-3 py-3">
          <DetailsFields value={form} onChange={setForm} disabled={pending} />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary min-h-[40px]"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await correctPoliceVet({ id: r.id, staffId, details: { ...form, kind: r.kind }, expectedVersion: r.version });
                  if (!res.ok) return setError(res.error);
                  setMode("none");
                  router.refresh();
                })
              }
              data-pv-correct-save
            >
              Save
            </button>
            <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setMode("none")}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {mode === "destroy" && (
        <div className="flex flex-col gap-2 rounded-xl border border-status-action/30 px-3 py-3" data-pv-destroy-form>
          <p className="text-sm text-charcoal">The file is permanently deleted and can&apos;t be got back. The record stays, saying when, who and why.</p>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-charcoal">Why is it being destroyed?</span>
            <input className="input" value={reason} maxLength={300} placeholder={due ? "Left Beach Kids" : ""} onChange={(e) => setReason(e.target.value)} data-pv-destroy-reason />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-danger min-h-[40px]"
              disabled={pending || !reason.trim()}
              onClick={() =>
                start(async () => {
                  const res = await destroyPoliceVet({ id: r.id, staffId, reason });
                  if (!res.ok) return setError(res.error);
                  setMode("none");
                  router.refresh();
                })
              }
              data-pv-destroy-confirm
            >
              Destroy permanently
            </button>
            <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setMode("none")}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-charcoal" data-pv-error>
          {error}
        </p>
      )}
    </li>
  );
}

function LegacyRow({ staffId, doc }: { staffId: string; doc: Ready["legacy"][number] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<VetDetails>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <li className="flex flex-col gap-2 py-2" data-pv-legacy-doc={doc.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-charcoal">
          {doc.filename}
          {doc.uploadedAt && <span className="text-xs text-charcoal/70"> · uploaded {shortDate(doc.uploadedAt)}</span>}
        </span>
        <button type="button" className="btn-secondary min-h-[40px] text-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-pv-move>
          Move to protected storage
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 px-3 py-3">
          <p className="text-xs text-charcoal/70">Add the date and result now if you have them (you can also add them later).</p>
          <DetailsFields value={form} onChange={setForm} disabled={pending} />
          <button
            type="button"
            className="btn-primary min-h-[40px] self-start"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const res = await movePoliceVetDocument({ staffId, documentId: doc.id, details: form });
                if (!res.ok) return setError(res.error);
                router.refresh();
              })
            }
            data-pv-move-confirm
          >
            {pending ? "Moving…" : "Move it"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-charcoal" data-pv-error>
          {error}
        </p>
      )}
    </li>
  );
}

function AddForm({ staffId, onDone }: { staffId: string; onDone: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState<VetDetails>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      if (!file) return setError("Choose the file.");
      if (!storedExtension(file.type, file.name)) return setError("Upload a PDF or a photo (JPG, PNG, HEIC).");
      if (file.size > MAX_FILE_BYTES) return setError("The file must be under 20 MB.");
      const prep = await preparePoliceVetUpload({ staffId, filename: file.name, mimeType: file.type, size: file.size });
      if (!prep.ok) return setError(prep.error);
      const up = await createClient().storage.from("police-vets").uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || "application/pdf" });
      if (up.error) return setError("The file couldn't be uploaded. Try again.");
      const res = await recordPoliceVet({ staffId, path: prep.path, filename: file.name, mimeType: file.type, size: file.size, details: form });
      if (!res.ok) return setError(res.error);
      onDone();
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 px-4 py-4" data-pv-add-form>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">File (PDF or photo, under 20 MB)</span>
        <input type="file" accept="application/pdf,image/jpeg,image/png,image/heic,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={pending} data-pv-file />
      </label>
      <DetailsFields value={form} onChange={setForm} disabled={pending} />
      {error && (
        <p role="alert" className="text-sm text-charcoal" data-pv-error>
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn-primary min-h-[44px]" onClick={save} disabled={pending} data-pv-add-save>
          {pending ? "Saving…" : "Save to protected storage"}
        </button>
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onDone} disabled={pending}>
          Cancel
        </button>
      </div>
    </div>
  );
}
