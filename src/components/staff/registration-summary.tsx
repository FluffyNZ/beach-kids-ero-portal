import Link from "next/link";
import { StatusPill } from "@/components/ui/status-pill";
import type { RegistrationPanelData } from "@/lib/data/registration";
import {
  STATE_LABEL,
  STATE_TONE,
  awaitingVerification,
  categoryLabel,
  certState,
  currentCertificate,
  longDateNz,
  verifiedBy,
} from "@/lib/registration/rules";

type Ready = Extract<RegistrationPanelData, { state: "ready" }>;

/** The profile Overview's one line on Teaching Council registration (stage 2). Shown once registration records are set up. */
export function RegistrationSummary({ data }: { data: Ready }) {
  const cur = currentCertificate(data.certificates);
  if (!data.registration && !cur) return null;
  const state = certState(cur, data.today);
  const verified = verifiedBy(cur, data.checks);
  const awaiting = awaitingVerification(cur, data.checks);
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-reg-summary>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-charcoal">Teaching Council</h2>
        <Link href={`/staff/${data.staffId}?tab=qualifications#panel-registration`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Registration details</Link>
      </div>
      <p className="mt-1 text-sm text-charcoal" data-reg-summary-line>
        {cur && cur.category !== "not_held" ? categoryLabel(cur.category, cur.categoryOther) : cur ? "No practising certificate held" : "No certificate recorded"}
        {cur?.expiresOn ? ` · ${state === "expired" ? "expired" : "expires"} ${longDateNz(cur.expiresOn)}` : ""}
        {data.registration?.registrationNumber ? ` · registration ${data.registration.registrationNumber}` : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {state !== "not_held" && <StatusPill tone={STATE_TONE[state]}>{STATE_LABEL[state]}</StatusPill>}
        {awaiting && <StatusPill tone="attention">Awaiting verification</StatusPill>}
        {verified && <StatusPill tone="ready">Register checked {longDateNz(verified.checkedOn)}</StatusPill>}
      </div>
    </section>
  );
}
