import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { StatusPill } from "@/components/ui/status-pill";
import { PrintButton } from "@/components/audit-pack/print-button";
import { getRegistrationRegister } from "@/lib/data/registration";
import { FILTERS, asFilter, filterRows, filterWords, registerCounts } from "@/lib/registration/register";
import { STATE_TONE, longDateNz } from "@/lib/registration/rules";
import { cn } from "@/lib/utils";

export const metadata = { title: "Teaching Council registrations" };
export const dynamic = "force-dynamic";

// Staff → Registrations (Teaching Council registration, stage 3): every current
// staff member who is Qualified or has registration details, with search,
// filters, print, PDF and CSV. Management logins only, like the records.
export default async function RegistrationsPage({ searchParams }: { searchParams: { show?: string; q?: string } }) {
  const data = await getRegistrationRegister();
  const show = asFilter(searchParams.show);
  const q = (searchParams.q ?? "").slice(0, 100);
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (show !== "all") p.set("show", show);
    if (q.trim()) p.set("q", q.trim());
    Object.entries(extra).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 print:max-w-none">
      <PageHeader
        title="Teaching Council registrations"
        description={data.state === "ready" ? `Registration and practising certificates for current staff, as at ${longDateNz(data.today)}.` : undefined}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Link href="/staff/registrations/move" className="btn-secondary" data-regs-move-link>Registration details</Link>
            {data.state === "ready" && (
              <>
                <PrintButton />
                <a href={`/staff/registrations/pdf${qs({})}`} target="_blank" rel="noopener" className="btn-secondary" data-regs-pdf>Download PDF</a>
                <a href={`/staff/registrations/csv${qs({})}`} className="btn-secondary" data-regs-csv>Download CSV</a>
              </>
            )}
          </div>
        }
      />
      {data.state === "not_authorised" && <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-regs-refused>This is only available to manager and admin logins.</p>}
      {data.state === "error" && <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">The registrations couldn&apos;t be loaded. Refresh the page to try again.</p>}
      {data.state === "ready" && (() => {
        const counts = registerCounts(data.rows);
        const rows = filterRows(data.rows, show, q);
        return (
          <div className="flex flex-col gap-5" data-regs>
            {!data.recordsReady && <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-regs-needs-update>Registration records need the latest database update (0140). Until then everything here is read from Qualifications notes.</p>}
            <nav aria-label="Show" className="flex flex-wrap gap-2 print:hidden" data-regs-filters>
              {FILTERS.map((f) => (
                <Link key={f.value} href={`/staff/registrations${qs({ show: f.value === "all" ? "" : f.value })}`} aria-current={show === f.value ? "page" : undefined}
                  className={cn("rounded-full border px-3 py-1.5 text-sm", show === f.value ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:border-charcoal/40")}
                  data-regs-filter={f.value}>
                  {f.label} <span className="tabular-nums opacity-75">{counts[f.value]}</span>
                </Link>
              ))}
            </nav>
            <form method="get" action="/staff/registrations" className="flex flex-wrap items-end gap-2 print:hidden" role="search" data-regs-search>
              {show !== "all" && <input type="hidden" name="show" value={show} />}
              <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-charcoal/80">Search by name, registered name or registration number</span>
                <input type="search" name="q" defaultValue={q} maxLength={100} className="rounded-xl border border-charcoal/15 bg-white px-3 py-2 text-sm" data-regs-q />
              </label>
              <button type="submit" className="btn-secondary min-h-[40px]">Search</button>
              {q && <Link href={`/staff/registrations${show === "all" ? "" : `?show=${show}`}`} className="text-sm text-lilac-700 underline-offset-4 hover:underline">Clear search</Link>}
            </form>
            <p className="hidden text-sm text-charcoal print:block">{filterWords(show, q) ? `Showing: ${filterWords(show, q)}` : "Everyone"} · {rows.length} listed</p>
            <section aria-label="Registrations" className="rounded-2xl border border-charcoal/10 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[56rem] text-sm">
                  <thead>
                    <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
                      <th scope="col" className="px-4 py-2 font-medium">Staff member</th>
                      <th scope="col" className="px-3 py-2 font-medium">Registration</th>
                      <th scope="col" className="px-3 py-2 font-medium">Practising certificate</th>
                      <th scope="col" className="px-3 py-2 font-medium">Expires</th>
                      <th scope="col" className="px-3 py-2 font-medium">Status</th>
                      <th scope="col" className="px-3 py-2 font-medium">Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-6 text-charcoal/70" data-regs-empty>{data.rows.length === 0 ? "Nobody is marked Qualified or has registration details yet." : "Nobody matches."}</td></tr>
                    )}
                    {rows.map((r) => (
                      <tr key={r.staffId} className="border-b border-charcoal/5 align-top last:border-0" data-regs-row={r.staffId} data-regs-state={r.missing ? "missing" : r.state}>
                        <th scope="row" className="px-4 py-2 text-left font-normal">
                          <Link href={`/staff/${r.staffId}?tab=qualifications#panel-registration`} className="font-medium text-charcoal underline-offset-4 hover:underline">{r.name}</Link>
                          {r.registeredName && <span className="block text-xs text-charcoal/70" data-regs-registered-name>Registered as {r.registeredName}</span>}
                          {r.role && <span className="block text-xs text-charcoal/65">{r.role}</span>}
                        </th>
                        <td className="px-3 py-2 tabular-nums">{r.number ?? <span className="text-charcoal/60">—</span>}</td>
                        <td className="px-3 py-2">{r.missing ? <span className="text-charcoal/60">Not recorded</span> : r.certificate}</td>
                        <td className="whitespace-nowrap px-3 py-2">{r.expiry ? longDateNz(r.expiry) : <span className="text-charcoal/60">—</span>}</td>
                        <td className="px-3 py-2">{r.missing ? <StatusPill tone="action">Missing</StatusPill> : <StatusPill tone={STATE_TONE[r.state]}>{r.stateText}</StatusPill>}</td>
                        <td className="px-3 py-2 text-xs text-charcoal/85">
                          {r.verification === "Awaiting verification" ? <StatusPill tone="attention">Awaiting verification</StatusPill> : r.verification}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <p className="text-xs text-charcoal/70">Expiring soon means within 90 days. A certificate only shows as checked once a matching Teaching Council register check has been recorded for it as it now stands; a date on its own never counts. &ldquo;From notes, not checked&rdquo; means the details are still read from Qualifications notes.</p>
          </div>
        );
      })()}
    </div>
  );
}
