"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acknowledgeReview, openGrowthFile } from "@/lib/actions/growth";
import { DocumentIcon } from "@/components/icons";
import { CERTIFICATES, JUDGEMENTS, PARTICIPATION, labelOf, nzDateLong } from "@/lib/growth/constants";

/** The staff member's own copy of an issued statement: open the PDF and acknowledge receipt (agreeing is separate). */
export function StatementCopy({
  review,
  cycleTitle,
  reviewerName,
  ack,
  correctedBy,
}: {
  review: { id: string; statement_version: number; issued_on: string | null; participation: string | null; judgement: string | null; certificate_type: string | null; changes_text: string | null; next_steps: string | null; follow_up_on: string | null; pdf_path: string | null; correction_reason: string | null };
  cycleTitle: string;
  reviewerName: string;
  ack: { acknowledged_at: string; response: string | null } | null;
  correctedBy: boolean;
}) {
  const router = useRouter();
  const [response, setResponse] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <article className="card flex flex-col gap-5 p-5" data-statement-copy>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Annual statement</h1>
        <p className="text-charcoal/65">{cycleTitle} · version {review.statement_version} · issued {nzDateLong(review.issued_on)} by {reviewerName}</p>
      </div>
      {correctedBy && <p className="rounded-xl bg-status-attentionBg px-4 py-2.5 text-sm text-charcoal">A later corrected version has been issued. This one is kept as it was.</p>}
      {review.correction_reason && <p className="rounded-xl bg-charcoal/[0.04] px-4 py-2.5 text-sm text-charcoal">This version corrects the earlier one: {review.correction_reason}</p>}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-lilac-50 p-4"><dt className="text-sm font-semibold text-lilac-700">Participation</dt><dd className="mt-1 font-semibold text-charcoal">{labelOf(PARTICIPATION, review.participation)}</dd></div>
        <div className="rounded-2xl bg-lilac-50 p-4"><dt className="text-sm font-semibold text-lilac-700">Professional judgement</dt><dd className="mt-1 font-semibold text-charcoal">{labelOf(JUDGEMENTS, review.judgement)}</dd></div>
      </dl>
      {review.certificate_type && <p className="text-sm text-charcoal/70">Certificate pathway: {labelOf(CERTIFICATES, review.certificate_type)}</p>}
      {review.changes_text && <div><h2 className="font-semibold text-charcoal">What changed for tamariki</h2><p className="whitespace-pre-line text-charcoal/80">{review.changes_text}</p></div>}
      {review.next_steps && <div><h2 className="font-semibold text-charcoal">Next steps</h2><p className="whitespace-pre-line text-charcoal/80">{review.next_steps}</p></div>}
      {review.follow_up_on && <p className="text-sm text-charcoal/70">To be reviewed by {nzDateLong(review.follow_up_on)}.</p>}
      {review.pdf_path && (
        <button type="button" className="btn-secondary min-h-[48px] self-start" onClick={async () => { const r = await openGrowthFile(review.pdf_path as string); if (!r.ok) return setError(r.error); window.open(r.url, "_blank", "noopener,noreferrer"); }} data-open-statement-pdf>
          <DocumentIcon className="h-5 w-5" /> Open the PDF
        </button>
      )}
      {ack ? (
        <p className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-acknowledged>You acknowledged receipt on {nzDateLong(ack.acknowledged_at.slice(0, 10))}.{ack.response ? " Your response is saved with it." : ""}</p>
      ) : (
        <div className="flex flex-col gap-3 border-t border-charcoal/10 pt-4" data-ack-form>
          <p className="text-sm text-charcoal/75">Acknowledging says you&apos;ve received it. It doesn&apos;t mean you agree — add a response if you&apos;d like it recorded.</p>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-charcoal">Your response <span className="font-normal text-charcoal/55">Optional</span></span>
            <textarea className="input min-h-[90px]" value={response} onChange={(e) => setResponse(e.target.value)} data-ack-response />
          </label>
          {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">{error}</p>}
          <button type="button" className="btn-primary min-h-[48px] self-start" disabled={busy} onClick={async () => { setBusy(true); const r = await acknowledgeReview(review.id, response || null); setBusy(false); if (!r.ok) return setError(r.error); router.refresh(); }} data-acknowledge>
            {busy ? "Saving…" : "Acknowledge receipt"}
          </button>
        </div>
      )}
    </article>
  );
}
