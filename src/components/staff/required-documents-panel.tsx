"use client";

import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AddStaffDocumentModal } from "./add-staff-document-modal";
import { DocumentMenu, type DocumentMenuAction } from "./document-menu";
import { EditDocumentModal, ImpactList, type EditFocus } from "./edit-document-modal";
import { StatusPill } from "@/components/ui/status-pill";
import { UploadIcon, DocumentIcon } from "@/components/icons";
import { categoryChoices, documentName, type Impact } from "@/lib/documents/details";
import { STAFF_EDITABLE_DOCUMENT_CATEGORIES, matchesDocFilter, type DocFilter } from "@/lib/documents/staff-categories";
import { setStaffDocumentsCategory, staffDocumentChangeImpact } from "@/lib/actions/staff-document-details";
import { STAFF_DOCUMENT_CATEGORY_LABEL, STAFF_DOCUMENT_CATEGORIES } from "@/lib/constants";
import { documentStatus } from "@/lib/staff-format";
import { formatDate, formatFileSize } from "@/lib/utils";
import type { RequiredDocumentSlot } from "@/lib/staff-required-documents";
import type { StaffDocument } from "@/lib/types";
import type { RecordStaffDocumentFields, RecordStaffDocumentResult, DeleteStaffDocumentResult } from "@/lib/actions/staff";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";

/** What every row needs from the panel: who may edit, the ticked documents,
 * and the windows the menu opens. Null when editing isn't offered (no staff id). */
type RowTools = {
  canUseContract: boolean;
  selected: Set<string>;
  toggle: (d: StaffDocument) => void;
  edit: (d: StaffDocument, focus: EditFocus) => void;
  uploadVersion: (category: StaffDocumentCategory) => void;
};
const RowToolsContext = createContext<RowTools | null>(null);

/** One stored file: type (when not given by a heading above), name, dates,
 * status, and a menu: Preview, Download, Rename, Change category, Edit
 * document details, Upload new version, Remove. Removing asks first and
 * only ever takes this one file. */
function DocumentRow({
  document,
  onDelete,
  showType,
  anchorId,
}: {
  /** An id to scroll to from the Overview (the newest file of its category). */
  anchorId?: string;
  document: StaffDocument;
  onDelete: (documentId: string) => Promise<DeleteStaffDocumentResult>;
  showType?: boolean;
}) {
  const tools = useContext(RowToolsContext);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const name = documentName(document);
  // A manager can't change a contract (the database refuses it too).
  const editable = !!tools && (document.category !== "contract" || tools.canUseContract);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const status = documentStatus(document.expiry_date);

  async function handleRemove() {
    setRemoving(true);
    setRemoveError(null);
    const result = await onDelete(document.id);
    if (!result.success) {
      setRemoving(false);
      setRemoveError(result.error);
    }
  }

  const dates = [
    document.document_date ? `Completed ${formatDate(document.document_date)}` : null,
    document.expiry_date ? `Expires ${formatDate(document.expiry_date)}` : "No expiry date",
    document.file_size_bytes ? formatFileSize(document.file_size_bytes) : null,
  ].filter(Boolean);

  return (
    <li id={anchorId} className="flex scroll-mt-6 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-doc-row={document.id}>
      <div className="flex min-w-0 flex-1 gap-3">
        {editable && tools ? (
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-charcoal/30"
            checked={tools.selected.has(document.id)}
            onChange={() => tools.toggle(document)}
            aria-label={`Select ${name}`}
            data-doc-select
          />
        ) : (
          <DocumentIcon className="mt-0.5 h-4 w-4 shrink-0 text-charcoal/60" />
        )}
        <div className="min-w-0">
          {showType && <p className="text-sm font-medium text-charcoal">{STAFF_DOCUMENT_CATEGORY_LABEL[document.category]}</p>}
          <p className={`break-all text-sm ${showType ? "text-charcoal/80" : "font-medium text-charcoal"}`} data-doc-name-text>{name}</p>
          <p className="mt-0.5 text-xs text-charcoal/70">{dates.join(" · ")}</p>
          {document.notes && <p className="mt-0.5 text-xs text-charcoal/70">{document.notes}</p>}
          <StatusPill tone={status.tone} className="mt-1.5">
            {status.label}
          </StatusPill>
          {removeError && (
            <p role="alert" className="mt-1 text-xs text-charcoal">
              {removeError}
            </p>
          )}
        </div>
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 text-sm sm:justify-end">
          <span className="text-charcoal">Remove this file?</span>
          <button type="button" className="btn-danger px-3 py-1.5" disabled={removing} onClick={handleRemove}>
            {removing ? "Removing…" : "Remove"}
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5" disabled={removing} onClick={() => setConfirming(false)}>
            Keep
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-0.5 self-start sm:self-center">
          <DocumentMenu
            storagePath={document.storage_path}
            name={name}
            canEdit={editable}
            onChoose={(a: DocumentMenuAction) => {
              if (!tools) return;
              if (a === "remove") setConfirming(true);
              else if (a === "version") tools.uploadVersion(document.category);
              else tools.edit(document, a === "rename" ? "name" : a);
            }}
          />
        </div>
      )}
    </li>
  );
}

/** Required documents (from the existing rules for this person's
 * qualification status and employment type) and any other documents on
 * file. Each required type shows whether it's missing, expired, due for
 * renewal or on file; "Add new version" keeps earlier files alongside. */
export function RequiredDocumentsPanel({
  slots,
  otherDocuments,
  onUpload,
  onDelete,
  otherLabel = "Other documents",
  protectedSlots = {},
  recordedSlots = {},
  staffId,
  canUseContract = false,
  filter,
  showOptionalAdd = true,
}: {
  /** The Documents toolbar's search, group and Missing filter (stage 3). */
  filter?: DocFilter;
  /** The "Add document" button beside the optional list (the Documents toolbar has its own). */
  showOptionalAdd?: boolean;
  /** Turns on the document menu's editing and the tick boxes (0151). */
  staffId?: string;
  /** Admin logins: contracts can be changed and documents moved into Contract. */
  canUseContract?: boolean;
  /** Required items recorded in Earlydesk itself rather than as a file (a completed safety check, 0150): on file with no upload needed. */
  recordedSlots?: Partial<Record<StaffDocumentCategory, { note: string; href?: string }>>;
  /** Required documents kept somewhere protected instead (Police vet results, 0137): whether one is on file, and where they're managed. */
  protectedSlots?: Partial<Record<StaffDocumentCategory, { onFile: boolean; note: string; href?: string }>>;
  slots: RequiredDocumentSlot[];
  otherDocuments: StaffDocument[];
  onUpload: (fields: RecordStaffDocumentFields) => Promise<RecordStaffDocumentResult>;
  onDelete: (documentId: string) => Promise<DeleteStaffDocumentResult>;
  otherLabel?: string;
}) {
  const [uploadCategory, setUploadCategory] = useState<StaffDocumentCategory | null>(null);
  const [addOtherOpen, setAddOtherOpen] = useState(false);
  const router = useRouter();
  const [editing, setEditing] = useState<{ document: StaffDocument; focus: EditFocus } | null>(null);
  const [selected, setSelected] = useState<Map<string, StaffDocument>>(new Map());
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkImpacts, setBulkImpacts] = useState<Impact[] | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkPending, startBulk] = useTransition();
  const [olderOpen, setOlderOpen] = useState<Set<string>>(new Set());
  const [addAllOpen, setAddAllOpen] = useState(false);

  // The Documents toolbar, the Missing card and the Overview ask for an upload by event.
  useEffect(() => {
    const onUpload = (e: Event) => setUploadCategory((e as CustomEvent).detail as StaffDocumentCategory);
    const onAdd = () => setAddAllOpen(true);
    window.addEventListener("staff-doc-upload", onUpload);
    window.addEventListener("staff-doc-add", onAdd);
    return () => {
      window.removeEventListener("staff-doc-upload", onUpload);
      window.removeEventListener("staff-doc-add", onAdd);
    };
  }, []);

  const slotMissing = (category: StaffDocumentCategory, documents: StaffDocument[]) =>
    documents.length === 0 && !protectedSlots[category]?.onFile && !recordedSlots[category];
  const visibleSlots = slots.filter(({ category, documents }) =>
    matchesDocFilter(filter, category, STAFF_DOCUMENT_CATEGORY_LABEL[category], documents.map((d) => documentName(d)), slotMissing(category, documents))
  );
  const visibleOther = otherDocuments.filter((d) => matchesDocFilter(filter, d.category, STAFF_DOCUMENT_CATEGORY_LABEL[d.category], [documentName(d)], false));
  const filtering = Boolean(filter && (filter.query.trim() || (filter.group && filter.group !== "all") || filter.missingOnly));
  const tools: RowTools | null = staffId
    ? {
        canUseContract,
        selected: new Set(selected.keys()),
        toggle: (d) =>
          setSelected((m) => {
            const next = new Map(m);
            if (next.has(d.id)) next.delete(d.id);
            else next.set(d.id, d);
            setBulkImpacts(null);
            return next;
          }),
        edit: (d, focus) => setEditing({ document: d, focus }),
        uploadVersion: (c) => setUploadCategory(c),
      }
    : null;
  const bulkChoices = categoryChoices(STAFF_EDITABLE_DOCUMENT_CATEGORIES, null, canUseContract);

  function clearSelection() {
    setSelected(new Map());
    setBulkCategory("");
    setBulkImpacts(null);
    setBulkError(null);
  }

  function reviewBulk() {
    if (!staffId || !bulkCategory) return;
    setBulkError(null);
    startBulk(async () => {
      setBulkImpacts(await staffDocumentChangeImpact(staffId, Array.from(selected.keys()), bulkCategory).catch(() => []));
    });
  }

  function applyBulk() {
    if (!staffId || !bulkCategory) return;
    setBulkError(null);
    startBulk(async () => {
      const docs = Array.from(selected.values());
      if (docs.some((d) => d.version === null)) {
        setBulkError("Changing categories needs the latest database update (0151).");
        return;
      }
      const r = await setStaffDocumentsCategory(staffId, docs.map((d) => ({ id: d.id, version: d.version ?? 1 })), bulkCategory);
      if (!r.ok) {
        setBulkError(r.error);
        return;
      }
      clearSelection();
      router.refresh();
    });
  }

  const completed = slots.filter((s) => s.documents.length > 0 || protectedSlots[s.category]?.onFile || recordedSlots[s.category]).length;

  return (
    <RowToolsContext.Provider value={tools}>
    <div className="flex flex-col gap-6">
      {tools && selected.size > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-charcoal/15 bg-canvas/60 px-4 py-3" data-doc-bulk>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-charcoal">{selected.size} selected</p>
            <label className="sr-only" htmlFor="bulk-category">
              Move to category
            </label>
            <select
              id="bulk-category"
              className="input w-auto py-1.5 text-sm"
              value={bulkCategory}
              onChange={(e) => {
                setBulkCategory(e.target.value);
                setBulkImpacts(null);
              }}
              data-doc-bulk-category
            >
              <option value="">Change category to…</option>
              {bulkChoices.map((c) => (
                <option key={c} value={c}>
                  {STAFF_DOCUMENT_CATEGORY_LABEL[c as StaffDocumentCategory] ?? c}
                </option>
              ))}
            </select>
            {bulkImpacts === null ? (
              <button type="button" className="btn-secondary px-3 py-1.5" disabled={!bulkCategory || bulkPending} onClick={reviewBulk} data-doc-bulk-review>
                {bulkPending ? "Checking…" : "Review"}
              </button>
            ) : (
              <button type="button" className="btn-primary px-3 py-1.5" disabled={bulkPending} onClick={applyBulk} data-doc-bulk-apply>
                {bulkPending ? "Moving…" : `Move ${selected.size} ${selected.size === 1 ? "document" : "documents"}`}
              </button>
            )}
            <button type="button" className="btn-ghost px-3 py-1.5" disabled={bulkPending} onClick={clearSelection}>
              Clear
            </button>
          </div>
          {bulkImpacts !== null && (bulkImpacts.length > 0 ? <ImpactList impacts={bulkImpacts} /> : <p className="text-xs text-charcoal/70">No required documents or linked records are affected.</p>)}
          {bulkError && (
            <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
              {bulkError}
            </p>
          )}
        </div>
      )}
      {slots.length > 0 && (
        <section aria-labelledby="required-docs-heading" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 id="required-docs-heading" className="text-base font-semibold text-charcoal">
                Required
              </h3>
              <p className="text-sm text-charcoal/70">
                {completed} of {slots.length} on file
              </p>
            </div>
            <div
              className="h-2 w-40 overflow-hidden rounded-full bg-charcoal/10"
              role="img"
              aria-label={`${completed} of ${slots.length} required documents on file`}
            >
              <div className="h-full rounded-full bg-charcoal" style={{ width: `${slots.length ? (completed / slots.length) * 100 : 0}%` }} />
            </div>
          </div>

          {visibleSlots.length === 0 && (
            <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-3 text-sm text-charcoal/70" data-no-match>
              {filter?.missingOnly ? "Nothing required is missing." : "No required documents match."}
            </p>
          )}
          <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10 empty:hidden">
            {visibleSlots.map(({ category, documents: allDocs }) => {
              // The newest file shows; earlier versions are kept and listed on request.
              const documents = olderOpen.has(category) ? allDocs : allDocs.slice(0, 1);
              const older = allDocs.length - 1;
              const olderToggle =
                older > 0 ? (
                  <button
                    type="button"
                    className="border-t border-charcoal/10 px-4 py-2 text-left text-xs font-semibold text-lilac-700 hover:underline"
                    aria-expanded={olderOpen.has(category)}
                    onClick={() =>
                      setOlderOpen((s) => {
                        const n = new Set(s);
                        if (n.has(category)) n.delete(category);
                        else n.add(category);
                        return n;
                      })
                    }
                    data-older-toggle={category}
                  >
                    {olderOpen.has(category) ? "Hide earlier versions" : `Show ${older} earlier ${older === 1 ? "version" : "versions"}`}
                  </button>
                ) : null;
              const newest = documents[0];
              const status = newest ? documentStatus(newest.expiry_date) : null;
              const guarded = protectedSlots[category];
              if (guarded) {
                return (
                  <li key={category} id={`doc-slot-${category}`} className="flex scroll-mt-6 flex-col" data-protected-slot={category}>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas/60 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-charcoal">{STAFF_DOCUMENT_CATEGORY_LABEL[category]}</p>
                        {guarded.onFile ? <StatusPill tone="ready">On file (protected)</StatusPill> : newest ? <StatusPill tone="attention">Not protected yet</StatusPill> : <StatusPill tone="action">Missing</StatusPill>}
                      </div>
                      {guarded.href && (
                        <a href={guarded.href} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
                          Police vet results
                        </a>
                      )}
                    </div>
                    <p className="border-t border-charcoal/10 px-4 py-2 text-xs text-charcoal/70">{guarded.note}</p>
                    {documents.length > 0 && (
                      <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
                        {documents.map((d) => (
                          <DocumentRow key={d.id} document={d} onDelete={onDelete} />
                        ))}
                      </ul>
                    )}
                    {olderToggle}
                  </li>
                );
              }
              const recorded = recordedSlots[category];
              return (
                <li key={category} id={`doc-slot-${category}`} className="flex scroll-mt-6 flex-col" data-recorded-slot={recorded && !newest ? category : undefined}>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas/60 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-charcoal">{STAFF_DOCUMENT_CATEGORY_LABEL[category]}</p>
                      {!newest && recorded ? (
                        <StatusPill tone="ready">On file (recorded)</StatusPill>
                      ) : !newest ? (
                        <StatusPill tone="action">Missing</StatusPill>
                      ) : status && status.kind !== "on_file" ? (
                        <StatusPill tone={status.tone}>{status.label}</StatusPill>
                      ) : (
                        <StatusPill tone="ready">On file</StatusPill>
                      )}
                      {allDocs.length > 1 && <span className="text-xs text-charcoal/70">{allDocs.length} versions</span>}
                    </div>
                    <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setUploadCategory(category)}>
                      <UploadIcon className="h-4 w-4" />
                      {allDocs.length > 0 ? "Add new version" : "Upload"}
                      <span className="sr-only"> — {STAFF_DOCUMENT_CATEGORY_LABEL[category]}</span>
                    </button>
                  </div>
                  {recorded && !newest && (
                    <p className="border-t border-charcoal/10 px-4 py-2 text-xs text-charcoal/70">
                      {recorded.note}
                      {recorded.href && (
                        <>
                          {" "}
                          <a href={recorded.href} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                            Safety checking
                          </a>
                        </>
                      )}
                    </p>
                  )}
                  {documents.length > 0 && (
                    <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
                      {documents.map((d) => (
                        <DocumentRow key={d.id} document={d} onDelete={onDelete} />
                      ))}
                    </ul>
                  )}
                  {olderToggle}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!filter?.missingOnly && <section aria-labelledby="other-docs-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="other-docs-heading" className="text-base font-semibold text-charcoal">
              {otherLabel}
            </h3>
            <p className="text-sm text-charcoal/70">Optional — not counted towards required documents.</p>
          </div>
          {showOptionalAdd && (
            <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setAddOtherOpen(true)}>
              <UploadIcon className="h-4 w-4" />
              Add document
            </button>
          )}
        </div>
        {visibleOther.length === 0 ? (
          <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-3 text-sm text-charcoal/70">{filtering ? "No optional documents match." : "None on file."}</p>
        ) : (
          <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {visibleOther.map((d, i) => (
              <DocumentRow
                key={d.id}
                document={d}
                onDelete={onDelete}
                showType
                anchorId={visibleOther.findIndex((x) => x.category === d.category) === i ? `doc-slot-${d.category}` : undefined}
              />
            ))}
          </ul>
        )}
      </section>}

      <AddStaffDocumentModal
        open={addAllOpen}
        onClose={() => setAddAllOpen(false)}
        onUpload={onUpload}
        categories={STAFF_EDITABLE_DOCUMENT_CATEGORIES.filter((c) => c !== "contract" || canUseContract)}
      />
      <AddStaffDocumentModal
        open={uploadCategory !== null}
        onClose={() => setUploadCategory(null)}
        onUpload={onUpload}
        fixedCategory={uploadCategory ?? undefined}
      />
      <AddStaffDocumentModal
        open={addOtherOpen}
        onClose={() => setAddOtherOpen(false)}
        onUpload={onUpload}
        categories={STAFF_DOCUMENT_CATEGORIES}
      />
      {editing && staffId && (
        <EditDocumentModal
          staffId={staffId}
          document={editing.document}
          focus={editing.focus}
          canUseContract={canUseContract}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
    </RowToolsContext.Provider>
  );
}
