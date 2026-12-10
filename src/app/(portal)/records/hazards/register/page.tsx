import Link from "next/link";
import { getHazardRegisterView } from "@/lib/data/health-safety";
import { RISK_LABEL, nzStamp, shortDay, type RiskLevel } from "@/lib/health-safety/dates";
import { hazardDateLabel, statusReviewText, statusReviewWord } from "@/lib/health-safety/hazard-labels";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { Breadcrumb, RiskTag, Tag } from "@/components/health-safety/hs-ui";

export const metadata = { title: "Hazard register" };

export const dynamic = "force-dynamic";

const STATUSES = [
  { key: "open", label: "Open" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
] as const;

export default async function HazardRegisterPage({ searchParams }: { searchParams: { status?: string; risk?: string } }) {
  const status = (STATUSES.find((s) => s.key === searchParams.status)?.key ?? "open") as "open" | "resolved" | "all";
  const risk = (["low", "medium", "high"] as RiskLevel[]).includes(searchParams.risk as RiskLevel) ? (searchParams.risk as RiskLevel) : null;
  const { hazards, counts, schemaReady, today } = await getHazardRegisterView({ status, risk });

  const href = (s: string, r: string | null) => `/records/hazards/register?status=${s}${r ? `&risk=${r}` : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Breadcrumb items={[{ href: "/records", label: "Health & Safety" }, { label: "Hazard register" }]} />
      <PageHeader
        title="Hazard register"
        description="Every hazard found during a room check, who is following it up, and how it was resolved."
        actions={
          <Link href="/records/hazards" className="btn-secondary">
            Daily checks
          </Link>
        }
      />

      <div className="flex flex-col gap-3">
        <nav aria-label="Status" className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <Link
              key={s.key}
              href={href(s.key, risk)}
              aria-current={status === s.key ? "page" : undefined}
              className={cn(
                "inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 text-sm font-medium text-charcoal",
                status === s.key ? "border-charcoal bg-lilac-100" : "border-charcoal/15 bg-white hover:bg-lilac-50"
              )}
            >
              {s.label}
              <span className="tabular-nums text-charcoal/70">{counts[s.key]}</span>
            </Link>
          ))}
        </nav>
        <nav aria-label="Risk" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-charcoal/70">Risk:</span>
          {[null, "high", "medium", "low"].map((r) => (
            <Link
              key={r ?? "any"}
              href={href(status, r)}
              aria-current={risk === r ? "page" : undefined}
              className={cn("underline-offset-4 hover:underline", risk === r ? "font-semibold text-charcoal underline" : "text-lilac-700")}
            >
              {r ? RISK_LABEL[r as RiskLevel].replace(" risk", "") : "Any"}
            </Link>
          ))}
        </nav>
        <p className="text-sm text-charcoal/70">
          Counts are hazard entries. Each entry is one recorded observation and keeps its own row — entries with similar wording
          aren&apos;t combined, because nothing records them as the same hazard.
        </p>
      </div>

      {hazards.length === 0 ? (
        <p className="card px-5 py-4 text-sm text-charcoal">
          {status === "open" ? "No open hazards." : status === "resolved" ? "No resolved hazards yet." : "No hazards have been recorded."}
        </p>
      ) : (
        <ul aria-label="Hazards" className="card divide-y divide-charcoal/10 overflow-hidden">
          {hazards.map((h) => {
            const review = statusReviewWord(h);
            return (
            <li key={h.id} data-hazard-entry={h.id}>
              <Link href={h.href} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-charcoal">{h.description}</span>
                  <span className="mt-0.5 block text-sm text-charcoal/70">
                    {[
                      h.roomName,
                      hazardDateLabel(h, today),
                      schemaReady ? (h.owner ? `Owner: ${h.owner}` : "No owner recorded") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    <Tag tone={h.resolved ? "ready" : "action"}>{h.resolved ? `Resolved${h.resolvedAt ? ` ${nzStamp(h.resolvedAt)}` : ""}` : "Open"}</Tag>
                    <RiskTag risk={h.risk} />
                    {review && <Tag tone="attention">{statusReviewText(review)}</Tag>}
                    {!h.resolved && schemaReady && (h.dueDate ? <Tag tone={h.dueDate < today ? "action" : "neutral"}>{h.dueDate < today ? `Overdue · due ${shortDay(h.dueDate, today)}` : `Due ${shortDay(h.dueDate, today)}`}</Tag> : <Tag>No due date</Tag>)}
                  </span>
                  {h.resolved && h.actionTaken && <span className="mt-1 block break-words text-sm text-charcoal">{h.actionTaken}</span>}
                </span>
                <ChevronRightIcon className="mt-1 h-4 w-4 shrink-0 text-charcoal/40" />
              </Link>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
