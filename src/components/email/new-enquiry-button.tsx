"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { createFamilyEnquiry, type CreateEnquiryResult } from "@/lib/actions/email";
import type { EnquiryReportedSource, PotentialDuplicateFamily, RosterRoom } from "@/lib/types";
import { ENQUIRY_SOURCES } from "@/lib/enquiry-source";
import { PlusIcon } from "@/components/icons";

type Duplicates = PotentialDuplicateFamily[];

/** "New enquiry" — the entry point for a prospective family who isn't in
 * the system yet. Enquiries are kept apart from enrolled children. Checks
 * for a likely-existing family first (createFamilyEnquiry's built-in
 * findPotentialDuplicateFamilies check) and shows what it found before
 * creating anything — "Create anyway" re-submits with force so a genuinely
 * new family with a common name is never blocked, just double-checked. */
export function NewEnquiryButton({ rooms, sourceSupported = false }: { rooms: RosterRoom[]; sourceSupported?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<Duplicates | null>(null);

  const [childFullName, setChildFullName] = useState("");
  const [parentFullName, setParentFullName] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [intendedRoomId, setIntendedRoomId] = useState("");
  const [intendedStartDate, setIntendedStartDate] = useState("");
  const [notes, setNotes] = useState("");
  const [reportedSource, setReportedSource] = useState<EnquiryReportedSource | "">("");
  const [reportedDetail, setReportedDetail] = useState("");

  function reset() {
    setChildFullName("");
    setParentFullName("");
    setParentEmail("");
    setParentPhone("");
    setIntendedRoomId("");
    setIntendedStartDate("");
    setNotes("");
    setReportedSource("");
    setReportedDetail("");
    setError(null);
    setDuplicates(null);
  }

  function submit(force: boolean) {
    setError(null);
    startTransition(async () => {
      const result: CreateEnquiryResult = await createFamilyEnquiry(
        {
          childFullName,
          parentFullName,
          parentEmail,
          parentPhone: parentPhone || null,
          intendedRoomId: intendedRoomId || null,
          intendedStartDate: intendedStartDate || null,
          notes: notes || null,
          reportedSource: reportedSource || null,
          reportedSourceDetail: reportedDetail || null,
        },
        { force }
      );

      if (result.success) {
        setOpen(false);
        reset();
        router.refresh();
        return;
      }
      if ("duplicates" in result) {
        setDuplicates(result.duplicates);
        return;
      }
      setError(result.error);
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <PlusIcon className="h-4 w-4" />
        New enquiry
      </button>

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title="New enquiry"
      >
        {duplicates && duplicates.length > 0 ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-charcoal/70">
              This might already be on file. Open the existing record to continue with it, or create a new enquiry if it&apos;s a different family:
            </p>
            <div className="flex flex-col gap-2 rounded-lg border border-status-attention/30 bg-status-attentionBg p-3">
              {duplicates.map((d) => (
                <div key={`${d.kind}-${d.id}`} className="text-sm text-charcoal">
                  <span className="font-medium">{d.parent_name}</span>
                  {d.email ? ` · ${d.email}` : ""}
                  {d.childNames.length > 0 ? ` · ${d.childNames.join(", ")}` : ""}
                  {" "}
                  <Link
                    href={d.kind === "bill_payer" ? `/finances/clients/${d.id}` : `/email/enquiries?open=${d.id}`}
                    className="font-medium text-lilac-700 underline-offset-4 hover:underline"
                  >
                    {d.kind === "bill_payer" ? "Open family account" : "Open existing enquiry"}
                  </Link>
                </div>
              ))}
            </div>
            {error && <p role="alert" className="text-sm text-charcoal"><span className="font-medium text-status-action">Not saved.</span> {error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setDuplicates(null)}>
                Go back
              </button>
              <button type="button" disabled={pending} className="btn-primary" onClick={() => submit(true)}>
                {pending ? "Creating…" : "Create anyway"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-charcoal">Child&apos;s name</label>
              <input className="input" value={childFullName} onChange={(e) => setChildFullName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal">Parent/guardian name</label>
                <input className="input" value={parentFullName} onChange={(e) => setParentFullName(e.target.value)} />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal">Parent/guardian email</label>
                <input type="email" className="input" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal">Phone (optional)</label>
                <input className="input" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal">Intended start date (optional)</label>
                <input
                  type="date"
                  className="input"
                  value={intendedStartDate}
                  onChange={(e) => setIntendedStartDate(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-charcoal">Intended room (optional)</label>
              <select className="input" value={intendedRoomId} onChange={(e) => setIntendedRoomId(e.target.value)}>
                <option value="">Not set</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-charcoal">Notes (optional)</label>
              <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            {sourceSupported && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="enq-source" className="mb-1.5 block text-sm font-medium text-charcoal">
                    How did they hear about Beach Kids? (optional)
                  </label>
                  <select id="enq-source" className="input" value={reportedSource} onChange={(e) => setReportedSource(e.target.value as EnquiryReportedSource | "")}>
                    <option value="">Not asked</option>
                    {ENQUIRY_SOURCES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                {reportedSource && (
                  <div>
                    <label htmlFor="enq-source-detail" className="mb-1.5 block text-sm font-medium text-charcoal">
                      In their words (optional)
                    </label>
                    <input id="enq-source-detail" className="input" value={reportedDetail} onChange={(e) => setReportedDetail(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            {error && <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">{error}</p>}

            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={pending || !childFullName.trim() || !parentFullName.trim() || !parentEmail.trim()}
                className="btn-primary"
                onClick={() => submit(false)}
              >
                {pending ? "Checking…" : "Add enquiry"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
