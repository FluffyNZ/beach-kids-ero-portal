"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  applyPayHistory,
  approvePayParityDraft,
  discardPayParityDraft,
  previewPayHistory,
  recordPayParityStep,
  savePayParityDraft,
  savePayParitySettings,
  savePayParityTeacher,
  undoPayHistoryImport,
  type PayPreview,
} from "@/lib/actions/pay-parity";
import type { PayParityView, PpBalance, PpTeacher } from "@/lib/data/pay-parity";
import type { PayParityAlert } from "@/lib/pay-parity/alerts";
import { stepEligibility } from "@/lib/pay-parity/eligibility";
import type { Progress } from "@/lib/pay-parity/progress";
import { FUNDING_LEVEL_LABEL, QUALIFICATION_GROUPS, rateOn, type FundingLevel, type QualificationGroup } from "@/lib/pay-parity/scales";
import { SOURCE_LABEL, SOURCES, type BalanceSource } from "@/lib/pay-parity/balance";
import { fmtHours, fmtPayDate } from "@/lib/payroll/format";
import { CertificateNote } from "@/components/staff/pay-parity-certificate";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";

// Staff → Pay parity. Admin only. Starting figures are checked and approved
// here before the tracker counts anything; pay history comes from Smartly's
// Employee Pay (Detailed) report, previewed before it's imported. Nothing
// here changes anyone's pay, in Earlydesk or Smartly, or sends anything.

const money = (n: number | null) => (n === null ? "—" : `$${n.toFixed(2)}`);
const hrs = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-NZ", { maximumFractionDigits: 2 }));

function Problem({ children, tone = "attention" }: { children: React.ReactNode; tone?: "attention" | "action" | "neutral" }) {
  return <li className={cn("text-xs", tone === "action" ? "text-status-action" : tone === "attention" ? "text-charcoal" : "text-charcoal/70")}>{children}</li>;
}

/** Everything a person should look at for this teacher, worded plainly. */
function flags(t: PpTeacher, view: PayParityView): Array<{ text: string; tone: "attention" | "action" | "neutral" }> {
  const out: Array<{ text: string; tone: "attention" | "action" | "neutral" }> = [];
  if (!t.group) out.push({ text: "Qualification group not set, so the top step isn't known.", tone: "attention" });
  const p = t.progress;
  const current = t.approved ?? t.draft;
  if (t.rateCheck?.below && current) out.push({ text: `Pay rate ${money(t.payRate)} is below the Step ${current.step} minimum of ${money(t.rateCheck.stepMinimum)} an hour. Check Smartly.`, tone: "action" });
  if (t.rateCheck && current && t.rateCheck.rateMeetsStep && t.rateCheck.rateMeetsStep > current.step)
    out.push({ text: `Pay rate ${money(t.payRate)} is at or above the Step ${t.rateCheck.rateMeetsStep} minimum — paid above their step (that's fine; it doesn't change the step).`, tone: "neutral" });
  if (p?.hoursReached) {
    const next = p.step + 1;
    out.push({
      text: `Hours for Step ${next} reached in the pay period ending ${fmtPayDate(p.reachedInPeriodEnding)}. Confirm the Teaching Council standards assessment before any change. Nothing changes automatically.`,
      tone: "action",
    });
    const nextMin = rateOn(view.rates, view.settings.fundingLevel, next, view.today);
    if (nextMin && t.payRate !== null && t.payRate + 0.005 < nextMin.hourly && p.reachedInPeriodEnding && p.reachedInPeriodEnding < view.today)
      out.push({ text: `Possible backpay review: the Step ${next} minimum is ${money(nextMin.hourly)} an hour, and the hours were reached on ${fmtPayDate(p.reachedInPeriodEnding)}.`, tone: "attention" });
  }
  for (const n of p?.notes ?? []) out.push({ text: n, tone: "attention" });
  if (t.status !== "active") out.push({ text: "No longer an active staff member.", tone: "neutral" });
  return out;
}

function ProgressCells({ p, b }: { p: Progress | null; b: PpBalance | null }) {
  if (!b || !p) return <td className="px-3 py-2 text-charcoal/60" colSpan={4}>No approved starting figure yet</td>;
  return (
    <>
      <td className="px-3 py-2">
        {hrs(p.hoursAtStart)} <span className="block text-xs text-charcoal/60">as at {fmtPayDate(b.asAt)}</span>
      </td>
      <td className="px-3 py-2" data-pp-since>
        {hrs(p.hoursSince)}
        {p.lastPeriodEnd && <span className="block text-xs text-charcoal/60">to {fmtPayDate(p.lastPeriodEnd)}</span>}
      </td>
      <td className="px-3 py-2 font-medium" data-pp-total>
        {p.atMax ? "—" : hrs(p.total)}
      </td>
      <td className="px-3 py-2" data-pp-remaining>
        {p.atMax ? "At top step" : p.hoursReached ? "Reached" : hrs(p.remaining)}
        {p.estimate && <span className="block text-xs text-charcoal/60">estimate {fmtPayDate(p.estimate.date)}</span>}
      </td>
    </>
  );
}

function TeacherEditor({ t, onDone, stepChangesReady, today }: { t: PpTeacher; onDone: () => void; stepChangesReady: boolean; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<QualificationGroup | "">(t.group ?? "");
  const [tracked, setTracked] = useState(t.tracked);
  const [notes, setNotes] = useState(t.notes ?? "");
  const base = t.draft ?? t.approved;
  const [step, setStep] = useState(String(base?.step ?? ""));
  const [since, setSince] = useState(base?.onStepSince ?? "");
  const [hours, setHours] = useState(base ? String(base.hoursTowardsNext) : "");
  const [asAt, setAsAt] = useState(base?.asAt ?? "");
  const [partWeek, setPartWeek] = useState(base?.countPartWeek ?? false);
  const [source, setSource] = useState<BalanceSource>(base && base.source !== "step_change" ? base.source : base ? "manual" : "signed_confirmation");
  const [evidence, setEvidence] = useState(base?.evidence ?? "");
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  const dp = t.draftProgress;

  return (
    <div className="flex flex-col gap-4 bg-lilac-50/40 p-4" data-pp-editor={t.staffId}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Qualification group</span>
          <select className="input" value={group} onChange={(e) => setGroup(e.target.value as QualificationGroup)} data-pp-group>
            <option value="">Not set</option>
            {QUALIFICATION_GROUPS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.key} (Steps {g.entry}–{g.max})
              </option>
            ))}
          </select>
          {group && <span className="text-xs text-charcoal/70">{QUALIFICATION_GROUPS.find((g) => g.key === group)?.label}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Notes</span>
          <input className="input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} data-pp-notes />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={tracked} onChange={(e) => setTracked(e.target.checked)} data-pp-tracked />
          Track this teacher
        </label>
        <div className="flex justify-end sm:col-span-2">
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => savePayParityTeacher(t.staffId, { tracked, group: group || null, notes }))} data-pp-save-teacher>
            Save teacher
          </button>
        </div>
      </div>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-4">
        <legend className="px-1 text-sm font-semibold">Starting figure</legend>
        <p className="text-xs text-charcoal/70">
          The step and hours towards the next step as at a date, from a record you can point to. Pay lines for pay periods ending after that date are added on. Anything before it is already in this figure, so nothing is counted twice.
        </p>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Step</span>
            <select className="input" value={step} onChange={(e) => setStep(e.target.value)} data-pp-step>
              <option value="">Choose</option>
              {Array.from({ length: t.maxStep }, (_, i) => i + 1).map((s) => (
                <option key={s} value={s}>
                  Step {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Hours towards next step</span>
            <input className="input" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} data-pp-hours />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">As at</span>
            <input type="date" className="input" value={asAt} onChange={(e) => setAsAt(e.target.value)} data-pp-asat />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">On this step since</span>
            <input type="date" className="input" value={since} onChange={(e) => setSince(e.target.value)} data-pp-since-date />
          </label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="font-medium">Where it comes from</span>
            <select className="input" value={source} onChange={(e) => setSource(e.target.value as BalanceSource)} data-pp-source>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="font-medium">Evidence</span>
            <input className="input" maxLength={500} placeholder="e.g. Signed letter, 20 May 2026" value={evidence} onChange={(e) => setEvidence(e.target.value)} data-pp-evidence />
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-4">
            <input type="checkbox" className="mt-1" checked={partWeek} onChange={(e) => setPartWeek(e.target.checked)} data-pp-partweek />
            <span>
              Count the pay week that straddles the as-at date in full
              <span className="block text-xs text-charcoal/70">Only if the starting figure includes none of that week&apos;s hours.</span>
            </span>
          </label>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            onClick={() =>
              run(() =>
                savePayParityDraft(t.staffId, {
                  step: Number(step),
                  onStepSince: since || null,
                  hoursTowardsNext: hours.trim() === "" ? NaN : Number(hours.replace(/,/g, "")),
                  asAt,
                  countPartWeek: partWeek,
                  source,
                  evidence,
                }),
              )
            }
            data-pp-save-draft
          >
            Save as draft
          </button>
        </div>
        {t.draft && dp && (
          <div className="rounded-xl border border-status-attention/40 bg-status-attentionBg/50 p-3 text-sm" data-pp-draft>
            <p className="font-medium">
              Draft: Step {t.draft.step}, {fmtHours(t.draft.hoursTowardsNext)} as at {fmtPayDate(t.draft.asAt)} ({SOURCE_LABEL[t.draft.source]})
            </p>
            <p className="mt-1 text-charcoal/80">
              With imported pay history: {dp.atMax ? "at the top step for this group" : `${hrs(dp.total)} hours towards Step ${dp.step + 1}, ${dp.hoursReached ? "reached" : `${hrs(dp.remaining)} to go`}`}.
            </p>
            {dp.notes.map((n, i) => (
              <p key={i} className="mt-1 text-xs">
                {n}
              </p>
            ))}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => discardPayParityDraft(t.draft!.id))} data-pp-discard>
                Discard draft
              </button>
              <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => approvePayParityDraft(t.draft!.id))} data-pp-approve>
                Approve starting figure
              </button>
            </div>
            {t.approved && <p className="mt-2 text-xs text-charcoal/70">The current approved figure is kept as history.</p>}
          </div>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-status-action" data-pp-error>
          {error}
        </p>
      )}
      {t.approved && t.progress?.hoursReached && <StepChangeForm t={t} ready={stepChangesReady} today={today} />}
      <TeacherHistory t={t} />
      <div className="flex justify-end">
        <button type="button" className="btn-ghost" onClick={onDone}>
          Close
        </button>
      </div>
    </div>
  );
}

function StepChangeForm({ t, ready, today }: { t: PpTeacher; ready: boolean; today: string }) {
  const router = useRouter();
  const p = t.progress!;
  const next = p.step + 1;
  const reached = p.reachedInPeriodEnding;
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedOn, setConfirmedOn] = useState("");
  const [evidence, setEvidence] = useState("");
  const [hoursOn, setHoursOn] = useState("");
  const [hoursEvidence, setHoursEvidence] = useState("");
  const [effective, setEffective] = useState("");
  const [effectiveTouched, setEffectiveTouched] = useState(false);
  const [agreement, setAgreement] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (reached && t.approved && reached <= t.approved.asAt)
    return (
      <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg/50 p-3 text-sm" data-pp-step-start>
        The starting figure already has the hours for Step {next}. Save and approve a corrected starting figure at Step {next} instead.
      </p>
    );
  const el = reached ? stepEligibility({ reachedPeriodEnd: reached, standardsOn: confirmedOn || null, hoursCompletedOn: hoursOn || null, today }) : null;
  const eligible = el?.eligibleFrom ?? null;
  const effectiveValue = effectiveTouched ? effective : eligible ?? "";
  const later = Boolean(eligible && effectiveValue && effectiveValue > eligible);
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-status-action/30 bg-white p-4" data-pp-step-form>
      <legend className="px-1 text-sm font-semibold">Record the move to Step {next}</legend>
      <p className="text-sm text-charcoal/80">
        The 2,080 hours were reached in the pay period ending {fmtPayDate(reached)} ({fmtPayDate(el?.hoursWindow.from ?? null)} to {fmtPayDate(reached)}). {hrs(p.carryOver)} hours past that carry on towards the next step.
        A teacher moves up once they have <strong>both</strong> completed the hours <strong>and</strong> been assessed as meeting the Teaching Council standards, so Step {next} applies from the later of the two.
        Earlydesk records it; it doesn&apos;t change their pay. Update Smartly yourself.
      </p>
      {!ready ? (
        <p className="text-sm text-charcoal/70" data-pp-step-not-ready>
          Recording a step change needs the latest database update (migration 0121) to be run in Supabase first.
        </p>
      ) : (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-pp-step-confirm />
            <span>I&apos;ve confirmed {t.name.split(" ")[0]} has been assessed as meeting the Teaching Council standards (Ngā Paerewa) for this step.</span>
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Assessed as meeting the standards on</span>
              <input type="date" className="input" max={today} value={confirmedOn} onChange={(e) => setConfirmedOn(e.target.value)} data-pp-step-confirmed-on />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span className="font-medium">How they were assessed</span>
              <input className="input" maxLength={500} placeholder="e.g. Appraisal signed off by the head teacher" value={evidence} onChange={(e) => setEvidence(e.target.value)} data-pp-step-evidence />
            </label>
            {el?.needsHoursDate && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Day the hours were completed</span>
                  <input type="date" className="input" min={el.hoursWindow.from} max={el.hoursWindow.to} value={hoursOn} onChange={(e) => setHoursOn(e.target.value)} data-pp-step-hours-on />
                </label>
                <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                  <span className="font-medium">From which record</span>
                  <input className="input" maxLength={500} placeholder="e.g. Timesheet for that week" value={hoursEvidence} onChange={(e) => setHoursEvidence(e.target.value)} data-pp-step-hours-evidence />
                </label>
                <p className="text-xs text-charcoal/70 sm:col-span-3" data-pp-step-hours-note>
                  The standards were met by the end of that pay period, and Smartly only gives weekly totals, so Earlydesk can&apos;t tell which day the 2,080th hour was worked. Enter it from the timesheet or roster.
                </p>
              </>
            )}
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Step {next} applies from</span>
              <input
                type="date"
                className="input"
                min={eligible ?? undefined}
                value={effectiveValue}
                onChange={(e) => {
                  setEffectiveTouched(true);
                  setEffective(e.target.value);
                }}
                data-pp-step-effective
              />
              <span className="text-xs text-charcoal/70" data-pp-step-eligible>
                {eligible ? `Eligible from ${fmtPayDate(eligible)}` : "Fill in the dates above to see when they became eligible."}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Agreement term {later ? "(needed for a later date)" : "(only if their agreement sets a later date)"}</span>
              <input className="input" maxLength={500} value={agreement} onChange={(e) => setAgreement(e.target.value)} data-pp-step-agreement />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-3">
              <span className="font-medium">Notes</span>
              <input className="input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} data-pp-step-notes />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-status-action" data-pp-step-error>
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await recordPayParityStep(t.staffId, {
                    balanceId: t.approved!.id,
                    standardsConfirmed: confirmed,
                    confirmedOn,
                    evidence,
                    hoursCompletedOn: hoursOn || null,
                    hoursEvidence,
                    effectiveFrom: effectiveValue,
                    agreementNote: agreement,
                    notes,
                  });
                  if (!r.ok) setError(r.error);
                  else router.refresh();
                })
              }
              data-pp-step-save
            >
              Record Step {next}
            </button>
          </div>
        </>
      )}
    </fieldset>
  );
}

function TeacherHistory({ t }: { t: PpTeacher }) {
  if (!t.stepChanges.length && !t.history.length && !t.recentWeeks.length) return null;
  return (
    <div className="grid gap-4 rounded-xl border border-charcoal/10 bg-white p-4 text-sm sm:grid-cols-2" data-pp-history>
      <div>
        <h4 className="font-semibold">Step changes and earlier figures</h4>
        {!t.stepChanges.length && !t.history.length ? (
          <p className="text-charcoal/70">None yet.</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1.5">
            {t.stepChanges.map((c) => (
              <li key={c.id} data-pp-step-change>
                <span className="font-medium">
                  Step {c.fromStep} → {c.toStep}
                </span>{" "}
                from {fmtPayDate(c.effectiveFrom)}
                <span className="block text-xs text-charcoal/70">
                  Eligible {fmtPayDate(c.eligibleFrom)} · hours reached in the pay period ending {fmtPayDate(c.reachedPeriodEnd)} · standards {fmtPayDate(c.standardsConfirmedOn)}: {c.standardsEvidence}
                  {c.agreementNote && <> · applies later under: {c.agreementNote}</>}
                </span>
              </li>
            ))}
            {t.history.map((b) => (
              <li key={b.id} className="text-charcoal/80" data-pp-old-figure>
                Step {b.step}, {hrs(b.hoursTowardsNext)} hours as at {fmtPayDate(b.asAt)}
                <span className="block text-xs text-charcoal/60">
                  {SOURCE_LABEL[b.source]} · replaced {b.supersededAt ? new Date(b.supersededAt).toLocaleDateString("en-NZ") : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h4 className="font-semibold">Recent pay weeks (hours paid + leave)</h4>
        {!t.recentWeeks.length ? (
          <p className="text-charcoal/70">No pay history imported.</p>
        ) : (
          <table className="mt-1 w-full text-left text-xs" data-pp-weeks>
            <tbody className="divide-y divide-charcoal/10">
              {t.recentWeeks
                .slice()
                .reverse()
                .map((w) => (
                  <tr key={w.periodEnd}>
                    <td className="py-1 pr-3">{fmtPayDate(w.periodEnd)}</td>
                    <td className="py-1 text-right">{hrs(w.hours)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const ALERT_GROUPS: Array<{ key: string; label: string; kinds: PayParityAlert["kind"][]; tone: "action" | "attention" | "neutral" }> = [
  { key: "due", label: "Due now", kinds: ["due"], tone: "action" },
  { key: "soon", label: "Within 6 weeks", kinds: ["soon"], tone: "attention" },
  { key: "approve", label: "To approve", kinds: ["drafts"], tone: "neutral" },
  { key: "check", label: "To check", kinds: ["rate", "stale"], tone: "attention" },
];

function Summary({ alerts, onOpen }: { alerts: PayParityAlert[]; onOpen: (staffId: string | null) => void }) {
  return (
    <section className="card flex flex-col gap-3 p-4 sm:p-5" data-pp-summary>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {ALERT_GROUPS.map((g) => {
          const n = alerts.filter((a) => g.kinds.includes(a.kind)).length;
          return (
            <div key={g.key} className={cn("rounded-xl border px-4 py-3", n ? (g.tone === "action" ? "border-status-action/40 bg-status-actionBg/60" : g.tone === "attention" ? "border-status-attention/40 bg-status-attentionBg/60" : "border-charcoal/10 bg-charcoal/[0.03]") : "border-charcoal/10")} data-pp-tile={g.key}>
              <p className="text-2xl font-semibold">{n}</p>
              <p className="text-xs text-charcoal/70">{g.label}</p>
            </div>
          );
        })}
      </div>
      {alerts.length === 0 ? (
        <p className="text-sm text-charcoal/70">Nothing needs you right now.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10 text-sm" data-pp-alerts>
          {alerts.map((a) => {
            const staffId = /^pp-(due|soon|rate)-(.+)$/.exec(a.id)?.[2] ?? (a.href.includes("open=") ? a.href.split("open=")[1] : null);
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-pp-alert={a.kind}>
                <span>
                  <span className="font-medium">{a.title}</span>
                  {(a.when || a.context) && <span className="block text-xs text-charcoal/70">{[a.when, a.context].filter(Boolean).join(" · ")}</span>}
                </span>
                {staffId && (
                  <button type="button" className="btn-ghost px-3 py-1" onClick={() => onOpen(staffId)}>
                    Open
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function SettingsCard({ view }: { view: PayParityView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<FundingLevel>(view.settings.fundingLevel);
  const [since, setSince] = useState(view.settings.attestedSince ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="card flex flex-col gap-3 p-4 sm:p-5" data-pp-settings>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-charcoal">Funding</h2>
          <p className="text-sm text-charcoal/70">
            {FUNDING_LEVEL_LABEL[view.settings.fundingLevel]} · attested since {view.settings.attestedSince ? fmtPayDate(view.settings.attestedSince) : "not recorded"} · {hrs(view.settings.hoursPerStep)} hours a step
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => setOpen((o) => !o)} data-pp-settings-edit>
          {open ? "Cancel" : "Change"}
        </button>
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Funding level</span>
            <select className="input" value={level} onChange={(e) => setLevel(e.target.value as FundingLevel)} data-pp-level>
              {(Object.keys(FUNDING_LEVEL_LABEL) as FundingLevel[]).map((k) => (
                <option key={k} value={k}>
                  {FUNDING_LEVEL_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Attested since</span>
            <input type="date" className="input" value={since} onChange={(e) => setSince(e.target.value)} data-pp-attested />
          </label>
          <button
            type="button"
            className="btn-primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await savePayParitySettings({ fundingLevel: level, attestedSince: since || null });
                if (!r.ok) setError(r.error);
                else {
                  setOpen(false);
                  router.refresh();
                }
              })
            }
            data-pp-settings-save
          >
            Save
          </button>
          {error && <p className="w-full text-sm text-status-action">{error}</p>}
        </div>
      )}
    </section>
  );
}

function ImportCard({ view }: { view: PayParityView }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<PayPreview | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [result, setResult] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const choose = async (f: File | undefined) => {
    setPreview(null);
    setResult(null);
    if (!f) return setFile(null);
    if (f.size > 3_000_000) return setPreview({ ok: false, errors: ["That file is too large."] });
    const text = await f.text();
    setFile({ name: f.name, text });
    start(async () => {
      const p = await previewPayHistory(text);
      setPreview(p);
      if (p.ok) setTicked(p.plan.people.filter((x) => x.staffId && (x.match === "code" || x.match === "name") && x.newCount > 0).map((x) => x.staffId!));
    });
  };
  const plan = preview?.ok ? preview.plan : null;
  const live = plan?.people.filter((p) => p.match === "code" || p.match === "name") ?? [];
  const lines = live.filter((p) => ticked.includes(p.staffId!)).reduce((s, p) => s + p.newCount, 0);

  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5" data-pp-import>
      <div>
        <h2 className="text-base font-semibold text-charcoal">Pay history from Smartly</h2>
        <p className="mt-0.5 text-sm text-charcoal/70">
          Smartly → Reports → Employee Pay (Detailed), by PPE date, exported as CSV. Hours paid and leave hours are counted as reported; pay is never divided by a rate. Only tracked teachers are imported, and nothing already imported is changed.
        </p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Choose the file</span>
        <input type="file" accept=".csv,text/csv" className="text-sm" onChange={(e) => void choose(e.target.files?.[0])} data-pp-file />
        <span className="text-xs text-charcoal/70">It&apos;s read on this page to show the preview. Earlydesk keeps the pay lines you approve, not the file.</span>
      </label>
      {pending && !preview && <p className="text-sm text-charcoal/70">Checking the file…</p>}
      {preview && !preview.ok && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-pp-import-errors>
          <ul className="list-disc pl-5">
            {preview.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {preview?.ok && plan && file && (
        <div className="flex flex-col gap-3" data-pp-plan>
          <p className="text-sm">
            Pay periods ending {fmtPayDate(plan.periodFrom)} to {fmtPayDate(plan.periodTo)} · {plan.counts.new} new {plan.counts.new === 1 ? "line" : "lines"} · {plan.counts.already} already imported
            {plan.counts.held ? ` · ${plan.counts.held} held back` : ""}
          </p>
          {preview.importedBefore && <p className="text-sm text-status-attention">This exact file was imported on {new Date(preview.importedBefore).toLocaleDateString("en-NZ")}.</p>}
          {preview.readErrors.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-charcoal/80" data-pp-read-errors>
              {preview.readErrors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-charcoal/60">
                <tr>
                  <th className="px-3 py-2">Import</th>
                  <th className="px-3 py-2">In the file</th>
                  <th className="px-3 py-2">Profile</th>
                  <th className="px-3 py-2">New lines</th>
                  <th className="px-3 py-2">New hours</th>
                  <th className="px-3 py-2">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {plan.people.map((p, i) => {
                  const ok = p.match === "code" || p.match === "name";
                  const held = p.lines.filter((l) => l.status === "held" && ok);
                  const lineNotes = p.lines.filter((l) => l.notes.length).map((l) => `${fmtPayDate(l.periodEnd)}: ${l.notes.join(" ")}`);
                  return (
                    <tr key={i} data-pp-person={p.fileName} className={ok ? "" : "text-charcoal/60"}>
                      <td className="px-3 py-2">
                        {ok && p.newCount > 0 ? (
                          <input
                            type="checkbox"
                            aria-label={`Import ${p.fileName}`}
                            checked={ticked.includes(p.staffId!)}
                            onChange={(e) => setTicked((t) => (e.target.checked ? [...t, p.staffId!] : t.filter((x) => x !== p.staffId)))}
                            data-pp-tick={p.staffId}
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2">{p.fileName}</td>
                      <td className="px-3 py-2">
                        {ok ? p.profileName : <StatusPill tone="neutral">{p.match === "untracked" ? "Not tracked" : p.match === "ambiguous" ? "Two profiles" : "No match"}</StatusPill>}
                        {p.match === "code" && <span className="block text-xs text-charcoal/60">by Smartly code</span>}
                      </td>
                      <td className="px-3 py-2">{ok ? p.newCount : "—"}</td>
                      <td className="px-3 py-2">{ok ? hrs(p.newHours) : "—"}</td>
                      <td className="px-3 py-2">
                        <ul className="flex flex-col gap-0.5">
                          {p.notes.map((n, j) => (
                            <Problem key={j} tone={ok ? "attention" : "neutral"}>
                              {n}
                            </Problem>
                          ))}
                          {held.length > 0 && <Problem tone="action">{held.length} held back (not imported).</Problem>}
                          {lineNotes.slice(0, 6).map((n, j) => (
                            <Problem key={`l${j}`}>{n}</Problem>
                          ))}
                          {lineNotes.length > 6 && <Problem tone="neutral">and {lineNotes.length - 6} more</Problem>}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {result && (
              <p className="text-sm" role="status" data-pp-import-result>
                {result}
              </p>
            )}
            <button
              type="button"
              className="btn-primary"
              disabled={pending || lines === 0}
              onClick={() =>
                start(async () => {
                  const expect = Object.fromEntries(live.filter((p) => ticked.includes(p.staffId!)).map((p) => [p.staffId!, p.newCount]));
                  const r = await applyPayHistory({ text: file.text, fileName: file.name, staffIds: ticked, expect });
                  if (!r.ok) setResult(r.error);
                  else {
                    setResult(`Imported ${r.rows} pay ${r.rows === 1 ? "line" : "lines"}.`);
                    setPreview(null);
                    setFile(null);
                    router.refresh();
                  }
                })
              }
              data-pp-apply
            >
              {pending ? "Importing…" : `Import ${lines} ${lines === 1 ? "line" : "lines"}`}
            </button>
          </div>
        </div>
      )}
      {!preview && result && (
        <p className="text-sm" role="status" data-pp-import-result>
          {result}
        </p>
      )}

      <div>
        <h3 className="text-sm font-semibold">Imports</h3>
        {view.imports.length === 0 ? (
          <p className="text-sm text-charcoal/70">No pay history imported yet.</p>
        ) : (
          <ul className="mt-1 divide-y divide-charcoal/10 text-sm">
            {view.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-pp-import-row={i.id}>
                <span>
                  {fmtPayDate(i.periodFrom)} to {fmtPayDate(i.periodTo)} · {i.rows} {i.rows === 1 ? "line" : "lines"} · approved {new Date(i.approvedAt).toLocaleDateString("en-NZ")}
                  {i.fileName && <span className="text-charcoal/60"> · {i.fileName}</span>}
                </span>
                {undoing === i.id ? (
                  <span className="flex items-center gap-2">
                    <span className="text-xs">Remove these pay lines?</span>
                    <button type="button" className="btn-ghost px-3 py-1" onClick={() => setUndoing(null)}>
                      Keep
                    </button>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1"
                      onClick={() =>
                        start(async () => {
                          const r = await undoPayHistoryImport(i.id);
                          setUndoing(null);
                          if (!r.ok) setResult(r.error);
                          router.refresh();
                        })
                      }
                      data-pp-undo-confirm={i.id}
                    >
                      Remove
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn-ghost px-3 py-1" onClick={() => setUndoing(i.id)} data-pp-undo={i.id}>
                    Undo import
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function AddTeacher({ others }: { others: PayParityView["others"] }) {
  const router = useRouter();
  const [staffId, setStaffId] = useState("");
  const [group, setGroup] = useState<QualificationGroup | "">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!others.length) return null;
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-charcoal/10 pt-4" data-pp-add>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Add a teacher</span>
        <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)} data-pp-add-staff>
          <option value="">Choose</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Qualification group</span>
        <select className="input" value={group} onChange={(e) => setGroup(e.target.value as QualificationGroup)} data-pp-add-group>
          <option value="">Not set</option>
          {QUALIFICATION_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.key}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="btn-secondary"
        disabled={!staffId || pending}
        onClick={() =>
          start(async () => {
            const r = await savePayParityTeacher(staffId, { tracked: true, group: group || null, notes: "" });
            if (!r.ok) setError(r.error);
            else {
              setStaffId("");
              setGroup("");
              router.refresh();
            }
          })
        }
        data-pp-add-save
      >
        Add
      </button>
      {error && <p className="w-full text-sm text-status-action">{error}</p>}
    </div>
  );
}

export function PayParityDesk({ view, openId = null }: { view: PayParityView; openId?: string | null }) {
  const [open, setOpen] = useState<string | null>(openId && view.teachers.some((t) => t.staffId === openId) ? openId : null);
  const openTeacher = (id: string | null) => {
    if (!id) return;
    setOpen(id);
    requestAnimationFrame(() => document.querySelector(`[data-pp-row="${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const shown = view.teachers;
  const needs = shown.filter((t) => t.tracked && !t.approved).length;
  return (
    <div className="flex flex-col gap-6">
      <Summary alerts={view.alerts} onOpen={openTeacher} />
      <SettingsCard view={view} />

      <section className="card flex flex-col gap-3 p-4 sm:p-5" data-pp-teachers>
        <div>
          <h2 className="text-base font-semibold text-charcoal">Teachers</h2>
          <p className="mt-0.5 text-sm text-charcoal/70">
            Check each starting figure against the records, then approve it. The tracker only counts from an approved figure. {needs > 0 && <strong>{needs} still to approve.</strong>}
          </p>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-charcoal/70">No teachers added yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-charcoal/60">
                <tr>
                  <th className="px-3 py-2">Teacher</th>
                  <th className="px-3 py-2">Group</th>
                  <th className="px-3 py-2">Step</th>
                  <th className="px-3 py-2">Starting hours</th>
                  <th className="px-3 py-2">Since (Smartly)</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">To next step</th>
                  <th className="px-3 py-2">Pay rate</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {shown.map((t) => {
                  const f = flags(t, view);
                  const b = t.approved;
                  return (
                    <Fragment key={t.staffId}>
                      <tr data-pp-row={t.staffId} className={t.tracked ? "" : "text-charcoal/60"}>
                        <td className="px-3 py-2 align-top">
                          <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setOpen(open === t.staffId ? null : t.staffId)} aria-expanded={open === t.staffId} data-pp-open={t.staffId}>
                            {t.name}
                          </button>
                          {f.length > 0 && (
                            <ul className="mt-1 flex max-w-md flex-col gap-0.5" data-pp-flags>
                              {f.map((x, i) => (
                                <Problem key={i} tone={x.tone}>
                                  {x.text}
                                </Problem>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">{t.group ?? "—"}</td>
                        <td className="px-3 py-2 align-top" data-pp-step-cell>
                          {b ? `Step ${b.step}` : t.draft ? <span className="text-charcoal/60">Step {t.draft.step} (draft)</span> : "—"}
                          {b?.onStepSince && <span className="block text-xs text-charcoal/60">since {fmtPayDate(b.onStepSince)}</span>}
                          <CertificateNote c={t.certificate} />
                        </td>
                        <ProgressCells p={t.progress} b={b} />
                        <td className="px-3 py-2 align-top">
                          {money(t.payRate)}
                          {t.rateCheck?.stepMinimum !== null && t.rateCheck && <span className="block text-xs text-charcoal/60">min {money(t.rateCheck.stepMinimum)}</span>}
                        </td>
                        <td className="px-3 py-2 align-top" data-pp-status>
                          {!t.tracked ? (
                            <StatusPill tone="neutral">Not tracked</StatusPill>
                          ) : t.draft ? (
                            <StatusPill tone="attention">Draft to approve</StatusPill>
                          ) : b ? (
                            <StatusPill tone="ready">Approved</StatusPill>
                          ) : (
                            <StatusPill tone="action">Needs a starting figure</StatusPill>
                          )}
                        </td>
                      </tr>
                      {open === t.staffId && (
                        <tr>
                          <td colSpan={9} className="p-0">
                            <TeacherEditor t={t} onDone={() => setOpen(null)} stepChangesReady={view.stepChangesReady} today={view.today} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <AddTeacher others={view.others} />
      </section>

      <ImportCard view={view} />
      <p className="text-xs text-charcoal/60">
        Smartly does the pay. Nothing here changes a pay rate, in Earlydesk or Smartly, or emails anyone. Steps go up only after you confirm the Teaching Council standards assessment.
      </p>
    </div>
  );
}
