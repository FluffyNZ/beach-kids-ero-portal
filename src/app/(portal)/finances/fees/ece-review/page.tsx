import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { RecalculateDraftButton } from "@/components/finances/recalculate-draft-button";
import { getEceReview } from "@/lib/data/fee-agreements";
import { ECE_STATUS_LABEL } from "@/lib/fees/agreement";
import { formatCurrency, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { fmtWeek } from "@/lib/finance-format";

export const metadata = { title: "20 Hours ECE review" };

export const dynamic = "force-dynamic";

// Checklist for moving from the old age-based 20 Hours ECE rule to recorded
// allocations: each child to verify, drafts to recalculate, and issued
// invoices to look over. Nothing here changes an issued invoice, a family
// balance or a funding return.
export default async function EceReviewPage() {
  const week = mondayOfDateString(nzTodayDateString());
  const r = await getEceReview(week);
  const toVerify = r.children.filter((c) => c.status === "to_confirm");
  const checking = r.children.filter((c) => c.status === "needs_checking");
  const verified = r.children.filter((c) => c.status === "verified");

  return (
    <FinancePage title="20 Hours ECE review" description="Check each child's suggested 20 Hours ECE against their signed enrolment agreement or Discover record.">
      {!r.agreementsReady && (
        <p role="alert" className="rounded-xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          This needs the 0089 database update (fee agreements) before allocations can be recorded.
        </p>
      )}

      <section className="flex flex-col gap-2 rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-labelledby="verify-h" data-review-children>
        <h2 id="verify-h" className="text-base font-semibold text-charcoal">
          Children to confirm ({toVerify.length})
        </h2>
        <p className="text-sm text-charcoal/70">
          Their fee is an estimate using 20 Hours ECE suggested from their booked sessions. Their family&apos;s draft is flagged until it&apos;s confirmed — confirm on the child&apos;s Invoices tab. Unaffected families can be invoiced as normal.
        </p>
        {toVerify.length === 0 ? (
          <p className="text-sm text-charcoal">Nobody — every child aged 3+ has a confirmed allocation or a recorded decision.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {toVerify.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm" data-review-child={c.id}>
                <span>
                  <span className="font-medium text-charcoal">{c.name}</span>
                  <span className="text-charcoal/70">
                    {" "}
                    · {c.ageText}
                    {c.familyName ? ` · ${c.familyName}` : ""}
                  </span>
                </span>
                <Link href={`/children/${c.id}?tab=invoices`} className="btn-secondary h-9 px-3">
                  Confirm
                </Link>
              </li>
            ))}
          </ul>
        )}
        {checking.length > 0 && (
          <>
            <h3 className="mt-2 text-sm font-semibold text-charcoal">Other fees that need checking ({checking.length})</h3>
            <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
              {checking.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <span>
                    <span className="font-medium text-charcoal">{c.name}</span>
                    <span className="block text-charcoal/70">{c.problems.join(" ")}</span>
                  </span>
                  <Link href={`/children/${c.id}?tab=bookings`} className="btn-secondary h-9 px-3">
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        {verified.length > 0 && (
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer font-medium text-lilac-700">Already recorded ({verified.length})</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {verified.map((c) => (
                <li key={c.id}>
                  <Link href={`/children/${c.id}?tab=invoices#fee-settings`} className="hover:underline">
                    {c.name}
                  </Link>{" "}
                  — {ECE_STATUS_LABEL[c.eceStatus]}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-labelledby="drafts-h" data-review-drafts>
        <h2 id="drafts-h" className="text-base font-semibold text-charcoal">
          Draft invoices to recalculate ({r.drafts.length})
        </h2>
        <p className="text-sm text-charcoal/70">Drafts on hold, and drafts made before allocations were recorded. Recalculating uses the recorded allocations; a draft stays on hold while any fee in it still needs checking.</p>
        {r.drafts.length === 0 ? (
          <p className="text-sm text-charcoal">None.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {r.drafts.map((i) => (
              <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-sm" data-review-draft={i.number}>
                <span>
                  <Link href={`/finances/invoices?invoice=${i.id}`} className="font-medium text-lilac-700 hover:underline">
                    {i.number}
                  </Link>{" "}
                  · {i.familyName} · {fmtWeek(i.weekStart)} · {formatCurrency(i.total)}
                  {i.hold && <span className="block text-charcoal">On hold: {i.hold}</span>}
                </span>
                <RecalculateDraftButton invoiceId={i.id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-labelledby="issued-h" data-review-issued>
        <h2 id="issued-h" className="text-base font-semibold text-charcoal">
          Issued invoices to review ({r.issued.length})
        </h2>
        <p className="text-sm text-charcoal/70">
          Sent or paid invoices for a child aged 3+ charged by the hour, worked out with the old rule (the full 20 Hours ECE from age). Listed for review only — they, family balances and funding returns are not changed.
        </p>
        {r.issued.length === 0 ? (
          <p className="text-sm text-charcoal">None.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {r.issued.map((i) => (
              <li key={i.id} className="px-3 py-2.5 text-sm">
                <Link href={`/finances/invoices?invoice=${i.id}`} className="font-medium text-lilac-700 hover:underline">
                  {i.number}
                </Link>{" "}
                · {i.familyName} · {fmtWeek(i.weekStart)} · {i.status} · {formatCurrency(i.total)}
                <span className="block text-charcoal/70">{i.children.map((c) => `${c.name} ${formatCurrency(c.feeTotal)}`).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </FinancePage>
  );
}
