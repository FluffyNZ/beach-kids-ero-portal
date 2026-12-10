import { getEvidenceList } from "@/lib/data/evidence";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { EvidenceSearchBar } from "@/components/evidence/search-bar";
import { EvidenceTable } from "@/components/evidence/evidence-table";
import { UploadEvidenceButton } from "@/components/evidence/upload-button";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

export const metadata = { title: "Evidence Library" };

export const dynamic = "force-dynamic";

export default async function EvidenceLibraryPage({
  searchParams,
}: {
  searchParams: { q?: string; category?: string };
}) {
  const evidence = await getEvidenceList({ search: searchParams.q, category: searchParams.category });

  const expired = evidence.filter((e) => (getDeadlineAlert(e.review_date, e.expiry_date)?.days ?? 1) < 0).length;
  const due30 = evidence.filter((e) => {
    const d = getDeadlineAlert(e.review_date, e.expiry_date)?.days;
    return d !== undefined && d >= 0 && d <= 30;
  }).length;
  const due60 = evidence.filter((e) => {
    const d = getDeadlineAlert(e.review_date, e.expiry_date)?.days;
    return d !== undefined && d > 30 && d <= 60;
  }).length;
  const due90 = evidence.filter((e) => {
    const d = getDeadlineAlert(e.review_date, e.expiry_date)?.days;
    return d !== undefined && d > 60 && d <= 90;
  }).length;

  const figures = [
    { label: "Expired", value: expired, dot: "bg-status-action" },
    { label: "Due within 30 days", value: due30, dot: "bg-status-action" },
    { label: "Due in 31–60 days", value: due60, dot: "bg-status-attention" },
    { label: "Due in 61–90 days", value: due90, dot: "bg-status-attention" },
  ];
  const filtered = Boolean(searchParams.q || searchParams.category);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader
        title="Evidence Library"
        description="Uploaded once, linked to as many ERO criteria as needed."
        actions={<UploadEvidenceButton />}
      />

      <section aria-labelledby="evidence-dates" className="card p-4 sm:p-5">
        <h2 id="evidence-dates" className="text-sm font-semibold text-charcoal">
          Review and expiry dates
          {filtered && <span className="font-normal text-charcoal/70"> · in these results</span>}
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          {figures.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-xs text-charcoal/70">
                <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", f.value > 0 ? f.dot : "bg-charcoal/25")} />
                {f.label}
              </dt>
              <dd className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-charcoal">{f.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <EvidenceSearchBar />

      <EvidenceTable evidence={evidence} filtered={filtered} />
    </div>
  );
}
