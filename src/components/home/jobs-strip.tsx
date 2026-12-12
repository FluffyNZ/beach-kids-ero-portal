import Link from "next/link";
import { StatusPill } from "@/components/ui/status-pill";
import type { JobTile } from "@/lib/data/home-desk";

const BAR: Record<JobTile["tone"], string> = {
  ready: "bg-status-ready",
  attention: "bg-status-attention",
  action: "bg-status-action",
  neutral: "bg-charcoal/15",
};

/** This week's jobs: where fees, the roster and leave requests are up to,
 * each with one button to carry on. A job whose records couldn't be read
 * says so rather than looking finished. */
export function JobsStrip({ jobs }: { jobs: JobTile[] }) {
  return (
    <section id="jobs" aria-labelledby="jobs-heading">
      <h2 id="jobs-heading" className="mb-3 text-base font-semibold text-charcoal">
        This week&apos;s jobs
      </h2>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {jobs.map((job) => (
          <li
            key={job.key}
            data-job={job.key}
            data-job-tone={job.failed ? "failed" : job.tone}
            className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-charcoal/10 bg-white"
          >
            <span aria-hidden="true" className={`h-1 w-full ${BAR[job.tone]}`} />
            <div className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/65">
                  {job.title}
                  <span className="font-medium normal-case tracking-normal text-charcoal/60"> · {job.scope}</span>
                </p>
                <p className="mt-1.5 text-lg font-semibold leading-snug text-charcoal" data-job-state>
                  {job.state}
                </p>
                <p className="mt-1 text-sm text-charcoal/70" data-job-detail>
                  {job.detail}
                </p>
              </div>
              {job.chip && (
                <StatusPill tone={job.tone === "ready" ? "attention" : job.tone} className="self-start whitespace-normal">
                  {job.chip}
                </StatusPill>
              )}
              {job.button && (
                <Link href={job.button.href} className="btn-secondary mt-auto self-start px-3.5 py-2 text-sm">
                  {job.button.label}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The same three tiles while they load. */
export function JobsStripLoading() {
  return (
    <section aria-labelledby="jobs-heading-loading" aria-busy="true">
      <h2 id="jobs-heading-loading" className="mb-3 text-base font-semibold text-charcoal">
        This week&apos;s jobs
      </h2>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {["Fees", "Roster", "Leave"].map((title) => (
          <li key={title} className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 pb-5 pt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/65">{title}</p>
            <span className="sr-only">Loading {title.toLowerCase()}…</span>
            <span className="h-5 w-1/2 animate-pulse rounded bg-charcoal/[0.06]" />
            <span className="h-3 w-3/4 animate-pulse rounded bg-charcoal/[0.06]" />
          </li>
        ))}
      </ul>
    </section>
  );
}
