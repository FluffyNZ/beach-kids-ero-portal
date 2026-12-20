import Link from "next/link";
import type { PpTeacher } from "@/lib/data/pay-parity";
import type { PayParityAlert } from "@/lib/pay-parity/alerts";
import type { StoredLetter } from "@/lib/data/pay-parity-letter";
import { fmtPayDate } from "@/lib/payroll/format";
import { StatusPill } from "@/components/ui/status-pill";
import { CertificateNote } from "@/components/staff/pay-parity-certificate";

// Staff profile → Employment → Pay & payroll → Pay parity (admin only). A read-only
// summary; changes are made on Staff → Pay parity.

const hrs = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-NZ", { maximumFractionDigits: 2 }));

export function PayParityProfilePanel({ t, alerts, letters = [] }: { t: PpTeacher; alerts: PayParityAlert[]; letters?: StoredLetter[] }) {
  const p = t.progress;
  const b = t.approved;
  const mine = alerts.filter((a) => a.href.endsWith(`open=${t.staffId}`));
  const pct = p && !p.atMax && p.total !== null ? Math.max(0, Math.min(100, (p.total / 2080) * 100)) : p?.atMax ? 100 : 0;
  return (
    <section className="flex flex-col gap-4 rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-5 sm:px-6" data-pp-profile>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-charcoal">Pay parity</h2>
          <p className="text-sm text-charcoal/70">From approved starting figures and imported Smartly pay history.</p>
        </div>
        <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">{b && p ? "Tracking" : "Not started"}</span>
      </div>
      {!b || !p ? (
        <p className="text-sm text-charcoal/70" data-pp-profile-none>
          {t.draft ? `A starting figure (Step ${t.draft.step}) is waiting for approval.` : "No approved starting figure yet."}
        </p>
      ) : (
        <>
          <div className="rounded-2xl bg-lilac-50 px-5 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-2xl font-semibold text-charcoal" data-pp-profile-step>
                Step {p.step}
                {t.group && <span className="text-base font-normal text-charcoal/60"> · {t.group}</span>}
              </p>
              {!p.atMax && <p className="text-sm text-charcoal/70">Next: Step {p.step + 1}</p>}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white" role="img" aria-label={p.atMax ? "At the top step" : `${hrs(p.total)} of 2,080 hours`}>
              <div className="h-full rounded-full bg-lilac-400" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-charcoal">{p.atMax ? "At the top step" : `${hrs(p.total)} of 2,080 hours`}</span>
              <span className="font-semibold text-lilac-700" data-pp-profile-togo>
                {p.atMax ? "—" : p.hoursReached ? "Reached" : `${hrs(p.remaining)} h to go`}
              </span>
            </div>
          </div>
          <dl className="divide-y divide-charcoal/10 border-y border-charcoal/10 text-[0.95rem]">
            {b.onStepSince && (
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-charcoal/70">On this step since</dt>
                <dd className="text-charcoal">{fmtPayDate(b.onStepSince)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-charcoal/70">Hours through</dt>
              <dd className="text-charcoal">{fmtPayDate(p.lastPeriodEnd)}</dd>
            </div>
            {p.estimate && (
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-charcoal/70">Estimated to reach</dt>
                <dd className="text-charcoal">{fmtPayDate(p.estimate.date)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-charcoal/70">Pay history</dt>
              <dd className="text-charcoal">Smartly</dd>
            </div>
          </dl>
          <CertificateNote c={t.certificate} />
        </>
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
      <div className="flex justify-end border-t border-charcoal/10 pt-4">
        <Link href={`/staff/pay-parity?open=${t.staffId}`} className="btn-primary" data-pp-profile-open>
          Open in Pay parity
        </Link>
      </div>
    </section>
  );
}
