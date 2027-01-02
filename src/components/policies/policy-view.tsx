"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { ChevronRightIcon, DotsIcon, DownloadIcon, EyeIcon, ExternalLinkIcon, UploadIcon } from "@/components/icons";
import { cn, formatFileSize } from "@/lib/utils";
import { replaceUrl } from "@/lib/url-state";
import { POLICY_CATEGORIES, REVIEW_CYCLE_LABEL } from "@/lib/constants";
import { addPolicyVersion, approvePolicyVersion, recordPolicyReview, setPolicyStatus, updatePolicyDetails } from "@/lib/actions/policies";
import { CYCLE_YEARS, addYears, approvalOf, longDate, nzDateTime, reviewOf, type PolicyRow, type PolicyVersionView } from "@/lib/policies/status";
import { READER_TABS, fileKindOf, isReaderTab, policyFileHref, policyHref, roleOf, versionNotice, versionTag, type ReaderTab, type SelectedVersion } from "@/lib/policies/reader";
import type { PolicyReviewEntry } from "@/lib/data/policies";
import type { PolicyReviewCycle } from "@/lib/supabase/database.types";
import { PolicyReader } from "./reader/policy-reader";
import { PopMenu, type MenuItem } from "./reader/menu";
import { printPolicyFile } from "./reader/print";
import { TeamReviews } from "./team-reviews";
import type { PolicyTeamReview } from "@/lib/staff-update/types";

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
  /** The register view to go back to, as it was in the address (kept on every link inside the policy). */
  backQuery: string;
  /** The version being read: the approved copy, the draft awaiting approval when nothing is approved, or one chosen from the history. */
  selected: SelectedVersion | null;
  initialTab: ReaderTab;
  /** Staff reviews from the monthly update (0167), for Review & history. */
  teamReviews?: PolicyTeamReview[];
};

const PrintIcon = ({ className }: { className?: string }) => (
  <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 9V4h10v5" />
    <path d="M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <path d="M7 14h10v6H7z" />
  </svg>
);

/**
 * One policy. The document itself is the first thing on the page (Read
 * policy); review dates, uploads, approval and the history are under Review
 * & history; the description and the policy's details under Details.
 * Approval, reviews and edits stay separate actions for authorised
 * management, each with its own confirmation. Reading never changes anything.
 */
export function PolicyView(props: Props) {
  const { policy, versions, reviews, reviewsReady, lastReviewedByName, canManage, todayNz, backHref, hasBackFilter, backQuery, selected, initialTab, teamReviews = [] } = props;
  const router = useRouter();
  const params = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<null | "review" | "edit" | "upload" | "approve" | "archive">(null);
  const [tab, setTabState] = useState<ReaderTab>(initialTab);
  const [printNote, setPrintNote] = useState<string | null>(null);
  const close = useCallback(() => setModal(null), []);
  const review = reviewOf(policy.nextReviewDate, todayNz);
  const approval = approvalOf(policy);

  // A link that names a tab (from the history, or Back and Forward) is followed.
  const tabParam = params.get("tab");
  useEffect(() => {
    setTabState(isReaderTab(tabParam) ? tabParam : "read");
  }, [tabParam]);

  const selectedId = selected && !selected.isDefault ? selected.version.id : null;
  function setTab(next: ReaderTab) {
    setTabState(next);
    replaceUrl(policyHref(policy.id, { versionId: selectedId, tab: next, back: backQuery || null }));
  }

  // Coming back to the register returns to the same place in the list.
  function rememberReturn() {
    try {
      sessionStorage.setItem("policies:returning", "1");
    } catch {
      // private browsing: the list simply opens at the top
    }
  }

  const fileHref = selected ? policyFileHref(policy.id, selected.version.id) : null;
  const downloadHref = selected ? policyFileHref(policy.id, selected.version.id, true) : null;
  const kind = selected ? fileKindOf(selected.version) : "other";
  const tag = selected ? versionTag(selected) : null;
  const fallback = policy.approved ?? policy.pendingDraft;

  async function print() {
    if (!fileHref) return;
    setPrintNote(null);
    const res = await printPolicyFile(fileHref, kind === "pdf");
    if (res === "failed") setPrintNote("The document couldn’t be sent to the printer. Try again, or open the original PDF and print from there.");
    else if (res === "expired") setPrintNote("You’ve been signed out. Sign in again to print.");
    else if (res === "opened") setPrintNote("The original has opened in a new tab. Print it from there.");
  }

  const menuItems: MenuItem[] = [
    ...(fileHref ? [{ kind: "link" as const, key: "open", label: kind === "pdf" ? "Open original PDF" : "Open original", href: fileHref, newTab: true, icon: <ExternalLinkIcon className="h-4 w-4" /> }] : []),
    { key: "review-tab", label: "Review & history", onSelect: () => setTab("review") },
    { key: "details-tab", label: "Details", onSelect: () => setTab("details") },
    ...(canManage
      ? [
          { key: "upload", label: "Upload new version", onSelect: () => setModal("upload") },
          ...(reviewsReady ? [{ key: "review", label: "Record a review", onSelect: () => setModal("review") }] : []),
          { key: "edit", label: "Edit details", onSelect: () => setModal("edit") },
          { key: "archive", label: policy.archived ? "Restore policy" : "Archive policy", onSelect: () => setModal("archive") },
        ]
      : []),
  ];

  const versionLink = (v: PolicyVersionView | null, t: ReaderTab = "read") => policyHref(policy.id, { versionId: v && v.id !== fallback?.id ? v.id : null, tab: t, back: backQuery || null });

  return (
    <div className="mx-auto flex w-full max-w-[1176px] flex-col text-charcoal md:px-2.5" data-policy-page data-tab={tab}>
      <Link href={backHref} onClick={rememberReturn} className="mb-4 inline-flex min-h-[32px] items-center gap-1 self-start rounded text-sm font-bold text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600">
        <ChevronRightIcon className="h-3.5 w-3.5 rotate-180" />
        {hasBackFilter ? "Back to filtered policies" : "Policies"}
      </Link>

      <header className="flex flex-col gap-3.5 min-[881px]:flex-row min-[881px]:items-start min-[881px]:justify-between">
        <div className="min-w-0">
          <h1 className="break-words text-[27px] font-bold leading-tight tracking-[-0.03em] text-charcoal min-[1280px]:text-[32px]">{policy.title}</h1>
          <p className="mt-1.5 text-sm text-charcoal/70">
            {policy.owner ? `Owner: ${policy.owner}` : "No owner recorded"}
            {policy.category && <span> · {policy.category}</span>}
            {policy.archived && <span> · Archived</span>}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2" data-policy-actions>
          {fileHref && (
            <button type="button" className="inline-flex h-11 items-center gap-2 rounded-[11px] border border-charcoal/15 bg-white px-4 text-sm font-bold text-charcoal hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600" onClick={print}>
              <PrintIcon className="h-4 w-4" />
              Print
            </button>
          )}
          {downloadHref && (
            <a href={downloadHref} download className="inline-flex h-11 items-center gap-2 rounded-[11px] border border-charcoal bg-charcoal px-4 text-sm font-bold text-white hover:bg-charcoal/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600 focus-visible:ring-offset-2">
              <DownloadIcon className="h-4 w-4" />
              {kind === "pdf" ? "Download PDF" : "Download"}
            </a>
          )}
          <div className={cn(!fileHref && "min-[881px]:ml-0", "ml-auto min-[881px]:ml-0")}>
            <PopMenu
              dataName="more"
              label="More actions"
              button={<DotsIcon className="h-5 w-5" />}
              buttonClassName="grid h-11 w-11 place-items-center rounded-[11px] border border-charcoal/15 bg-white text-charcoal hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600"
              items={menuItems}
            />
          </div>
        </div>
      </header>

      {printNote && (
        <p role="status" className="mt-3 rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
          {printNote}
        </p>
      )}

      <div role="tablist" aria-label="Policy" className="mb-6 mt-6 flex gap-7 overflow-x-auto border-b border-charcoal/10">
        {READER_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`policy-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`policy-panel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const at = READER_TABS.findIndex((x) => x.key === tab);
              const next = READER_TABS[(at + (e.key === "ArrowRight" ? 1 : -1) + READER_TABS.length) % READER_TABS.length].key;
              setTab(next);
              document.getElementById(`policy-tab-${next}`)?.focus();
            }}
            className={cn(
              "-mb-px min-h-[44px] whitespace-nowrap border-b-2 px-0.5 pb-3 pt-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600",
              tab === t.key ? "border-lilac-700 font-bold text-lilac-700" : "border-transparent text-charcoal/70 hover:text-charcoal"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal">
          <p>{notice}</p>
          <button type="button" className="shrink-0 text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* ---------------- Read policy ---------------- */}
      <div role="tabpanel" id="policy-panel-read" aria-labelledby="policy-tab-read" hidden={tab !== "read"}>
        {selected && fileHref && downloadHref && tag ? (
          <>
            <VersionSwitch policy={policy} selected={selected} href={versionLink} />
            <PolicyReader
              key={selected.version.id}
              fileUrl={fileHref}
              downloadUrl={downloadHref}
              kind={kind}
              filename={selected.version.originalFilename}
              tag={tag}
              notice={versionNotice(selected, policy)}
              active={tab === "read"}
            />
          </>
        ) : (
          <section className="rounded-[18px] border border-charcoal/10 bg-white px-6 py-10 sm:px-12" data-policy-empty>
            <h2 className="text-lg font-semibold text-charcoal">No approved document</h2>
            <p className="mt-2 max-w-prose text-sm text-charcoal/80">No document has been uploaded for this policy yet, so there is nothing to read.</p>
            {canManage && (
              <button type="button" className="btn-primary mt-4" onClick={() => setModal("upload")}>
                <UploadIcon className="h-4 w-4" />
                Upload a document
              </button>
            )}
          </section>
        )}
      </div>

      {/* ---------------- Review & history ---------------- */}
      <div role="tabpanel" id="policy-panel-review" aria-labelledby="policy-tab-review" hidden={tab !== "review"} className="flex max-w-4xl flex-col gap-5">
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

        <section aria-labelledby="doc-heading" className="card p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="doc-heading" className="text-lg font-semibold text-charcoal">
              Document for staff
            </h2>
            <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium text-charcoal", approval.key === "approved" ? "bg-status-readyBg" : approval.key === "awaiting" ? "bg-status-attentionBg" : "bg-charcoal/[0.06]")}>{approval.label}</span>
          </div>
          {policy.approved ? (
            <VersionCard policyId={policy.id} version={policy.approved} tone="approved" title={`Approved version ${policy.approved.versionNumber}`} readHref={versionLink(policy.approved)} />
          ) : (
            <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal">
              No approved version is recorded for this policy{policy.pendingDraft ? ". A draft is waiting to be approved below." : "."}
            </p>
          )}

          {policy.pendingDraft && (
            <div className="mt-4 rounded-xl border border-status-attention/50 bg-status-attentionBg/50 p-3.5" data-pending-approval>
              <p className="text-sm font-semibold text-charcoal">Draft awaiting approval: version {policy.pendingDraft.versionNumber}</p>
              <p className="mt-0.5 text-sm text-charcoal/80">
                Not approved yet.{policy.approved ? " Staff should keep using the approved version above until this is approved." : ""}
              </p>
              <div className="mt-3">
                <VersionCard policyId={policy.id} version={policy.pendingDraft} tone="draft" title={`Draft version ${policy.pendingDraft.versionNumber}`} readHref={versionLink(policy.pendingDraft)} />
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

        <TeamReviews items={teamReviews} />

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
            <ol className="mt-2 divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" data-version-list>
              {versions.map((v) => {
                const role = roleOf(policy, v);
                const label = role === "approved" ? "Approved · current" : role === "replaced" ? "Approved · replaced" : role === "draft_pending" ? "Draft · awaiting approval" : "Draft · not approved";
                return (
                  <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5 text-sm" data-version={v.versionNumber}>
                    <div className="min-w-0">
                      <p className="font-medium text-charcoal">
                        Version {v.versionNumber}{" "}
                        <span className={cn("ml-1 rounded-md px-1.5 py-0.5 text-xs font-normal", role === "approved" ? "bg-status-readyBg" : role === "draft_pending" ? "bg-status-attentionBg" : "bg-charcoal/[0.06]")}>{label}</span>
                        {selected?.version.id === v.id && <span className="ml-1.5 text-xs font-normal text-charcoal/60">Open in Read policy</span>}
                      </p>
                      <p className="break-words text-charcoal/70">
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
                    <FileButtons policyId={policy.id} version={v} readHref={versionLink(v)} compact />
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* ---------------- Details ---------------- */}
      <div role="tabpanel" id="policy-panel-details" aria-labelledby="policy-tab-details" hidden={tab !== "details"} className="flex max-w-4xl flex-col gap-5">
        <section aria-labelledby="about-heading" className="card p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="about-heading" className="text-lg font-semibold text-charcoal">
              About this policy
            </h2>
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
          </div>
          {policy.description ? <p className="whitespace-pre-line text-sm text-charcoal">{policy.description}</p> : <p className="text-sm text-charcoal/60">No description recorded.</p>}
          <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-charcoal/10 pt-4 text-sm sm:grid-cols-2">
            <Fact label="Owner">{policy.owner ?? <span className="text-charcoal/60">No owner recorded</span>}</Fact>
            <Fact label="Category">{policy.category ?? <span className="text-charcoal/60">Uncategorised</span>}</Fact>
            <Fact label="Status">
              {approval.label}
              {policy.approved && policy.pendingDraft && " · new draft awaiting approval"}
              {policy.archived && " · archived"}
            </Fact>
            <Fact label="Review">{review.label}</Fact>
          </dl>
        </section>

        {selected && (
          <section aria-labelledby="file-heading" className="card p-4 sm:p-5" data-file-facts>
            <h2 id="file-heading" className="mb-3 text-lg font-semibold text-charcoal">
              The document being read
            </h2>
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <Fact label="Version">{tag?.label}</Fact>
              <Fact label="File">
                <span className="break-words">{selected.version.originalFilename}</span> · {formatFileSize(selected.version.fileSizeBytes)}
              </Fact>
              <Fact label="Uploaded">
                {nzDateTime(selected.version.createdAt)}
                {selected.version.createdByName && ` by ${selected.version.createdByName}`}
              </Fact>
              <Fact label="Approved">
                {selected.version.status === "approved" && selected.version.approvedAt ? (
                  `${nzDateTime(selected.version.approvedAt)}${selected.version.approvedByName ? ` by ${selected.version.approvedByName}` : ""}`
                ) : (
                  <span className="text-charcoal/60">Not approved</span>
                )}
              </Fact>
              {selected.version.changeSummary && <Fact label="What changed">{selected.version.changeSummary}</Fact>}
            </dl>
            <p className="mt-4 border-t border-charcoal/10 pt-3 text-xs text-charcoal/60">“Version” is Earlydesk’s own count of uploads. Any draft or revision label printed inside the document is the document’s own and is shown as written.</p>
          </section>
        )}
      </div>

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
          detail={
            <dl className="rounded-xl border border-charcoal/10 bg-canvas px-3.5 py-3 text-sm" data-approve-exact>
              <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">You are approving</dt>
              <dd className="mt-1 font-semibold text-charcoal">Version {policy.pendingDraft.versionNumber}</dd>
              <dd className="break-words text-charcoal/80">
                {policy.pendingDraft.originalFilename} · {formatFileSize(policy.pendingDraft.fileSizeBytes)}
              </dd>
              <dd className="text-charcoal/70">
                Uploaded {nzDateTime(policy.pendingDraft.createdAt)}
                {policy.pendingDraft.createdByName && ` by ${policy.pendingDraft.createdByName}`}
              </dd>
              <dd className="mt-2">
                <a className="font-medium text-lilac-700 underline underline-offset-4" href={policyFileHref(policy.id, policy.pendingDraft.id)} target="_blank" rel="noopener noreferrer">
                  Open this exact file
                </a>
              </dd>
            </dl>
          }
          confirmLabel={`Approve version ${policy.pendingDraft.versionNumber}`}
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

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">{label}</dt>
      <dd className="mt-1 text-charcoal">{children}</dd>
    </div>
  );
}

/** Says which copy is on screen when it isn't the only one, with the way to the other. Never shown for a plain approved policy. */
function VersionSwitch({ policy, selected, href }: { policy: PolicyRow; selected: SelectedVersion; href: (v: PolicyVersionView | null) => string }) {
  const { role } = selected;
  let text: string | null = null;
  let link: { label: string; to: string } | null = null;
  if (role === "approved" && policy.pendingDraft) {
    text = `A newer draft (version ${policy.pendingDraft.versionNumber}) is awaiting approval. This approved copy is the one staff use.`;
    link = { label: `Read draft version ${policy.pendingDraft.versionNumber}`, to: href(policy.pendingDraft) };
  } else if (role === "draft_pending" && policy.approved) {
    text = `You’re reading a draft that isn’t approved yet. Staff use approved version ${policy.approved.versionNumber}.`;
    link = { label: `Back to approved version ${policy.approved.versionNumber}`, to: href(policy.approved) };
  } else if (role === "draft_pending") {
    text = "This is a draft awaiting approval. No version of this policy has been approved yet.";
  } else if (role === "replaced" || role === "draft_old") {
    const current = policy.approved ?? policy.pendingDraft;
    text = role === "replaced" ? `You’re reading an older copy (version ${selected.version.versionNumber}) that has been replaced.` : `You’re reading an old draft (version ${selected.version.versionNumber}) that was never approved.`;
    if (current) link = { label: policy.approved ? `Back to the current version (${current.versionNumber})` : `Back to the draft awaiting approval (version ${current.versionNumber})`, to: href(current) };
  }
  if (!text) return null;
  return (
    <div role="status" data-version-switch className={cn("mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl px-4 py-3 text-sm text-charcoal", role === "approved" ? "border border-lilac-200 bg-lilac-50" : "border border-status-attention/40 bg-status-attentionBg/60")}>
      <p>{text}</p>
      {link && (
        <Link href={link.to} scroll={false} className="inline-flex min-h-[32px] items-center font-bold text-lilac-700 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600">
          {link.label}
        </Link>
      )}
    </div>
  );
}

function FileButtons({ policyId, version, readHref, compact = false }: { policyId: string; version: PolicyVersionView; readHref: string; compact?: boolean }) {
  const icon = "grid h-11 w-11 place-items-center rounded-lg text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={readHref} className={compact ? "inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600" : "btn-secondary"} aria-label={`Read version ${version.versionNumber} here`}>
        {!compact && <EyeIcon className="h-4 w-4" />}
        Read
      </Link>
      <a href={policyFileHref(policyId, version.id)} target="_blank" rel="noopener noreferrer" className={compact ? icon : "btn-secondary"} aria-label={`Open the original file of version ${version.versionNumber}`}>
        <ExternalLinkIcon className="h-4 w-4" />
        {!compact && "Open original"}
      </a>
      <a href={policyFileHref(policyId, version.id, true)} download className={compact ? icon : "btn-secondary"} aria-label={`Download version ${version.versionNumber}`}>
        <DownloadIcon className="h-4 w-4" />
        {!compact && "Download"}
      </a>
    </div>
  );
}

function VersionCard({ policyId, version, tone, title, readHref }: { policyId: string; version: PolicyVersionView; tone: "approved" | "draft"; title: string; readHref: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5", tone === "approved" ? "border-status-ready/40 bg-status-readyBg/40" : "border-charcoal/10 bg-white")}>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-charcoal">{title}</p>
        <p className="break-words text-sm text-charcoal/70">
          {version.originalFilename} · {formatFileSize(version.fileSizeBytes)}
        </p>
        <p className="text-xs text-charcoal/60">
          {tone === "approved" && version.approvedAt
            ? `Approved ${nzDateTime(version.approvedAt)}${version.approvedByName ? ` by ${version.approvedByName}` : ""}`
            : `Uploaded ${nzDateTime(version.createdAt)}${version.createdByName ? ` by ${version.createdByName}` : ""}`}
        </p>
        {version.changeSummary && <p className="mt-1 text-sm text-charcoal">{version.changeSummary}</p>}
      </div>
      <FileButtons policyId={policyId} version={version} readHref={readHref} />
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
  detail,
  confirmLabel,
  onClose,
  run,
  onDone,
}: {
  title: string;
  body: string;
  /** Extra facts shown under the message, e.g. exactly which file is being approved. */
  detail?: React.ReactNode;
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
        {detail}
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
