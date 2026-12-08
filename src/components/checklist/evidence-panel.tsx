"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UploadEvidenceModal } from "@/components/evidence/upload-modal";
import { LinkEvidenceModal } from "@/components/evidence/link-modal";
import { EvidenceDetailModal } from "@/components/evidence/evidence-detail-modal";
import { StatusBadge } from "@/components/status-badge";
import { UploadIcon, LinkIcon, EyeIcon, DownloadIcon, TrashIcon, LibraryIcon } from "@/components/icons";
import { removeEvidenceLink, getSignedUrlForEvidence } from "@/lib/actions/evidence";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { formatFileSize } from "@/lib/utils";
import type { EvidenceItem } from "@/lib/types";

/**
 * Files linked to this criterion. Uploading or linking a file never changes
 * the criterion's evidence status or assessment — the notice after an
 * upload says so, and the status is set separately above.
 */
export function EvidencePanel({
  criterionId,
  criterionCode,
  linkedEvidence,
  libraryEvidence,
  evidenceStatusLabel,
}: {
  criterionId: string;
  criterionCode: string;
  linkedEvidence: EvidenceItem[];
  libraryEvidence: EvidenceItem[];
  evidenceStatusLabel: string;
}) {
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [selected, setSelected] = useState<EvidenceItem | null>(null);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [confirmUnlink, setConfirmUnlink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const linkedIds = new Set(linkedEvidence.map((e) => e.id));

  // Once the evidence status is changed, a reminder about the old status is out of date.
  useEffect(() => {
    setNotice(null);
  }, [evidenceStatusLabel]);

  // Photos linked to this criterion are worth seeing right on the page —
  // fetch a signed thumbnail URL for each image up front.
  useEffect(() => {
    let cancelled = false;
    const imageItems = linkedEvidence.filter((e) => e.mime_type?.startsWith("image/"));
    if (imageItems.length === 0) return;
    Promise.all(imageItems.map(async (e) => [e.id, await getSignedUrlForEvidence(e.storage_path, false)] as const)).then((pairs) => {
      if (cancelled) return;
      setPreviewUrls((prev) => {
        const next = { ...prev };
        for (const [id, url] of pairs) if (url) next[id] = url;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [linkedEvidence]);

  async function openInNewTab(storagePath: string, download: boolean) {
    const url = await getSignedUrlForEvidence(storagePath, download);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  async function unlink(linkId: string, title: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await removeEvidenceLink(linkId, criterionCode);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setNotice(`“${title}” is no longer linked to ${criterionCode}. It’s still in the Evidence Library.`);
      setConfirmUnlink(null);
      router.refresh();
    } catch {
      setError("The file couldn’t be unlinked. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const statusReminder = `The evidence status is still recorded as ${evidenceStatusLabel} — change it above if this covers the requirement.`;

  return (
    <div className="flex flex-col gap-3">
      {criterionCode === "HS8" && (
        <div className="rounded-xl border border-lilac-200 bg-lilac-50 p-3.5 text-sm text-charcoal">
          <p className="mb-2">
            Log emergency drills as structured records instead of uploading a plain file — each one can be printed and filed here automatically.
          </p>
          <Link href="/emergency-drills" className="btn-secondary">
            Open Emergency Drill Register
          </Link>
        </div>
      )}

      {notice && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
          <p>{notice}</p>
          <button type="button" className="shrink-0 text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}

      {linkedEvidence.length === 0 ? (
        <p className="text-sm text-charcoal/70">No files linked to this criterion yet.</p>
      ) : (
        <ul aria-label="Linked evidence" className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
          {linkedEvidence.map((e) => {
            const alert = getDeadlineAlert(e.review_date, e.expiry_date);
            const linkId = e.linked_criteria.find((l) => l.criterion_id === criterionId)?.link_id;
            const isImage = e.mime_type?.startsWith("image/") ?? false;
            const previewUrl = previewUrls[e.id];
            return (
              <li key={e.id} className="px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <button type="button" onClick={() => setSelected(e)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-charcoal/10 bg-charcoal/[0.03]">
                      {isImage && previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={previewUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <LibraryIcon className="h-5 w-5 text-charcoal/40" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-charcoal">{e.title}</span>
                      <span className="block truncate text-xs text-charcoal/60">
                        {e.category ?? "Uncategorised"} · {formatFileSize(e.file_size_bytes)}
                      </span>
                      {alert && (
                        <StatusBadge tone={alert.tone} className="mt-1">
                          {alert.label}
                        </StatusBadge>
                      )}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" aria-label={`View ${e.title}`} onClick={() => setSelected(e)}>
                      <EyeIcon className="h-4 w-4" />
                    </button>
                    <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" aria-label={`Download ${e.title}`} onClick={() => openInNewTab(e.storage_path, true)}>
                      <DownloadIcon className="h-4 w-4" />
                    </button>
                    {linkId && (
                      <button
                        type="button"
                        className="rounded-lg p-2 text-charcoal/60 hover:bg-status-actionBg hover:text-status-action"
                        aria-label={`Unlink ${e.title}`}
                        onClick={() => setConfirmUnlink(linkId)}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {linkId && confirmUnlink === linkId && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-charcoal/[0.03] px-3 py-2 text-sm" role="group" aria-label="Confirm unlink">
                    <span className="mr-auto text-charcoal">Unlink from {criterionCode}? The file stays in the Evidence Library.</span>
                    <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setConfirmUnlink(null)} disabled={busy}>
                      Keep
                    </button>
                    <button type="button" className="btn-danger px-3 py-1.5" onClick={() => unlink(linkId, e.title)} disabled={busy}>
                      {busy ? "Unlinking…" : "Unlink"}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" onClick={() => setUploadOpen(true)}>
          <UploadIcon className="h-4 w-4" />
          Upload evidence
        </button>
        <button type="button" className="btn-secondary" onClick={() => setLinkOpen(true)}>
          <LinkIcon className="h-4 w-4" />
          Link existing evidence
        </button>
      </div>

      <UploadEvidenceModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        criterionId={criterionId}
        criterionCode={criterionCode}
        onUploaded={() => {
          setNotice(`Uploaded and linked to ${criterionCode}. ${statusReminder}`);
          router.refresh();
        }}
      />
      <LinkEvidenceModal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        criterionId={criterionId}
        criterionCode={criterionCode}
        libraryEvidence={libraryEvidence}
        alreadyLinkedIds={linkedIds}
        onLinked={() => {
          setNotice(`Linked to ${criterionCode}. ${statusReminder}`);
          router.refresh();
        }}
      />
      <EvidenceDetailModal evidence={selected} open={selected !== null} onClose={() => setSelected(null)} />
    </div>
  );
}
