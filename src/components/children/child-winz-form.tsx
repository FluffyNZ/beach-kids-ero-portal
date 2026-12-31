"use client";

// WINZ Childcare Subsidy on a child's Fees tab (p213). No subsidy shows one
// button, "Add WINZ". A subsidy on file shows the amount on file, the amount
// used this week (never more than the fee) and its renewal, with Edit and a
// separate, confirmed Remove. Saved is only shown once the server confirms it.

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ChildWinzSubsidy } from "@/lib/types";
import type { WinzResult } from "@/lib/actions/children";
import { formatNzDate } from "@/lib/child-format";
import { formatCurrency } from "@/lib/utils";

type Fields = { caregiver_name?: string | null; weekly_cca_hours?: number | null; weekly_payment?: number | null; renewal_date?: string | null; notes?: string | null };

export function ChildWinzForm({
  subsidy,
  appliedThisWeek,
  weekText,
  onSave,
  onRemove,
  startOpen = false,
}: {
  subsidy: ChildWinzSubsidy | null;
  /** What the fee calculation used for the week on show; null when the fee isn't known. */
  appliedThisWeek: number | null;
  weekText: string;
  onSave: (fields: Fields) => Promise<WinzResult>;
  onRemove: (expectedWeekly: number) => Promise<WinzResult>;
  startOpen?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const has = Boolean(subsidy && subsidy.weekly_payment !== null && Number(subsidy.weekly_payment) > 0);
  const [mode, setMode] = useState<"view" | "edit" | "remove">(startOpen ? "edit" : "view");
  const [caregiver, setCaregiver] = useState(subsidy?.caregiver_name ?? "");
  const [hours, setHours] = useState(subsidy?.weekly_cca_hours !== null && subsidy?.weekly_cca_hours !== undefined ? String(subsidy.weekly_cca_hours) : "");
  const [payment, setPayment] = useState(subsidy?.weekly_payment !== null && subsidy?.weekly_payment !== undefined ? String(subsidy.weekly_payment) : "");
  const [renewal, setRenewal] = useState(subsidy?.renewal_date ?? "");
  const [notes, setNotes] = useState(subsidy?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const label = "mb-1.5 block text-sm font-medium text-charcoal";

  const save = () => {
    setError(null);
    setDone(null);
    const pay = payment.trim() === "" ? NaN : Number(payment);
    if (!Number.isFinite(pay) || pay <= 0) return setError("Enter the weekly WINZ payment, more than $0.");
    const h = hours.trim() === "" ? null : Number(hours);
    if (h !== null && (!Number.isFinite(h) || h < 0)) return setError("Weekly hours must be 0 or more.");
    start(async () => {
      const r = await onSave({ caregiver_name: caregiver.trim() || null, weekly_cca_hours: h, weekly_payment: pay, renewal_date: renewal || null, notes: notes.trim() || null }).catch(() => ({ ok: false as const, error: "That couldn't be saved. Check your connection, then refresh to see what's on file." }));
      if (!r.ok) return setError(r.error);
      setDone(r.message);
      setMode("view");
      router.refresh();
    });
  };
  const remove = () => {
    setError(null);
    setDone(null);
    start(async () => {
      const r = await onRemove(Number(subsidy?.weekly_payment ?? 0)).catch(() => ({ ok: false as const, error: "That couldn't be removed. Check your connection, then refresh to see what's on file." }));
      if (!r.ok) return setError(r.error);
      setDone(r.message);
      setMode("view");
      setPayment("");
      setCaregiver("");
      setHours("");
      setRenewal("");
      setNotes("");
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3" data-winz={has ? "on-file" : "none"}>
      {done && <p role="status" className="rounded-xl bg-status-readyBg px-3.5 py-2.5 text-sm font-medium text-charcoal" data-winz-saved>{done}</p>}
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal" data-winz-error>{error}</p>}
      {mode === "view" && !has && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-charcoal/70">No WINZ subsidy on file.</p>
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setDone(null); setMode("edit"); }} data-winz-add>Add WINZ</button>
        </div>
      )}
      {mode === "view" && has && subsidy && (
        <>
          <dl className="divide-y divide-charcoal/10 text-sm text-charcoal">
            <div className="flex items-baseline justify-between gap-3 py-2.5"><dt>On file</dt><dd className="font-semibold tabular-nums" data-winz-on-file>{formatCurrency(Number(subsidy.weekly_payment))} a week</dd></div>
            <div className="flex items-baseline justify-between gap-3 py-2.5">
              <dt>Used for {weekText}<span className="block text-[13px] text-charcoal/70">Never more than the fee for the week</span></dt>
              <dd className="font-semibold tabular-nums" data-winz-applied>{appliedThisWeek === null ? "—" : formatCurrency(appliedThisWeek)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-2.5"><dt>Renewal</dt><dd className="font-semibold">{subsidy.renewal_date ? formatNzDate(subsidy.renewal_date) : "Not recorded"}</dd></div>
            {subsidy.caregiver_name && <div className="flex items-baseline justify-between gap-3 py-2.5"><dt>Caregiver</dt><dd className="font-semibold">{subsidy.caregiver_name}</dd></div>}
          </dl>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setDone(null); setMode("edit"); }} data-winz-edit>Edit</button>
            <button type="button" className="min-h-[44px] rounded-xl px-3 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => { setDone(null); setMode("remove"); }} data-winz-remove>Remove subsidy</button>
          </div>
        </>
      )}
      {mode === "remove" && subsidy && (
        <div className="flex flex-col gap-3 rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" role="group" aria-label="Remove WINZ subsidy">
          <p><span className="font-semibold">Remove the {formatCurrency(Number(subsidy.weekly_payment))} a week subsidy?</span> Fees from now on are worked out without it. Invoices already issued keep their amounts, and drafts aren&apos;t changed until they&apos;re reviewed in Weekly fees.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setMode("view")} disabled={pending}>Keep it</button>
            <button type="button" className="btn-primary min-h-[44px]" onClick={remove} disabled={pending} data-winz-remove-confirm>{pending ? "Removing…" : "Remove subsidy"}</button>
          </div>
        </div>
      )}
      {mode === "edit" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor={`${id}-pay`}>Weekly payment ($)</label>
            <input id={`${id}-pay`} className="input h-11" inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} data-winz-payment />
          </div>
          <div>
            <label className={label} htmlFor={`${id}-ren`}>Renewal date</label>
            <input id={`${id}-ren`} type="date" className="input h-11" value={renewal} onChange={(e) => setRenewal(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor={`${id}-care`}>Caregiver name</label>
            <input id={`${id}-care`} className="input h-11" value={caregiver} onChange={(e) => setCaregiver(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor={`${id}-hrs`}>Weekly subsidised hours</label>
            <input id={`${id}-hrs`} className="input h-11" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor={`${id}-notes`}>Notes</label>
            <input id={`${id}-notes`} className="input h-11" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <p className="text-[13px] text-charcoal/70 sm:col-span-2">The amount on file stays as entered. Each week only uses as much as that week&apos;s fee.</p>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setError(null); setMode("view"); }} disabled={pending}>Cancel</button>
            <button type="button" className="btn-primary min-h-[44px]" onClick={save} disabled={pending} data-winz-save>{pending ? "Saving…" : has ? "Save subsidy" : "Add WINZ"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
