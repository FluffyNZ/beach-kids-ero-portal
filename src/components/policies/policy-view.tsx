"use client";

import { useCallback, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { ChevronRightIcon, DownloadIcon, EyeIcon, UploadIcon } from "@/components/icons";
import { cn, formatFileSize } from "@/lib/utils";
import { POLICY_CATEGORIES, REVIEW_CYCLE_LABEL } from "@/lib/constants";
import {
  addPolicyVersion,
  approvePolicyVersion,
  getSignedUrlForPolicy,
  recordPolicyReview,
  setPolicyStatus,
  updatePolicyDetails,
} from "@/lib/actions/policies";
import { CYCLE_YEARS, addYears, approvalOf, longDate, nzDateTime, reviewOf, type PolicyRow, type PolicyVersionView } from "@/lib/policies/status";
import type { PolicyReviewEntry } from "@/lib/data/policies";
import type { PolicyReviewCycle } from "@/lib/supabase/database.types";

type Props = {
  policy: PolicyRow;
  versions: PolicyVersionView[];
  reviews: PolicyReviewEntry[];
  reviewsReady: boolean;
  lastReviewedByName: string | null;
  canManage: boolean;
  todayNz: string;
  backHref: string;
  hasBackFilter: boolean;
};

/**
 * One policy: the document staff should use first, any draft under review
 * clearly labelled, then review dates, details and history. Approval,
 * reviews and edits are separate actions for authorised management.
 */
export function PolicyView(props: Props) {
  const { policy, versions, reviews, reviewsReady, lastReviewedByName, canManage, todayNz, backHref, hasBackFilter } = props;
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<null | "review" | "edit" | "upload" | "approve" | "archive">(null);
  const close = useCallback(() => setModal(null), []);
  const review = reviewOf(policy.nextReviewDate, todayNz);
  const approval = approvalOf(policy);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <Link href={backHref} className="inline-flex items-center gap-1 self-start text-sm font-medium text-charcoal/70 hover:text-charcoal">
        <ChevronRightIcon className="h-3.5 w-3.5 rotate-180" />
        {hasBackFilter ? "Back to filtered policies" : "Policies"}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight text-charcoal md:text-3xl">{policy.title}</h1>
          <p className="mt-1 text-sm text-charcoal/70">
            {policy.owner ? `Owner: ${policy.owner}` : "No owner recorded"}
            {policy.category && ` · ${policy.category}`}
            {policy.archived && " · Archived"}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setModal("edit")}>
              Edit details
            </button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-charcoal/80" onClick={() => setModal("archive")}>
              {policy.archived ? "Restore" : "Archive"}
            </button>
          </div>
        )}
      </header>

      {notice && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal">
          <p>{notice}</p>
          <button type="button" className="shrink-0 text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <section aria-labelledby="doc-heading" className="card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="doc-heading" className="text-lg font-semibold text-charcoal">
            Document for staff
          </h2>
          <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium text-charcoal", approval.key === "approved" ? "bg-status-readyBg" : approval.key === "awaiting" ? "bg-status-attentionBg" : "bg-charcoal/[0.06]")}>
            {approval.label}
          </span>
        </div>
        {policy.approved ? (
          <VersionCard version={policy.approved} tone="approved" title={`Approved version ${policy.approved.versionNumber}`} />
        ) : (
          <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal">
            No approved version is recorded for this policy{policy.pendingDraft ? " — a draft is waiting to be approved below." : "."}
          </p>
        )}

        {policy.pendingDraft && (
          <div className="mt-4 rounded-xl border border-status-attention/50 bg-status-attentionBg/50 p-3.5">
            <p className="text-sm font-semibold text-charcoal">Draft under review — version {policy.pendingDraft.versionNumber}</p>
            <p className="mt-0.5 text-sm text-charcoal/80">
              Not approved yet.{policy.approved ? " Staff should keep using the approved version above until this is approved." : ""}
            </p>
            <div className="mt-3">
              <VersionCard version={policy.pendingDraft} tone="draft" title={`Draft version ${policy.pendingDraft.versionNumber}`} />
            </div>
            {canManage && (
              <button type="button" className="btn-primary mt-3" onClick={() => setModal("approve")}>
                Approve version {policy.pendingDraft.versionNumber}
              </button>
            )}
          </div>
        )}

        {canManage && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-charcoal/10 pt-4">
            <button type="button" className="btn-secondary" onClick={() => setModal("upload")}>
              <UploadIcon className="h-4 w-4" />
              Upload new version
            </button>
            <span className="text-sm text-charcoal/70">Uploads are saved as drafts and don’t replace the approved version until approved.</span>
          </div>
        )}
      </section>

      <section aria-labelledby="review-heading" className="card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="review-heading" className="text-lg font-semibold text-charcoal">
            Review
          </h2>
          {canManage && reviewsReady && (
            <button type="button" className="btn-primary" onClick={() => setModal("review")}>
              Record a review
            </button>
          )}
        </div>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Last reviewed</dt>
            <dd className="mt-1 text-charcoal">
              {policy.lastReviewedAt ? longDate(policy.lastReviewedAt) : <span className="text-charcoal/60">Not recorded</span>}
              {policy.lastReviewedAt && lastReviewedByName && <span className="block text-charcoal/60">by {lastReviewedByName}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Next review</dt>
            <dd className="mt-1 text-charcoal">
              {policy.nextReviewDate ? longDate(policy.nextReviewDate) : <span className="text-charcoal/60">No review date</span>}
              {review.key !== "none" && review.key !== "scheduled" && (
                <span className={cn("ml-0 mt-1 block w-fit rounded-md px-1.5 py-0.5 text-xs", review.key === "overdue" ? "bg-status-actionBg font-medium" : "bg-status-attentionBg")}>
                  {review.key === "overdue" ? "Overdue" : review.label}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Review cycle</dt>
            <dd className="mt-1 text-charcoal">{policy.reviewCycle ? REVIEW_CYCLE_LABEL[policy.reviewCycle] : <span className="text-charcoal/60">Not set</span>}</dd>
          </div>
        </dl>
        {!reviewsReady && canManage && (
          <p className="mt-3 rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
            Recording reviews needs database update 0069 to be run in Supabase. Until then, the next review date can be changed in Edit details.
          </p>
        )}
      </section>

      {policy.description && (
        <section aria-labelledby="about-heading" className="card p-4 sm:p-5">
          <h2 id="about-heading" className="mb-2 text-lg font-semibold text-charcoal">
            About this policy
          </h2>
          <p className="whitespace-pre-line text-sm text-charcoal">{policy.description}</p>
        </section>
      )}

      <section aria-labelledby="history-heading" className="card p-4 sm:p-5">
        <h2 id="history-heading" className="mb-3 text-lg font-semibold text-charcoal">
          History
        </h2>
        <h3 className="text-sm font-semibold text-charcoal">Reviews</h3>
        {reviews.length === 0 ? (
          <p className="mt-1 text-sm text-charcoal/70">{reviewsReady ? "No reviews recorded yet." : "Review records start once database update 0069 is run."}</p>
        ) : (
          <ol className="mt-2 divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {reviews.map((r) => (
              <li key={r.id} className="px-3.5 py-2.5 text-sm">
                <p className="font-medium text-charcoal">
                  Reviewed {longDate(r.reviewedOn)}
                  {r.reviewedByName && <span className="font-normal text-charcoal/70"> by {r.reviewedByName}</span>}
                </p>
                <p className="text-charcoal/70">
                  {r.reviewedVersionNumber ? `Approved version ${r.reviewedVersionNumber} at the time` : "No approved version at the time"}
                  {" · "}
                  {r.nextReviewDate ? `next review set for ${longDate(r.nextReviewDate)}` : "no next review date set"}
                </p>
                {r.notes && <p className="mt-1 whitespace-pre-line text-charcoal">{r.notes}</p>}
              </li>
            ))}
          </ol>
        )}

        <h3 className="mt-5 text-sm font-semibold text-charcoal">Versions</h3>
        {versions.length === 0 ? (
          <p className="mt-1 text-sm text-charcoal/70">No documents uploaded yet.</p>
        ) : (
          <ol className="mt-2 divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {versions.map((v) => {
              const isCurrent = v.id === policy.approved?.id;
              const label = isCurrent ? "Approved · current" : v.status === "approved" ? "Approved · replaced" : v.id === policy.pendingDraft?.id ? "Draft · awaiting approval" : "Draft · not approved";
              return (
                <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-charcoal">
                      Version {v.versionNumber}{" "}
                      <span className={cn("ml-1 rounded-md px-1.5 py-0.5 text-xs font-normal", isCurrent ? "bg-status-readyBg" : v.id === policy.pendingDraft?.id ? "bg-status-attentionBg" : "bg-charcoal/[0.06]")}>{label}</span>
                    </p>
                    <p className="truncate text-charcoal/70">
                      {v.originalFilename} · uploaded {nzDateTime(v.createdAt)}
                      {v.createdByName && ` by ${v.createdByName}`}
                    </p>
                    {v.changeSummary && <p className="text-charcoal">{v.changeSummary}</p>}
                    {v.status === "approved" && v.approvedAt && (
                      <p className="text-charcoal/70">
                        Approved {nzDateTime(v.approvedAt)}
                        {v.approvedByName && ` by ${v.approvedByName}`}
                      </p>
                    )}
                  </div>
                  <FileButtons version={v} compact />
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {modal === "review" && (
        <RecordReviewModal
          policy={policy}
          todayNz={todayNz}
          onClose={close}
          onSaved={(next) => {
            close();
            setNotice(`Review recorded. ${next ? `Next review: ${longDate(next)}.` : "No next review date set."} The approved document hasn’t changed.`);
            router.refresh();
          }}
        />
      )}
      {modal === "edit" && (
        <EditDetailsModal
          policy={policy}
          ownerSupported={reviewsReady}
          onClose={close}
          onSaved={() => {
            close();
            setNotice("Details saved. Saving details doesn’t approve a document or record a review.");
            router.refresh();
          }}
        />
      )}
      {modal === "upload" && (
        <UploadVersionModal
          policyId={policy.id}
          onClose={close}
          onSaved={(n) => {
            close();
            setNotice(`Version ${n} uploaded as a draft. ${policy.approved ? `Staff still see approved version ${policy.approved.versionNumber} until it’s approved.` : "It isn’t approved yet."}`);
            router.refresh();
          }}
        />
      )}
      {modal === "approve" && policy.pendingDraft && (
        <ConfirmModal
          title={`Approve version ${policy.pendingDraft.versionNumber}?`}
          body={
            policy.approved
              ? `Version ${policy.pendingDraft.versionNumber} becomes the document staff use, replacing version ${policy.approved.versionNumber} (which stays in the history). This doesn’t record a review.`
              : `Version ${policy.pendingDraft.versionNumber} becomes the document staff use. This doesn’t record a review.`
          }
          confirmLabel="Approve"
          onClose={close}
          run={() => approvePolicyVersion(policy.id, policy.pendingDraft!.id)}
          onDone={() => {
            close();
            setNotice(`Version ${policy.pendingDraft!.versionNumber} approved and now the document for staff.`);
            router.refresh();
          }}
        />
      )}
      {modal === "archive" && (
        <ConfirmModal
          title={policy.archived ? "Restore this policy?" : "Archive this policy?"}
          body={policy.archived ? "It goes back on the policy register." : "It leaves the policy register but its documents and history are kept, and you can restore it."}
          confirmLabel={policy.archived ? "Restore" : "Archive"}
          onClose={close}
          run={() => setPolicyStatus(policy.id, policy.archived ? "active" : "archived")}
          onDone={() => {
            close();
            setNotice(policy.archived ? "Policy restored." : "Policy archived.");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function FileButtons({ version, compact = false }: { version: PolicyVersionView; compact?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  async function open(download: boolean) {
    setError(null);
    const url = await getSignedUrlForPolicy(version.storagePath, download);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    else setError("The file couldn’t be opened. Try again.");
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex gap-2">
        <button type="button" className={compact ? "rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" : "btn-secondary"} aria-label={`Open version ${version.versionNumber}`} onClick={() => open(false)}>
          <EyeIcon className="h-4 w-4" />
          {!compact && "Open"}
        </button>
        <button type="button" className={compact ? "rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" : "btn-secondary"} aria-label={`Download version ${version.versionNumber}`} onClick={() => open(true)}>
          <DownloadIcon className="h-4 w-4" />
          {!compact && "Download"}
        </button>
      </div>
      {error && <p className="text-xs font-medium text-status-action">{error}</p>}
    </div>
  );
}

function VersionCard({ version, tone, title }: { version: PolicyVersionView; tone: "approved" | "draft"; title: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5", tone === "approved" ? "border-status-ready/40 bg-status-readyBg/40" : "border-charcoal/10 bg-white")}>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-charcoal">{title}</p>
        <p className="truncate text-sm text-charcoal/70">
          {version.originalFilename} · {formatFileSize(version.fileSizeBytes)}
        </p>
        <p className="text-xs text-charcoal/60">
          {tone === "approved" && version.approvedAt
            ? `Approved ${nzDateTime(version.approvedAt)}${version.approvedByName ? ` by ${version.approvedByName}` : ""}`
            : `Uploaded ${nzDateTime(version.createdAt)}${version.createdByName ? ` by ${version.createdByName}` : ""}`}
        </p>
        {version.changeSummary && <p className="mt-1 text-sm text-charcoal">{version.changeSummary}</p>}
      </div>
      <FileButtons version={version} />
    </div>
  );
}

function ModalError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
      {message}
    </p>
  );
}

function ConfirmModal({
  title,
  body,
  confirmLabel,
  onClose,
  run,
  onDone,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onClose: () => void;
  run: () => Promise<{ success: true } | { success: false; error: string }>;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={title}>
      <div className="flex flex-col gap-4 text-sm text-charcoal">
        <p>{body}</p>
        <ModalError message={error} />
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const res = await run();
                if (!res.success) setError(res.error);
                else onDone();
              } catch {
                setError("Something went wrong. Check your connection and try again.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RecordReviewModal({ policy, todayNz, onClose, onSaved }: { policy: PolicyRow; todayNz: string; onClose: () => void; onSaved: (next: string | null) => void }) {
  const uid = useId();
  const [reviewedOn, setReviewedOn] = useState(todayNz);
  const cycleYears = policy.reviewCycle ? CYCLE_YEARS[policy.reviewCycle] : undefined;
  const [next, setNext] = useState(cycleYears ? addYears(todayNz, cycleYears) : "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await recordPolicyReview(policy.id, { reviewedOn, nextReviewDate: next || null, notes });
      if (!res.success) setError(res.error);
      else onSaved(next || null);
    } catch {
      setError("The review couldn’t be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title="Record a review">
      <form onSubmit={save} className="flex flex-col gap-4 text-sm text-charcoal">
        <p>
          {policy.approved ? `Reviewing approved version ${policy.approved.versionNumber}.` : "There’s no approved version — the review is recorded against the policy."} Recording a review doesn’t approve a document or change the
          policy’s wording or review cycle.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-on`} className="mb-1.5 block font-medium">
              Date reviewed
            </label>
            <input id={`${uid}-on`} type="date" className="input" max={todayNz} value={reviewedOn} onChange={(e) => setReviewedOn(e.target.value)} required />
          </div>
          <div>
            <label htmlFor={`${uid}-next`} className="mb-1.5 block font-medium">
              Next review
            </label>
            <input id={`${uid}-next`} type="date" className="input" min={reviewedOn} value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-charcoal/70">Set next review:</span>
          {[1, 2, 3].map((y) => (
            <button
              key={y}
              type="button"
              className={cn("rounded-lg border px-2.5 py-1 text-sm", cycleYears === y ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15 hover:bg-charcoal/5")}
              onClick={() => setNext(addYears(reviewedOn || todayNz, y))}
            >
              +{y} year{y === 1 ? "" : "s"}
            </button>
          ))}
        </div>
        <p className="-mt-2 text-xs text-charcoal/60">
          Review cycle: {policy.reviewCycle ? REVIEW_CYCLE_LABEL[policy.reviewCycle as PolicyReviewCycle] : "not set"}
          {policy.reviewCycle === "biannual" && " — choose the next date yourself."}
          {!next && " Leaving this blank shows the policy as “No review date”."}
        </p>
        <div>
          <label htmlFor={`${uid}-notes`} className="mb-1.5 block font-medium">
            Notes (optional)
          </label>
          <textarea id={`${uid}-notes`} className="input min-h-[80px]" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Read through with the team — no changes needed." />
        </div>
        <ModalError message={error} />
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !reviewedOn}>
            {busy ? "Saving…" : "Record review"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditDetailsModal({ policy, ownerSupported, onClose, onSaved }: { policy: PolicyRow; ownerSupported: boolean; onClose: () => void; onSaved: () => void }) {
  const uid = useId();
  const initial = {
    title: policy.title,
    owner: policy.owner ?? "",
    category: policy.category ?? "",
    description: policy.description ?? "",
    cycle: (policy.reviewCycle ?? "") as PolicyReviewCycle | "",
    next: policy.nextReviewDate ?? "",
  };
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setV((p) => ({ ...p, [k]: e.target.value }));
    setConfirmDiscard(false);
  };
  const requestClose = () => (dirty && !busy ? setConfirmDiscard(true) : onClose());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await updatePolicyDetails(policy.id, {
        title: v.title,
        ...(ownerSupported ? { owner: v.owner } : {}),
        category: v.category || null,
        description: v.description,
        review_cycle: v.cycle || null,
        next_review_date: v.next || null,
      });
      if (!res.success) setError(res.error);
      else onSaved();
    } catch {
      setError("Your changes couldn’t be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = "mb-1.5 block text-sm font-medium text-charcoal";
  return (
    <Modal open onClose={requestClose} title="Edit policy details">
      <form onSubmit={save} className="flex flex-col gap-4">
        <div>
          <label className={label} htmlFor={`${uid}-title`}>
            Title
          </label>
          <input id={`${uid}-title`} className="input" maxLength={200} value={v.title} onChange={set("title")} required />
        </div>
        {ownerSupported && (
          <div>
            <label className={label} htmlFor={`${uid}-owner`}>
              Owner
            </label>
            <input id={`${uid}-owner`} className="input" maxLength={120} value={v.owner} onChange={set("owner")} placeholder="Who looks after this policy" />
          </div>
        )}
        <div>
          <label className={label} htmlFor={`${uid}-cat`}>
            Category
          </label>
          <select id={`${uid}-cat`} className="input" value={v.category} onChange={set("category")}>
            <option value="">Uncategorised</option>
            {[...new Set([...POLICY_CATEGORIES, ...(policy.category ? [policy.category] : [])])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor={`${uid}-desc`}>
            Description
          </label>
          <textarea id={`${uid}-desc`} className="input min-h-[70px]" value={v.description} onChange={set("description")} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor={`${uid}-cycle`}>
              Review cycle
            </label>
            <select id={`${uid}-cycle`} className="input" value={v.cycle} onChange={set("cycle")}>
              <option value="">Not set</option>
              {Object.entries(REVIEW_CYCLE_LABEL).map(([val, l]) => (
                <option key={val} value={val}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor={`${uid}-next`}>
              Next review date
            </label>
            <input id={`${uid}-next`} type="date" className="input" value={v.next} onChange={set("next")} />
          </div>
        </div>
        <p className="text-xs text-charcoal/60">Saving details doesn’t approve a document or record a review.</p>
        <ModalError message={error} />
        {confirmDiscard ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-status-attentionBg px-3.5 py-2.5 text-sm text-charcoal" role="group" aria-label="Unsaved changes">
            <span>You have unsaved changes.</span>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </button>
              <button type="button" className="btn-ghost px-3 py-1.5" onClick={onClose}>
                Discard changes
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-4">
            <span className="text-sm text-charcoal">{dirty ? "Unsaved changes" : ""}</span>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={requestClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy || !dirty}>
                {busy ? "Saving…" : "Save details"}
              </button>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

function UploadVersionModal({ policyId, onClose, onSaved }: { policyId: string; onClose: () => void; onSaved: (versionNumber: number) => void }) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await addPolicyVersion(policyId, new FormData(e.currentTarget));
      if (!res.success) setError(res.error);
      else onSaved(res.versionNumber);
    } catch {
      setError("The file couldn’t be uploaded. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title="Upload new version">
      <form onSubmit={save} className="flex flex-col gap-4 text-sm text-charcoal">
        <p>The new file is saved as a draft. It won’t replace the approved version until someone approves it.</p>
        <div>
          <label htmlFor={`${uid}-file`} className="mb-1.5 block font-medium">
            Document
          </label>
          <input
            id={`${uid}-file`}
            name="file"
            type="file"
            required
            accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
            className="input file:mr-3 file:rounded-lg file:border-0 file:bg-lilac-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-lilac-700"
          />
          <p className="mt-1 text-xs text-charcoal/60">PDF, Word or image. Up to 50MB.</p>
        </div>
        <div>
          <label htmlFor={`${uid}-summary`} className="mb-1.5 block font-medium">
            What changed
          </label>
          <textarea id={`${uid}-summary`} name="change_summary" className="input min-h-[60px]" placeholder="e.g. Updated evacuation procedure" />
        </div>
        <ModalError message={error} />
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Uploading…" : "Upload as draft"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
