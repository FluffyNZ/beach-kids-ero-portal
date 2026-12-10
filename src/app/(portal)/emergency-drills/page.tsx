import Link from "next/link";
import { getDrillRegister } from "@/lib/data/emergency-drills";
import { StatusPill } from "@/components/ui/status-pill";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Breadcrumb } from "@/components/health-safety/hs-ui";
import { PlusIcon, ChevronRightIcon } from "@/components/icons";
import { EMERGENCY_DRILL_TYPE_LABEL } from "@/lib/constants";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Emergency drill register" };

export const dynamic = "force-dynamic";

export default async function EmergencyDrillsPage() {
  const register = await getDrillRegister();
  const drills = register.ok ? register.drills : [];
  const nextDue = register.ok ? { lastDrillDate: register.lastDrillDate, nextDueDate: register.nextDueDate } : null;
  const dueAlert = nextDue ? getDeadlineAlert(nextDue.nextDueDate, null) : null;
  const canLog = register.ok || register.error.kind !== "not_set_up";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Breadcrumb items={[{ href: "/checklist/HS8", label: "HS8 — Emergency Drills" }, { label: "Emergency Drill Register" }]} />

      <PageHeader
        title="Emergency Drill Register"
        description="A running record of every drill carried out, kept every 3 months. Each one can be printed and filed as evidence against HS8."
        actions={
          canLog ? (
            <Link href="/emergency-drills/new" className="btn-primary">
              <PlusIcon className="h-4 w-4" />
              Log a drill
            </Link>
          ) : undefined
        }
      />

      {/* A failed load is shown as an error, never as an empty register. */}
      {!register.ok && (
        <div role="alert" data-drills-state="error" className="card flex flex-col gap-1 border-status-action/40 bg-status-actionBg p-5">
          <h2 className="text-sm font-semibold text-charcoal">{register.error.message}</h2>
          <p className="text-sm text-charcoal">
            {register.error.kind === "not_set_up"
              ? "Drills can't be logged or listed until the database update for drill records has been applied. When the next drill is due is unknown until then."
              : "When the next drill is due is unknown right now. Refresh the page to try again."}
          </p>
        </div>
      )}

      {nextDue && (
        <section aria-labelledby="next-due" className="card flex flex-col gap-1.5 p-4 sm:p-5">
          <h2 id="next-due" className="text-base font-semibold text-charcoal">
            Next drill due
          </h2>
          {nextDue.lastDrillDate ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-charcoal/80">
                Last drill {formatDate(nextDue.lastDrillDate)} · next due {formatDate(nextDue.nextDueDate)}
              </p>
              {dueAlert && <StatusPill tone={dueAlert.tone}>{dueAlert.label}</StatusPill>}
            </div>
          ) : (
            <p className="text-sm text-charcoal/80">No drills logged yet — one is due now.</p>
          )}
        </section>
      )}

      {register.ok && (
        <section aria-labelledby="drill-history" className="flex flex-col gap-2.5">
          <h2 id="drill-history" className="text-lg font-semibold text-charcoal">
            Drill history
            {drills.length > 0 && <span className="ml-2 text-sm font-normal text-charcoal/70">{drills.length} logged</span>}
          </h2>
          {drills.length === 0 ? (
            <div className="card" data-drills-state="empty">
              <EmptyState title="No drills logged yet" description="Use Log a drill after your next one to start the register." />
            </div>
          ) : (
            <ul aria-label="Drills" className="card divide-y divide-charcoal/10 overflow-hidden">
              {drills.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/emergency-drills/${d.id}`}
                    className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-charcoal">
                        {EMERGENCY_DRILL_TYPE_LABEL[d.drill_type]} — {formatDate(d.drill_date)}
                      </span>
                      <span className="mt-0.5 block text-sm text-charcoal/70">
                        {d.conducted_by ? `Conducted by ${d.conducted_by}` : "Conducted by —"}
                      </span>
                      <span className="mt-1.5 flex">
                        <StatusPill tone={d.evidence_id ? "ready" : "attention"}>
                          {d.evidence_id ? "Filed as evidence" : "Not yet filed"}
                        </StatusPill>
                      </span>
                    </span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
