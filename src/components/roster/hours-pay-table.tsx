"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmHoursWorked } from "@/lib/actions/hours-worked";
import { WEEKDAY_KEYS, type WeekdayKey } from "@/lib/payroll-week";
import type { PayrollRow, PayrollWeekData } from "@/lib/data/payroll-week";

const h = (n: number | null) => (n === null ? "—" : n === 0 ? "–" : String(n));
const dayFmt = (d: string) => new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

const COLS: Array<{ key: keyof PayrollRow; label: string; hint?: string }> = [
  { key: "rostered", label: "Rostered" },
  { key: "annual", label: "Annual leave" },
  { key: "sick", label: "Sick leave" },
  { key: "stat", label: "Stat holidays taken" },
  { key: "phWorked", label: "Public holidays worked" },
  { key: "alt", label: "Alternative holidays" },
  { key: "unpaid", label: "Unpaid leave" },
];

/** Roster → Hours & pay: each person's week in Smartly's categories, and
 * where the hours worked are confirmed. */
export function HoursPayTable({ data }: { data: PayrollWeekData }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const unconfirmed = data.rows.filter((r) => !r.verified && r.rostered > 0);

  const saveAll = () =>
    startT(async () => {
      setError(null);
      const r = await confirmHoursWorked(
        data.weekStart,
        unconfirmed.map((row) => ({ staffId: row.staffId, hours: Object.fromEntries(row.days.map((d) => [d.key, d.rostered])) as Record<WeekdayKey, number> }))
      );
      if (!r.ok) return setError(r.error);
      setConfirmAll(false);
      router.refresh();
    });

  const csv = () => {
    const head = ["Staff member", "Hours worked (confirmed)", ...COLS.map((c) => c.label), "Total paid hours", "Hours worked confirmed"];
    const lines = data.rows.map((r) => [r.name, r.worked ?? "", ...COLS.map((c) => r[c.key] as number), r.totalPaid, r.verified ? "Yes" : "No (rostered hours used)"]);
    const text = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = `hours-and-pay-${data.weekStart}.csv`;
    a.click();
  };

  return (
    <div className="flex flex-col gap-3">
      {!data.ready && (
        <p className="card px-4 py-3 text-sm text-charcoal" data-hours-not-ready>
          Confirming hours worked needs the latest database update (migration 0117). Until then, the totals use rostered hours.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-charcoal/70">
          Hours worked confirmed for {data.totals.confirmedCount} of {data.rows.filter((r) => r.rostered > 0 || r.verified).length} people rostered this week.
        </p>
        <div className="flex flex-wrap gap-2">
          {data.ready && unconfirmed.length > 0 &&
            (confirmAll ? (
              <span className="flex items-center gap-2 text-sm">
                Confirm {unconfirmed.length} {unconfirmed.length === 1 ? "person" : "people"} as worked exactly as rostered?
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={pending} onClick={saveAll} data-hours-confirm-all-yes>
                  Yes, confirm
                </button>
                <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setConfirmAll(false)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setConfirmAll(true)} data-hours-confirm-all>
                Confirm all as rostered ({unconfirmed.length})
              </button>
            ))}
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={csv} data-hours-csv>
            Download CSV
          </button>
        </div>
      </div>
      {error && (
        <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action" role="alert">
          {error}
        </p>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[980px] text-left text-sm" data-hours-table>
          <thead className="bg-canvas text-xs text-charcoal/70">
            <tr>
              <th className="px-4 py-2.5 font-medium">Staff member</th>
              <th className="px-2 py-2.5 font-medium">Hours worked</th>
              {COLS.map((c) => (
                <th key={c.key} className="px-2 py-2.5 font-medium">
                  {c.label}
                </th>
              ))}
              <th className="px-2 py-2.5 font-semibold text-charcoal">Total paid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {data.rows.map((r) => (
              <Fragment key={r.staffId}>
                <tr data-hours-row={r.name}>
                  <td className="px-4 py-2.5 align-top">
                    <span className="block font-medium text-charcoal">{r.name}</span>
                    <span className="text-xs text-charcoal/60">{r.roomName ?? "No usual room"}</span>
                    {r.flags.map((f) => (
                      <span key={f} className="mt-1 block max-w-[18rem] text-xs text-charcoal" data-hours-flag>
                        ⚠ {f}
                      </span>
                    ))}
                  </td>
                  <td className="px-2 py-2.5 align-top tabular-nums">
                    {r.verified ? (
                      <span className="font-medium text-charcoal" data-hours-worked>
                        {h(r.worked)} <span className="text-status-ready">✓</span>
                      </span>
                    ) : (
                      <span className="text-xs text-charcoal/60" data-hours-worked>
                        Not verified
                      </span>
                    )}
                    {data.ready && (r.rostered > 0 || r.verified) && (
                      <button type="button" className="mt-1 block text-xs font-medium text-lilac-700 underline underline-offset-2" onClick={() => setOpen(open === r.staffId ? null : r.staffId)} data-hours-check>
                        {r.verified ? "Change" : "Check and confirm"}
                      </button>
                    )}
                  </td>
                  {COLS.map((c) => (
                    <td key={c.key} className="px-2 py-2.5 align-top tabular-nums text-charcoal/80" data-col={c.key}>
                      {h(r[c.key] as number)}
                    </td>
                  ))}
                  <td className="px-2 py-2.5 align-top font-semibold tabular-nums text-charcoal" data-col="totalPaid">
                    {h(r.totalPaid)}
                    {!r.verified && r.totalPaid > 0 && <span className="block text-[11px] font-normal text-charcoal/60">uses rostered hours</span>}
                  </td>
                </tr>
                {open === r.staffId && (
                  <tr>
                    <td colSpan={COLS.length + 3} className="bg-canvas px-4 py-3">
                      <ConfirmForm row={r} weekStart={data.weekStart} onDone={() => setOpen(null)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-charcoal/20 font-semibold text-charcoal">
            <tr>
              <td className="px-4 py-2.5">Total</td>
              <td className="px-2 py-2.5 tabular-nums" data-total="worked">
                {h(data.totals.worked)}
              </td>
              {COLS.map((c) => (
                <td key={c.key} className="px-2 py-2.5 tabular-nums" data-total={c.key}>
                  {h(data.totals[c.key as keyof typeof data.totals] as number)}
                </td>
              ))}
              <td className="px-2 py-2.5 tabular-nums" data-total="totalPaid">
                {h(data.totals.totalPaid)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function ConfirmForm({ row, weekStart, onDone }: { row: PayrollRow; weekStart: string; onDone: () => void }) {
  const router = useRouter();
  const [hours, setHours] = useState<Record<WeekdayKey, string>>(
    Object.fromEntries(row.days.map((d) => [d.key, String(row.confirmed ? row.confirmed[d.key] : d.rostered)])) as Record<WeekdayKey, string>
  );
  const [notes, setNotes] = useState(row.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const save = () =>
    startT(async () => {
      setError(null);
      const r = await confirmHoursWorked(weekStart, [{ staffId: row.staffId, hours: Object.fromEntries(WEEKDAY_KEYS.map((k) => [k, row.days.find((d) => d.key === k)?.phWorked ? 0 : hours[k] === "" ? NaN : Number(hours[k])])) as Record<WeekdayKey, number>, notes }]);
      if (!r.ok) return setError(r.error);
      router.refresh();
      onDone();
    });
  return (
    <div className="flex flex-col gap-3 text-sm" data-hours-form>
      <p className="text-charcoal/80">
        Hours {row.name.split(" ")[0]} actually worked each day, as paid hours (a 30-minute unpaid break comes off days over 5 hours). They start as rostered; change any that were different.
      </p>
      <div className="grid grid-cols-5 gap-2">
        {row.days.map((d) => (
          <label key={d.key} className="flex flex-col gap-1">
            <span className="text-xs font-medium text-charcoal">{dayFmt(d.date)}</span>
            <input type="number" inputMode="decimal" min="0" max="24" step="0.25" className="input py-1" value={d.phWorked ? "0" : hours[d.key]} disabled={d.phWorked} onChange={(e) => setHours((x) => ({ ...x, [d.key]: e.target.value }))} data-hours-day={d.key} />
            <span className="text-[11px] text-charcoal/60">
              {d.phWorked ? "PH Worked: counted there" : d.label ?? (d.rostered ? `rostered ${d.rostered}` : "not rostered")}
            </span>
          </label>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-charcoal">Note (optional)</span>
        <input className="input py-1" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: stayed late Wednesday for a family meeting" />
      </label>
      {error && (
        <p className="rounded-lg bg-status-actionBg px-3 py-2 text-status-action" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={pending} onClick={save} data-hours-confirm>
          {pending ? "Saving…" : "Confirm hours worked"}
        </button>
      </div>
    </div>
  );
}
