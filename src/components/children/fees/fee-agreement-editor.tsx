"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addFeeWaiver, saveFeeAgreement, withdrawFeeWaiver } from "@/lib/actions/fee-agreements";
import {
  DAYS,
  DAY_LABEL,
  ECE_STATUS_LABEL,
  agreementProblems,
  calculateFee,
  emptyPerDay,
  fmtHours,
  hoursOf,
  inEffect,
  type BookingVersion,
  type EceStatus,
  type FeeAgreement,
  type FeeContext,
  type FeeWaiver,
} from "@/lib/fees/agreement";
import { clock } from "@/lib/centre-days";
import { FeeDays, FeeHeadline, weekLabel } from "./weekly-fee-summary";
import { cn } from "@/lib/utils";

const nzd = (n: number) => new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" }).format(n);
const toMonday = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const x = new Date(`${d}T00:00:00Z`);
  const dow = x.getUTCDay();
  x.setUTCDate(x.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return x.toISOString().slice(0, 10);
};
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));
const when = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", year: "numeric" });

function summaryOf(a: FeeAgreement): string {
  const fee = a.fee_type === "fixed" ? `Fixed ${nzd(a.fixed_weekly_fee ?? 0)} a week` : `Hourly${a.hourly_rate !== null ? ` at ${nzd(a.hourly_rate)}` : " at the centre rate"}`;
  const disc = a.discount_kind ? ` · ${a.discount_kind === "percent" ? `${a.discount_value}%` : nzd(a.discount_value ?? 0)} off (${a.discount_reason})` : "";
  const total = DAYS.reduce((s, d) => s + (a.here[d] ?? 0), 0);
  const ece = a.ece_status === "confirmed_allocation" ? `20 Hours ECE: ${fmtHours(total)} here` : `20 Hours ECE: ${ECE_STATUS_LABEL[a.ece_status].toLowerCase()}`;
  return `${fee}${disc} · ${ece}${a.ece_reference ? ` (Ref: ${a.ece_reference})` : ""}`;
}

export function FeeAgreementEditor({
  childId,
  current,
  bookings,
  ctx,
  thisWeek,
  canEdit,
  history,
}: {
  childId: string;
  current: FeeAgreement | null;
  bookings: BookingVersion[];
  ctx: FeeContext;
  thisWeek: string;
  canEdit: boolean;
  history: FeeAgreement[];
}) {
  const router = useRouter();
  const start: FeeAgreement = current
    ? { ...current, id: null, effective_from: thisWeek, created_at: new Date().toISOString() }
    : {
        id: null,
        effective_from: thisWeek,
        created_at: new Date().toISOString(),
        fee_type: "hourly",
        fixed_weekly_fee: null,
        hourly_rate: null,
        discount_kind: null,
        discount_value: null,
        discount_reason: null,
        ece_status: "not_verified",
        ece_reference: null,
        here: emptyPerDay<number | null>(null),
        other: emptyPerDay<number | null>(null),
        funded_from: emptyPerDay<string | null>(null),
        funded_to: emptyPerDay<string | null>(null),
        notes: null,
      };
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<FeeAgreement>(start);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (patch: Partial<FeeAgreement>) => {
    setDone(null);
    setA((cur) => ({ ...cur, ...patch }));
  };
  const setDay = (field: "here" | "other" | "funded_from" | "funded_to", d: (typeof DAYS)[number], v: any) =>
    setA((cur) => ({ ...cur, [field]: { ...cur[field], [d]: v } }));

  const booking = inEffect(bookings, a.effective_from ?? thisWeek);
  const problems = useMemo(() => agreementProblems(a, booking, ctx.settings), [a, booking, ctx.settings]);
  const before = useMemo(() => calculateFee(current, inEffect(bookings, a.effective_from ?? thisWeek), ctx, "usual"), [current, bookings, a.effective_from, ctx, thisWeek]);
  const after = useMemo(() => calculateFee(a, booking, ctx, "usual"), [a, booking, ctx]);
  const laterVersions = history.filter((h) => h.effective_from && a.effective_from && h.effective_from > a.effective_from);

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-charcoal/70">Only an authorised admin can change fee agreements, 20 Hours ECE allocations and waivers.</p>
        <AgreementHistory history={history} />
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => setOpen(true)} data-edit-agreement>
            Update fee agreement or 20 Hours ECE
          </button>
        </div>
        {done && <p role="status" className="rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal">{done}</p>}
        <AgreementHistory history={history} />
      </div>
    );
  }

  const save = () => {
    setError(null);
    run(async () => {
      const res = await saveFeeAgreement(childId, a);
      if (!res.ok) return setError(res.error);
      setOpen(false);
      setDone(
        `Saved — applies from the ${weekLabel(a.effective_from!)}.${res.draftsToRecalculate ? ` ${res.draftsToRecalculate} draft invoice${res.draftsToRecalculate === 1 ? "" : "s"} for this family can now be recalculated (issued invoices don't change).` : ""}`
      );
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-lilac-200 bg-lilac-50/40 p-3 sm:p-4" data-agreement-editor>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-charcoal">Applies from the week starting</span>
          <input
            type="date"
            className="input"
            value={a.effective_from ?? ""}
            onChange={(e) => set({ effective_from: toMonday(e.target.value) })}
            data-effective-input
          />
          <span className="text-xs text-charcoal/70">{a.effective_from ? `Monday — ${weekLabel(a.effective_from)}. Earlier weeks keep what applied then.` : ""}</span>
        </label>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1 font-medium text-charcoal">How the fee is charged</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="fee_type" checked={a.fee_type === "hourly"} onChange={() => set({ fee_type: "hourly", fixed_weekly_fee: null })} /> By the hour
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="fee_type" checked={a.fee_type === "fixed"} onChange={() => set({ fee_type: "fixed" })} data-fee-type-fixed /> Fixed weekly fee
          </label>
        </fieldset>
        {a.fee_type === "fixed" ? (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-charcoal">Fixed weekly fee ($)</span>
            <input type="number" min={0} step="0.01" className="input" value={a.fixed_weekly_fee ?? ""} onChange={(e) => set({ fixed_weekly_fee: numOrNull(e.target.value) })} data-fixed-input />
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-charcoal">Hourly rate ($)</span>
            <input type="number" min={0} step="0.01" className="input" placeholder={`Centre rate ${nzd(ctx.settings.standard_hourly_rate)}`} value={a.hourly_rate ?? ""} onChange={(e) => set({ hourly_rate: numOrNull(e.target.value) })} />
            <span className="text-xs text-charcoal/70">Leave blank for the centre rate.</span>
          </label>
        )}
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-charcoal">Ongoing discount or waiver</span>
          <div className="flex gap-2">
            <select className="input w-40" value={a.discount_kind ?? ""} onChange={(e) => set({ discount_kind: (e.target.value || null) as any, discount_value: e.target.value ? a.discount_value : null })} data-discount-kind>
              <option value="">None</option>
              <option value="amount">$ off each week</option>
              <option value="percent">% off each week</option>
            </select>
            {a.discount_kind && <input type="number" min={0} step="0.01" className="input" aria-label="Discount amount" value={a.discount_value ?? ""} onChange={(e) => set({ discount_value: numOrNull(e.target.value) })} data-discount-value />}
          </div>
          {a.discount_kind && <input className="input" placeholder="Reason, e.g. staff discount" value={a.discount_reason ?? ""} onChange={(e) => set({ discount_reason: e.target.value })} data-discount-reason />}
        </div>
      </div>

      <fieldset className="flex flex-col gap-2 border-t border-charcoal/10 pt-3 text-sm">
        <legend className="font-semibold text-charcoal">20 Hours ECE</legend>
        {(["confirmed_allocation", "confirmed_not_using", "not_verified"] as EceStatus[]).map((s) => (
          <label key={s} className="flex items-start gap-2">
            <input
              type="radio"
              name="ece_status"
              className="mt-1"
              checked={a.ece_status === s}
              onChange={() =>
                set(
                  s === "confirmed_allocation"
                    ? { ece_status: s }
                    : { ece_status: s, here: emptyPerDay<number | null>(null), other: emptyPerDay<number | null>(null), funded_from: emptyPerDay<string | null>(null), funded_to: emptyPerDay<string | null>(null) }
                )
              }
              data-ece-choice={s}
            />
            <span>{ECE_STATUS_LABEL[s]}</span>
          </label>
        ))}
        {a.ece_status !== "not_verified" && (
          <label className="flex flex-col gap-1">
            <span className="font-medium text-charcoal">Signed agreement or Discover reference</span>
            <input className="input" placeholder="e.g. 20 Hours ECE attestation signed 1 Dec 2026, office file" value={a.ece_reference ?? ""} onChange={(e) => set({ ece_reference: e.target.value })} data-ece-reference />
          </label>
        )}
        {a.ece_status === "confirmed_allocation" && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm" data-allocation-grid>
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-charcoal/60">
                  <th className="py-1.5 pr-2">Day</th>
                  <th className="px-2 py-1.5">Booked</th>
                  <th className="px-2 py-1.5">Funded here (h)</th>
                  <th className="px-2 py-1.5">Funded times (optional)</th>
                  <th className="px-2 py-1.5">At other services (h)</th>
                  <th className="py-1.5 pl-2 text-right">Charged</th>
                </tr>
              </thead>
              <tbody>
                {DAYS.map((d) => {
                  const bs = booking?.times[d].start ?? null;
                  const be = booking?.times[d].end ?? null;
                  const bookedH = hoursOf(bs, be);
                  const line = after.days.find((x) => x.day === d)!;
                  return (
                    <tr key={d} className="border-t border-charcoal/5" data-allocation-day={d}>
                      <td className="py-1.5 pr-2 font-medium">{DAY_LABEL[d]}</td>
                      <td className="px-2 py-1.5 text-charcoal/80">{bookedH ? `${fmtHours(bookedH)} (${clock(bs!)}–${clock(be!)})` : "Not booked"}</td>
                      <td className="px-2 py-1.5">
                        <input type="number" min={0} max={ctx.settings.ece_daily_max_hours} step="0.25" className="input h-9 w-20" aria-label={`${DAY_LABEL[d]} funded here`} value={a.here[d] ?? ""} onChange={(e) => setDay("here", d, numOrNull(e.target.value))} data-here={d} />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <input type="time" className="input h-9 w-[6.5rem]" aria-label={`${DAY_LABEL[d]} funded from`} value={a.funded_from[d] ?? ""} onChange={(e) => setDay("funded_from", d, e.target.value || null)} />
                          <span aria-hidden="true">–</span>
                          <input type="time" className="input h-9 w-[6.5rem]" aria-label={`${DAY_LABEL[d]} funded to`} value={a.funded_to[d] ?? ""} onChange={(e) => setDay("funded_to", d, e.target.value || null)} />
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="number" min={0} max={ctx.settings.ece_daily_max_hours} step="0.25" className="input h-9 w-20" aria-label={`${DAY_LABEL[d]} at other services`} value={a.other[d] ?? ""} onChange={(e) => setDay("other", d, numOrNull(e.target.value))} data-other={d} />
                      </td>
                      <td className="py-1.5 pl-2 text-right tabular-nums">{a.fee_type === "fixed" ? "Fixed fee" : fmtHours(line.chargedHours)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-charcoal/70">
              Up to {ctx.settings.ece_daily_max_hours} hours a day and {ctx.settings.ece_weekly_max_hours} a week, here and at other services together. Hours not used on a day aren&apos;t moved to another day.
            </p>
          </div>
        )}
      </fieldset>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-charcoal">Note (optional)</span>
        <input className="input" value={a.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
      </label>

      <div className="flex flex-col gap-2 rounded-xl bg-white p-3" data-agreement-preview>
        <p className="text-sm font-semibold text-charcoal">Preview — before you save</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <FeeHeadline calc={before} label="Now" winzWeekly={ctx.winzWeekly} compact />
          <FeeHeadline calc={after} label={`From the ${a.effective_from ? weekLabel(a.effective_from) : "chosen week"}`} winzWeekly={ctx.winzWeekly} compact />
        </div>
        {after.status === "ok" && before.status === "ok" && after.feeTotal !== before.feeTotal && (
          <p className="text-sm text-charcoal" data-preview-change>
            Usual weekly fee changes from {nzd(before.feeTotal!)} to {nzd(after.feeTotal!)}.
          </p>
        )}
        <FeeDays calc={after} />
      </div>

      {laterVersions.length > 0 && (
        <p className="rounded-xl bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
          A later version already starts the {weekLabel(laterVersions[laterVersions.length - 1].effective_from!)} — it will still apply from then.
        </p>
      )}
      {problems.length > 0 && (
        <ul className="list-disc rounded-xl bg-status-actionBg py-2 pl-8 pr-3 text-sm text-charcoal" role="alert" data-agreement-problems>
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setA(start); setError(null); }} disabled={pending}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={save} disabled={pending || problems.length > 0 || !a.effective_from} data-save-agreement>
          {pending ? "Saving…" : `Save — applies from the ${a.effective_from ? weekLabel(a.effective_from) : "chosen week"}`}
        </button>
      </div>
    </div>
  );
}

function AgreementHistory({ history }: { history: FeeAgreement[] }) {
  if (history.length === 0) return null;
  return (
    <details className="rounded-xl border border-charcoal/10 px-3 py-2 text-sm" data-agreement-history>
      <summary className="cursor-pointer font-medium text-lilac-700">Earlier and later arrangements ({history.length})</summary>
      <ol className="mt-2 flex flex-col gap-2">
        {history.map((h, i) => (
          <li key={h.id ?? i} className="rounded-lg bg-canvas px-3 py-2">
            <p className="font-medium text-charcoal">{h.effective_from ? `From the ${weekLabel(h.effective_from)}` : "Before fee records began (carried over)"}</p>
            <p className="text-charcoal/80">{summaryOf(h)}</p>
            <p className="text-xs text-charcoal/60">
              {h.created_by_name ? `Entered by ${h.created_by_name}` : "Carried over automatically"}
              {h.id && new Date(h.created_at).getTime() > 0 ? `, ${when.format(new Date(h.created_at))}` : ""}
              {h.notes ? ` · ${h.notes}` : ""}
            </p>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function FeeWaivers({
  childId,
  canEdit,
  thisWeek,
  waivers,
  partOnly = false,
  preview = null,
}: {
  childId: string;
  canEdit: boolean;
  thisWeek: string;
  waivers: Array<FeeWaiver & { revoked: boolean }>;
  /** p213: only part of one week's fee is waived here, for the week on show. A whole week goes through the reviewed "No fees this week" step. */
  partOnly?: boolean;
  /** The week's figures, so the effect is shown before it is saved. */
  preview?: { firstName: string; feeBefore: number | null; winzOnFile: number | null; siblingsTotal: number | null; shareNow: number | null } | null;
}) {
  const router = useRouter();
  const [week, setWeek] = useState(thisWeek);
  const [kind, setKind] = useState<"full" | "amount">(partOnly ? "amount" : "full");
  const [review, setReview] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const active = waivers.filter((w) => !w.revoked);
  return (
    <div className="flex flex-col gap-3" data-fee-waivers>
      {active.length > 0 ? (
        <ul className="flex flex-col gap-1.5 text-sm">
          {active.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2" data-waiver={w.week_start}>
              <span>
                <span className="font-medium">{weekLabel(w.week_start)}</span>: {w.kind === "full" ? "fee waived" : `${nzd(w.amount ?? 0)} waived`} — {w.reason}
                {w.kind === "full" ? <span className="text-charcoal/60"> · families see “{w.public_reason?.trim() || "Fee waived"} · No charge”</span> : null}
                {w.created_by_name ? <span className="text-charcoal/60"> · by {w.created_by_name}</span> : null}
              </span>
              {canEdit && (
                <button
                  type="button"
                  className="text-sm font-medium text-status-action underline-offset-4 hover:underline"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res = await withdrawFeeWaiver(childId, w.id);
                      if (!res.ok) return setError(res.error);
                      router.refresh();
                    })
                  }
                >
                  Withdraw
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-charcoal/70">No waivers.</p>
      )}
      {canEdit && (
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-charcoal/10 p-3 text-sm sm:grid-cols-[auto_auto_1fr_auto] sm:items-end">
          {partOnly ? (
            <p className="text-charcoal sm:col-span-4" data-waiver-week-fixed>Waive part of the fee for the week of <span className="font-medium">{weekLabel(week)}</span>. The amount comes off before WINZ.</p>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="font-medium">Week starting</span>
              <input type="date" className="input" value={week} onChange={(e) => setWeek(toMonday(e.target.value))} data-waiver-week />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="font-medium">{partOnly ? "Amount to waive ($)" : "Waive"}</span>
            <div className="flex gap-1">
              {!partOnly && (
                <select className="input w-32" value={kind} onChange={(e) => setKind(e.target.value as any)} data-waiver-kind>
                  <option value="full">The whole fee</option>
                  <option value="amount">An amount</option>
                </select>
              )}
              {kind === "amount" && <input type="number" min={0} step="0.01" className="input w-24" aria-label="Amount" value={amount} onChange={(e) => { setAmount(e.target.value); setReview(false); }} data-waiver-amount />}
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Reason</span>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Away sick all week" data-waiver-reason />
          </label>
          <button
            type="button"
            className={cn("btn-secondary h-10")}
            disabled={pending || !reason.trim() || (partOnly && !(Number(amount) > 0))}
            data-add-waiver
            onClick={() => {
              setError(null);
              // p213: a part waiver is shown before it is saved.
              if (partOnly && !review) {
                if (preview?.feeBefore !== null && preview?.feeBefore !== undefined && Number(amount) >= preview.feeBefore) return setError(`That's the whole fee for the week (${nzd(preview.feeBefore)}). Use "No fees this week" for a whole week.`);
                return setReview(true);
              }
              run(async () => {
                setReview(false);
                const res = await addFeeWaiver(childId, { week_start: week, kind, amount: kind === "amount" ? Number(amount) : null, reason });
                if (!res.ok) return setError(res.error);
                setReason("");
                setAmount("");
                router.refresh();
              });
            }}
          >
            {partOnly ? (review ? "Confirm waiver" : "Review") : "Add waiver"}
          </button>
          {partOnly && review && preview && preview.feeBefore !== null && (() => {
            const feeAfter = Math.max(0, Math.round((preview.feeBefore - Number(amount)) * 100) / 100);
            const winz = Math.min(preview.winzOnFile ?? 0, feeAfter);
            const share = Math.round((feeAfter - winz) * 100) / 100;
            return (
              <div className="rounded-xl bg-lilac-50 px-3 py-2.5 text-charcoal sm:col-span-4" data-waiver-review>
                <p><span className="font-medium">{preview.firstName} after WINZ:</span> {preview.shareNow === null ? "—" : nzd(preview.shareNow)} → <span className="font-semibold" data-waiver-after>{nzd(share)}</span></p>
                {preview.siblingsTotal !== null && preview.siblingsTotal > 0 && <p>Siblings stay the same. Family fee for the week: <span className="font-semibold">{nzd(Math.round((share + preview.siblingsTotal) * 100) / 100)}</span></p>}
                <p className="text-charcoal/70">Bookings and attendance stay as they are. A draft invoice isn&apos;t changed until it&apos;s reviewed in Weekly fees. Nothing is sent.</p>
              </div>
            );
          })()}
        </div>
      )}
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">{error}</p>}
    </div>
  );
}
