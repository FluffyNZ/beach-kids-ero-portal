// Pay parity emails for every tracked teacher (stage 4): prepare, continue
// or view each teacher's progress email and step confirmation at any time.
// Admin logins only (the pages check). Nothing here sends anything: each
// email is edited, previewed, approved and scheduled in the email designer.
import Link from "next/link";
import type { PpEmailChoice } from "@/lib/pay-parity/home";

const STATE_TONE: Record<string, string> = {
  draft: "bg-lilac-100 text-lilac-700",
  scheduled: "bg-status-readyBg text-status-ready",
  sent: "bg-sand-200 text-charcoal/70",
};

function Action({ label, action, state, status, note, testId }: { label: string; action: { label: string; href: string } | null; state: string; status: string | null; note: string | null; testId: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" data-pp-email={testId} data-pp-email-state={state}>
      <span className="text-xs font-medium text-charcoal/60">{label}</span>
      {status && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${STATE_TONE[state] ?? "bg-sand-100 text-charcoal/70"}`}>{status}</span>}
      {action ? (
        <Link href={action.href} className={action.label === "Prepare email" ? "btn-primary px-3 py-1 text-xs" : "btn-secondary px-3 py-1 text-xs"}>
          {action.label}
        </Link>
      ) : (
        !status && <span className="text-xs text-charcoal/55">{note ?? "Not available"}</span>
      )}
    </div>
  );
}

export function PayParityEmailList({ choices, show = "both", title = "Pay parity emails" }: { choices: PpEmailChoice[]; show?: "both" | "progress" | "step"; title?: string }) {
  const rows = show === "step" ? choices.filter((c) => c.confirmation) : choices;
  return (
    <section className="card p-0" aria-labelledby="pp-emails-heading" data-pp-email-list>
      <div className="border-b border-charcoal/10 px-5 py-4">
        <h2 id="pp-emails-heading" className="text-base font-semibold text-charcoal">
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-charcoal/60">
          {show === "step"
            ? "A confirmation email, with their step letter attached, for a step you've recorded."
            : "Prepare a progress email whenever you like; Home also reminds you about six weeks before a step. You edit, preview, test, approve and schedule it before anything is sent."}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-charcoal/60">{show === "step" ? "No step changes have been recorded yet." : "No tracked teachers yet."}</p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {rows.map((c) => (
            <li key={c.staffId} className="flex flex-col gap-2 px-5 py-3 md:flex-row md:items-center md:justify-between" data-pp-email-teacher={c.name}>
              <div className="min-w-0">
                <p className="break-words font-medium text-charcoal">{c.name}</p>
                <p className="text-xs text-charcoal/60">{c.detail}</p>
              </div>
              <div className="flex flex-col gap-1.5 md:items-end">
                {show !== "step" && <Action label="Progress email" action={c.progress.action} state={c.progress.state} status={c.progress.status} note={c.progress.note} testId="progress" />}
                {show !== "progress" && c.confirmation && (
                  <Action label={`Step ${c.confirmation.toStep} confirmation`} action={c.confirmation.action} state={c.confirmation.state} status={c.confirmation.status} note={null} testId="step" />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
