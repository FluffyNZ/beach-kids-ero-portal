import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { getStatementsDue } from "@/lib/data/statements-due";
import { fmtDate } from "@/lib/finance-format";

export const metadata = { title: "Statements due" };
export const dynamic = "force-dynamic";

const EVERY = { weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly" } as const;

// Finance → Statements due: families whose own statement setting says one is due. Each opens the
// usual statement screen with the period filled in, where you check it and send it yourself.
// Nothing is sent from this list, and nothing is sent by itself.
export default async function StatementsDuePage() {
  const due = await getStatementsDue().catch(() => null);
  return (
    <FinancePage title="Statements due" description="Families who've asked for a statement every week, fortnight or month. Check each one and send it yourself; nothing goes automatically.">
      <Link href="/finances/statements" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">← Statements</Link>
      {due === null ? (
        <p role="alert" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-statements-due-failed>The list couldn&apos;t be loaded. Refresh the page.</p>
      ) : due.length === 0 ? (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-statements-due-none>No statements are due. Families set to weekly, fortnightly or monthly statements are all up to date.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10 rounded-2xl border border-charcoal/10 bg-white" data-statements-due>
          {due.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between" data-statement-due={d.id}>
              <div className="min-w-0">
                <p className="text-sm font-medium text-charcoal">{d.name}</p>
                <p className="text-xs text-charcoal/70">
                  {EVERY[d.frequency]} · {fmtDate(d.from)} to {fmtDate(d.to)} · {d.lastSent ? `last sent ${fmtDate(d.lastSent)}` : "none sent yet"}
                  {d.noEmail ? " · no email address on file" : ""}
                </p>
              </div>
              <Link href={`/finances/statements?family=${d.id}&from=${d.from}&to=${d.to}`} className="btn-secondary shrink-0 self-start px-3.5 py-2 text-sm sm:self-center" data-statement-due-open>Check and send</Link>
            </li>
          ))}
        </ul>
      )}
    </FinancePage>
  );
}
