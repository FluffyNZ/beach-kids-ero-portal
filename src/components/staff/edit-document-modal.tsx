"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { STAFF_DOCUMENT_CATEGORY_LABEL } from "@/lib/constants";
import { buildDocumentName, categoryChoices, documentName, fileExtension, nameWithoutExtension, type Impact } from "@/lib/documents/details";
import { STAFF_EDITABLE_DOCUMENT_CATEGORIES } from "@/lib/documents/staff-categories";
import {
  staffDocumentChangeImpact,
  staffDocumentHistory,
  updateStaffDocumentDetails,
  type DocumentHistoryEntry,
} from "@/lib/actions/staff-document-details";
import type { StaffDocument } from "@/lib/types";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";

export type EditFocus = "name" | "category" | "details";

export function ImpactList({ impacts }: { impacts: Impact[] }) {
  if (impacts.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" data-doc-impact>
      {impacts.map((i) => (
        <li
          key={i.text}
          className={`rounded-lg px-3 py-2 text-xs text-charcoal ${i.tone === "warning" ? "border border-status-attention/30 bg-status-attentionBg" : "bg-canvas"}`}
        >
          {i.text}
        </li>
      ))}
    </ul>
  );
}

/** Change a stored document's name, category, dates and notes. The file
 * itself is never replaced; that's Upload new version. */
export function EditDocumentModal({
  staffId,
  document,
  focus,
  canUseContract,
  onClose,
}: {
  staffId: string;
  document: StaffDocument;
  focus: EditFocus;
  canUseContract: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ext = fileExtension(document.original_filename);
  const [name, setName] = useState(nameWithoutExtension(documentName(document)));
  const [category, setCategory] = useState<string>(document.category);
  const [documentDate, setDocumentDate] = useState(document.document_date ?? "");
  const [expiryDate, setExpiryDate] = useState(document.expiry_date ?? "");
  const [notes, setNotes] = useState(document.notes ?? "");
  const [impacts, setImpacts] = useState<Impact[]>([]);
  const [history, setHistory] = useState<DocumentHistoryEntry[] | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  const needsUpdate = document.version === null;
  const choices = categoryChoices(STAFF_EDITABLE_DOCUMENT_CATEGORIES, document.category, canUseContract);

  useEffect(() => {
    const t = setTimeout(() => (focus === "category" ? categoryRef.current?.focus() : nameRef.current?.focus()), 50);
    return () => clearTimeout(t);
  }, [focus]);

  useEffect(() => {
    let live = true;
    staffDocumentHistory(staffId, document.id).then((h) => live && setHistory(h)).catch(() => {});
    return () => {
      live = false;
    };
  }, [staffId, document.id]);

  useEffect(() => {
    let live = true;
    if (category === document.category) {
      setImpacts([]);
      return;
    }
    staffDocumentChangeImpact(staffId, [document.id], category).then((r) => live && setImpacts(r)).catch(() => live && setImpacts([]));
    return () => {
      live = false;
    };
  }, [category, document.category, document.id, staffId]);

  const preview = buildDocumentName(name, document.original_filename);
  const showDates = focus === "details";

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!preview.ok) {
      setError(preview.error);
      return;
    }
    startTransition(async () => {
      const r = await updateStaffDocumentDetails(staffId, document.id, document.version ?? 1, {
        name,
        category,
        document_date: documentDate || null,
        expiry_date: expiryDate || null,
        notes: notes || null,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  const title = focus === "name" ? "Rename document" : focus === "category" ? "Change category" : "Edit document details";

  return (
    <Modal open onClose={() => !pending && onClose()} title={title}>
      <form onSubmit={save} className="flex flex-col gap-4" data-edit-document={document.id}>
        {needsUpdate && (
          <p className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
            Editing document details needs the latest database update (0151).
          </p>
        )}
        <div>
          <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="doc-name">
            Document name
          </label>
          <div className="flex items-center gap-2">
            <input
              id="doc-name"
              ref={nameRef}
              className="input"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              data-doc-name
            />
            {ext && <span className="shrink-0 text-sm text-charcoal/70">{ext}</span>}
          </div>
          <p className="mt-1 text-xs text-charcoal/70">
            Downloads as <span className="break-all font-medium text-charcoal">{preview.ok ? preview.name : "…"}</span>. The file type stays the same.
          </p>
          {document.display_name && document.display_name !== document.original_filename && (
            <p className="mt-0.5 break-all text-xs text-charcoal/60">Original file name: {document.original_filename}</p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="doc-category">
            Category
          </label>
          <select id="doc-category" ref={categoryRef} className="input" value={category} onChange={(e) => setCategory(e.target.value)} data-doc-category>
            {choices.map((c) => (
              <option key={c} value={c}>
                {STAFF_DOCUMENT_CATEGORY_LABEL[c as StaffDocumentCategory] ?? c}
              </option>
            ))}
          </select>
          <div className="mt-2">
            <ImpactList impacts={impacts} />
          </div>
        </div>

        {showDates && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="doc-date">
                  Document date (optional)
                </label>
                <input id="doc-date" type="date" className="input" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} data-doc-date />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="doc-expiry">
                  Expiry / next due (optional)
                </label>
                <input id="doc-expiry" type="date" className="input" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} data-doc-expiry />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-charcoal" htmlFor="doc-notes">
                Notes (optional)
              </label>
              <textarea id="doc-notes" className="input min-h-[60px]" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} data-doc-notes />
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={pending || needsUpdate}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </div>

        {history && history.length > 0 && (
          <details className="border-t border-charcoal/10 pt-3 text-xs text-charcoal/80" data-doc-history>
            <summary className="cursor-pointer font-medium text-charcoal">Change history</summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {history.map((h, i) => (
                <li key={i}>
                  <span className="text-charcoal/60">
                    {new Date(h.at).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" })}
                    {h.who ? ` · ${h.who}` : ""}:
                  </span>{" "}
                  {h.lines.join("; ")}
                </li>
              ))}
            </ul>
          </details>
        )}
      </form>
    </Modal>
  );
}
