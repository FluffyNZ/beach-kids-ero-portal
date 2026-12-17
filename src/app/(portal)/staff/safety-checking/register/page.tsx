import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { getSafetyData } from "@/lib/data/safety-checks";
import { registerRows, registerSummary, shortDate } from "@/lib/safety-checks/register";
import { OVERSEAS_EXISTING_DEADLINE, type SafetyStatus } from "@/lib/safety-checks/status";

export const metadata = { title: "Safety checking register" };
export const dynamic = "force-dynamic";

const TONE: Record<SafetyStatus, PillTone> = { current: "ready", due_soon: "attention", overdue: "action", needs_review: "attention", missing: "action" };

// Staff → Safety checking → Register: every current staff member's safety
// check on one page, for ERO and management, with the same register as a PDF.
// Admin logins only.
export default async function SafetyRegisterPage() {
  const data = await getSafetyData();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Safety checking register"
        description={data.state === "ready" ? `Every current staff member's safety check, as at ${shortDate(data.today)}.` : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/staff/safety-checking" className="btn-secondary">
              Safety checking
            </Link>
            {data.state === "ready" && (
              <a href="/staff/safety-checking/register/pdf" target="_blank" rel="noopener" className="btn-primary" data-register-pdf>
                Download PDF
              </a>
            )}
          </div>
        }
      />
      {data.state === "not_authorised" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-safety-refused>
          Safety checking records are only available to admin logins.
        </p>
      )}
      {data.state === "needs_update" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-safety-needs-update>
          Safety checking needs the latest database update before the register can be shown.
        </p>
      )}
      {data.state === "error" && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          The register couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      )}
      {data.state === "ready" && <Register people={data.people} />}
    </div>
  );
}

function Register({ people }: { people: Parameters<typeof registerRows>[0] }) {
  const rows = registerRows(people);
  const s = registerSummary(people);
  const stats: Array<[string, number]> = [
    ["Current staff", s.total],
    ["Current", s.current],
    ["Due soon", s.dueSoon],
    ["Overdue", s.overdue],
    ["Missing", s.missing],
    ["Needs review", s.review],
  ];
  return (
    <div className="flex flex-col gap-5" data-register>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([label, n]) => (
          <div key={label} className="flex flex-col-reverse rounded-2xl border border-charcoal/10 bg-white px-4 py-3" data-register-stat={label}>
            <dt className="text-sm text-charcoal/80">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums text-charcoal">{n}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 text-sm text-charcoal">
        {s.overseasOutstanding > 0 && (
          <p data-register-overseas>
            {s.overseasOutstanding} core {s.overseasOutstanding === 1 ? "worker's" : "workers'"} overseas convictions not yet considered: required for existing core workers by {shortDate(OVERSEAS_EXISTING_DEADLINE)}.
          </p>
        )}
        <p className="text-charcoal/75">A check is only listed as completed once it has been recorded with its date. An uploaded document alone shows as Needs review.</p>
      </div>
      <section aria-label="Register" className="rounded-2xl border border-charcoal/10 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
                <th scope="col" className="px-4 py-2 font-medium">Staff member</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Last completed</th>
                <th scope="col" className="px-3 py-2 font-medium">Next due</th>
                <th scope="col" className="px-3 py-2 font-medium">Overseas convictions</th>
                <th scope="col" className="px-3 py-2 font-medium">Decision</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-charcoal/70">
                    No current staff.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.staffId} className="border-b border-charcoal/5 align-top last:border-0" data-register-row={r.staffId}>
                  <th scope="row" className="px-4 py-2 text-left font-normal">
                    <Link href={`/staff/${r.staffId}?tab=documents#panel-safety-checking`} className="font-medium text-charcoal underline-offset-4 hover:underline">
                      {r.name}
                    </Link>
                    <span className="block text-xs text-charcoal/65">{[r.role, r.worker].filter(Boolean).join(" · ")}</span>
                  </th>
                  <td className="px-3 py-2">
                    <StatusPill tone={TONE[r.status]}>{r.statusText}</StatusPill>
                    {r.statusNote && <span className="mt-0.5 block text-xs text-charcoal/70">{r.statusNote}</span>}
                  </td>
                  <td className="px-3 py-2">
                    {r.lastCompleted === "—" ? (
                      <span className="text-charcoal/65">None recorded</span>
                    ) : (
                      <>
                        {r.lastCompleted}
                        <span className="block text-xs text-charcoal/65">
                          {r.checkType} · by {r.completedBy}
                        </span>
                        <span className="block text-xs text-charcoal/65">Record: {r.record}</span>
                      </>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{r.nextDue}</td>
                  <td className="px-3 py-2 text-xs text-charcoal/85">{r.overseas}</td>
                  <td className="px-3 py-2 text-xs text-charcoal/85">{r.decision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
