"use client";

import { useState } from "react";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { EyeIcon, DownloadIcon } from "@/components/icons";
import { getSignedUrlForEvidence } from "@/lib/actions/evidence";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { formatDate, formatFileSize } from "@/lib/utils";
import { EvidenceDetailModal } from "./evidence-detail-modal";
import type { EvidenceItem } from "@/lib/types";

/** The library list: each document's title first (wrapping rather than
 * cut off, so long filenames stay readable on a phone), then the criteria
 * it's linked to, then its Preview / Download / Details actions as labelled
 * buttons. Details opens the same editor as before. */
export function EvidenceTable({ evidence, filtered = false }: { evidence: EvidenceItem[]; filtered?: boolean }) {
  const [selected, setSelected] = useState<EvidenceItem | null>(null);

  async function openFile(storagePath: string, download: boolean) {
    const url = await getSignedUrlForEvidence(storagePath, download);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  if (evidence.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title={filtered ? "No evidence matches" : "No evidence uploaded yet"}
          description={filtered ? "Try a different search or category." : "Use Upload evidence to add the first document."}
        />
      </div>
    );
  }

  return (
    <>
      <p className="-mb-3 text-sm text-charcoal/70">
        {evidence.length} document{evidence.length === 1 ? "" : "s"}
      </p>
      <ul aria-label="Evidence" className="card divide-y divide-charcoal/10 overflow-hidden">
        {evidence.map((e) => {
          const alert = getDeadlineAlert(e.review_date, e.expiry_date);
          return (
            <li key={e.id} data-evidence={e.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSelected(e)}
                  className="text-left text-sm font-semibold text-charcoal [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/30"
                >
                  {e.title}
                </button>
                <p className="mt-0.5 text-xs text-charcoal/70 [overflow-wrap:anywhere]">
                  {e.category ?? "Uncategorised"} · {formatFileSize(e.file_size_bytes)} · uploaded {formatDate(e.uploaded_at)}
                  {e.uploaded_by_name ? ` by ${e.uploaded_by_name}` : ""}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {e.linked_criteria.length === 0 ? (
                    <span className="text-xs text-charcoal/70">Not linked to a criterion yet</span>
                  ) : (
                    <>
                      <span className="text-xs text-charcoal/70">Linked to</span>
                      {e.linked_criteria.slice(0, 6).map((l) => (
                        <span key={l.link_id} className="rounded-md bg-lilac-100 px-1.5 py-0.5 text-xs font-medium text-charcoal" title={l.title}>
                          {l.code}
                        </span>
                      ))}
                      {e.linked_criteria.length > 6 && <span className="text-xs text-charcoal/70">+{e.linked_criteria.length - 6} more</span>}
                    </>
                  )}
                  {alert && <StatusPill tone={alert.tone}>{alert.label}</StatusPill>}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2" aria-label={`Actions for ${e.title}`} role="group">
                <button type="button" className="btn-secondary min-h-[40px] px-3 py-1.5" onClick={() => openFile(e.storage_path, false)}>
                  <EyeIcon className="h-4 w-4" />
                  Preview
                </button>
                <button type="button" className="btn-secondary min-h-[40px] px-3 py-1.5" onClick={() => openFile(e.storage_path, true)}>
                  <DownloadIcon className="h-4 w-4" />
                  Download
                </button>
                <button type="button" className="btn-ghost min-h-[40px] px-3 py-1.5" onClick={() => setSelected(e)}>
                  Details
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <EvidenceDetailModal evidence={selected} open={selected !== null} onClose={() => setSelected(null)} />
    </>
  );
}
