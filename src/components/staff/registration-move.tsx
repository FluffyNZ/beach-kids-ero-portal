"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveAllReady } from "@/lib/actions/registration";
import type { MoveRow } from "@/lib/data/registration";
import { STATE_LABEL, STATE_TONE, categoryLabel, longDateNz } from "@/lib/registration/rules";
import { StatusPill } from "@/components/ui/status-pill";

const GROUPS: Array<{ kind: MoveRow["plan"]["kind"]; title: string; text: string }> = [
  { kind: "ready", title: "Ready to move", text: "Every source agrees. Moving fills in the registration and certificate, linked to the existing document, marked awaiting verification." },
  { kind: "review", title: "Needs review", text: "Sources disagree or something doesn't fit. Nothing is filled in: check the register and enter the right details on their profile." },
  { kind: "missing", title: "Missing", text: "Qualified, but no registration number or certificate expiry anywhere." },
  { kind: "done", title: "Already set up", text: "Registration details are already recorded. Never moved twice." },
];

export function RegistrationMove({ rows }: { rows: MoveRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const ready = rows.filter((r) => r.plan.kind === "ready");
  const levels = rows.filter((r) => r.qualificationLevel && r.plan.kind !== "nothing");
  const awaiting = rows.filter((r) => r.certificate?.source === "records" && r.certificate.awaiting);
  return (
    <div className="flex flex-col gap-5" data-reg-move-page>
      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.plan.kind === g.kind);
        return (
          <section key={g.kind} className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-reg-move-group={g.kind}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-charcoal">{g.title} ({list.length})</h2>
                <p className="text-xs text-charcoal/70">{g.text}</p>
              </div>
              {g.kind === "ready" && ready.length > 0 && (
                <button type="button" className="btn-primary min-h-[40px]" disabled={pending} data-reg-move-all
                  onClick={() => start(async () => {
                    const r = await moveAllReady();
                    setResult(r.ok ? `Moved ${r.moved}.${r.failed.length ? ` Not moved: ${r.failed.map((f) => `${f.name} (${f.error})`).join("; ")}` : ""}` : r.error);
                    router.refresh();
                  })}>
                  {pending ? "Moving…" : `Move these ${ready.length}`}
                </button>
              )}
            </div>
            {g.kind === "ready" && result && <p role="status" className="mt-2 text-sm text-charcoal" data-reg-move-result>{result}</p>}
            {list.length > 0 && (
              <ul className="mt-2 flex flex-col divide-y divide-charcoal/10 text-sm">
                {list.map((r) => (
                  <li key={r.staffId} className="py-2" data-reg-move-row={r.staffId}>
                    <Link href={`/staff/${r.staffId}?tab=qualifications#panel-registration`} className="font-medium text-lilac-700 hover:underline">{r.name}</Link>
                    {r.plan.kind === "ready" && (
                      <span className="text-charcoal/80"> · {[r.plan.registrationNumber, r.plan.registeredName, r.plan.category && categoryLabel(r.plan.category), r.plan.expiry && `expires ${longDateNz(r.plan.expiry)}`, r.plan.documentId ? "document linked" : null].filter(Boolean).join(" · ")}</span>
                    )}
                    {r.plan.kind === "review" && <span className="block text-xs text-charcoal/75">{r.plan.problems.join(" ")}</span>}
                    {r.plan.kind === "missing" && <span className="text-charcoal/75"> · no {r.plan.what.join(", ")}</span>}
                    {r.plan.kind === "done" && r.certificate && <CertLine c={r.certificate} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <section id="awaiting" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-reg-move-group="awaiting">
        <h2 className="text-base font-semibold text-charcoal">Awaiting verification ({awaiting.length})</h2>
        <p className="text-xs text-charcoal/70">Set up, but nobody has recorded a matching Teaching Council register check for the certificate as it stands. Open each profile and use Verify with Teaching Council.</p>
        {awaiting.length > 0 && (
          <ul className="mt-2 flex flex-col divide-y divide-charcoal/10 text-sm">
            {awaiting.map((r) => (
              <li key={r.staffId} className="py-2" data-reg-awaiting-row={r.staffId}>
                <Link href={`/staff/${r.staffId}?tab=qualifications#panel-registration`} className="font-medium text-lilac-700 hover:underline">{r.name}</Link>
                {r.certificate && <CertLine c={r.certificate} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      {levels.length > 0 && (
        <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-reg-move-levels>
          <h2 className="text-base font-semibold text-charcoal">Qualification level only ({levels.length})</h2>
          <p className="text-xs text-charcoal/70">These have a level such as &quot;ECE Level 7&quot; but no title or institution, so no qualification entry is made. Add each one under Teaching qualifications on their profile.</p>
          <ul className="mt-2 text-sm">{levels.map((r) => <li key={r.staffId}><Link href={`/staff/${r.staffId}?tab=qualifications#panel-teaching-qualifications`} className="text-lilac-700 hover:underline">{r.name}</Link> · {r.qualificationLevel}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

function CertLine({ c }: { c: NonNullable<MoveRow["certificate"]> }) {
  return (
    <span className="text-charcoal/80">
      {" · "}{c.label}{c.expiry ? ` · ${c.state === "expired" ? "expired" : "expires"} ${longDateNz(c.expiry)}` : ""}
      {" "}<StatusPill tone={STATE_TONE[c.state]} className="ml-1">{STATE_LABEL[c.state]}</StatusPill>
      {c.awaiting ? <StatusPill tone="attention" className="ml-1">Awaiting verification</StatusPill> : c.verifiedOn ? <StatusPill tone="ready" className="ml-1">Register checked {longDateNz(c.verifiedOn)}</StatusPill> : null}
    </span>
  );
}
