import Link from "next/link";
import type { PpTeacher } from "@/lib/data/pay-parity";
import type { PayParityAlert } from "@/lib/pay-parity/alerts";
import type { StoredLetter } from "@/lib/data/pay-parity-letter";
import { fmtPayDate } from "@/lib/payroll/format";
import { StatusPill } from "@/components/ui/status-pill";
import { CertificateNote } from "@/components/staff/pay-parity-certificate";

// Staff profile → Qualifications → Pay parity (admin only). A read-only
// summary; changes are made on Staff → Pay parity.

const hrs = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-NZ", { maximumFractionDigits: 2 }));

export function PayParityProfilePanel({ t, alerts, letters = [] }: { t: PpTeacher; alerts: PayParityAlert[]; letters?: StoredLetter[] }) {
  const p = t.progress;
  const b = t.approved;
  const mine = alerts.filter((a) => a.href.endsWith(`open=${t.staffId}`));
  return (
    <section className="card flex flex-col gap-3 p-4 sm:p-5" data-pp-profile>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-charcoal">Pay parity</h3>
          <p className="text-sm text-charcoal/70">Admin only. From approved starting figures and imported Smartly pay history.</p>
        </div>
        <Link href={`/staff/pay-parity?open=${t.staffId}`} className="btn-secondary" data-pp-profile-open>
          Open in Pay parity
        </Link>
      </div>
      {!b || !p ? (
        <p className="text-sm text-charcoal/70" data-pp-profile-none>
          {t.draft ? `A starting figure (Step ${t.draft.step}) is waiting for approval.` : "No approved starting figure yet."}
        </p>
      ) : (
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-charcoal/60">Step</dt>
            <dd className="font-medium" data-pp-profile-step>
              Step {p.step}
              {t.group && <span className="text-charcoal/60"> · {t.group}</span>}
            </dd>
            {b.onStepSince && <dd className="text-xs text-charcoal/60">since {fmtPayDate(b.onStepSince)}</dd>}
            <dd><CertificateNote c={t.certificate} /></dd>
          </div>
          <div>
            <dt className="text-xs text-charcoal/60">Hours towards next step</dt>
            <dd className="font-medium">{p.atMax ? "At the top step" : `${hrs(p.total)} of 2,080`}</dd>
          </div>
          <div>
            <dt className="text-xs text-charcoal/60">To go</dt>
            <dd className="font-medium" data-pp-profile-togo>
              {p.atMax ? "—" : p.hoursReached ? "Reached" : hrs(p.remaining)}
            </dd>
            {p.estimate && <dd className="text-xs text-charcoal/60">estimate {fmtPayDate(p.estimate.date)}</dd>}
          </div>
          <div>
            <dt className="text-xs text-charcoal/60">Pay history to</dt>
            <dd className="font-medium">{fmtPayDate(p.lastPeriodEnd)}</dd>
          </div>
        </dl>
      )}
      {mine.length > 0 && (
        <ul className="flex flex-col gap-1" data-pp-profile-alerts>
          {mine.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <StatusPill tone={a.urgency === "high" ? "action" : "attention"}>{a.kind === "due" ? "Due" : a.kind === "soon" ? "Coming up" : a.kind === "rate" ? "Check pay" : "To do"}</StatusPill>
              <span>
                {a.title}
                {a.when && <span className="text-charcoal/70"> · {a.when}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {t.stepChanges.length > 0 && (
        <div className="text-sm">
          <h4 className="font-medium">Step changes</h4>
          <ul className="mt-1 flex flex-col gap-1">
            {t.stepChanges.map((c) => (
              <li key={c.id}>
                Step {c.fromStep} → {c.toStep} from {fmtPayDate(c.effectiveFrom)}{" "}
                <span className="text-xs text-charcoal/60">(eligible {fmtPayDate(c.eligibleFrom)}; standards {fmtPayDate(c.standardsConfirmedOn)})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {letters.length > 0 && (
        <div className="text-sm" data-pp-letters>
          <h4 className="font-medium">Letters</h4>
          <ul className="mt-1 flex flex-col gap-1">
            {letters.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2" data-pp-letter={l.id}>
                <a href={`/staff/pay-parity/letter/${l.id}`} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  {l.fileName}
                </a>
                <StatusPill tone={l.sentAt ? "ready" : l.approvedAt ? "attention" : "neutral"}>
                  {l.sentAt ? `Sent ${new Date(l.sentAt).toLocaleDateString("en-NZ")}${l.sentTo ? ` to ${l.sentTo}` : ""}` : l.approvedAt ? "Approved, not sent" : "Draft"}
                </StatusPill>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
