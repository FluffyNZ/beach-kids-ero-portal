"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { FUNDING_PART_KINDS, daysUntil, partLabel, partsTotal, round2 } from "@/lib/expenses/funding";
import { addFundingPeriod, clearFundingDeposit, confirmFundingDeposit, saveFundingParts, updateFundingPeriod } from "@/lib/actions/funding";
import type { FundingPeriodView } from "@/lib/data/funding";

function Note({ tone, children }: { tone: "error" | "ok" | "info"; children: React.ReactNode }) {
  const cls = tone === "error" ? "border-status-action/40 bg-status-actionBg" : tone === "ok" ? "border-status-ready/40 bg-status-readyBg" : "border-charcoal/10 bg-charcoal/[0.03]";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-3 py-2 text-sm text-charcoal ${cls}`}>
      {children}
    </p>
  );
}

function Deposit({ p, onDone }: { p: FundingPeriodView; onDone: (msg: string) => void }) {
  const [pick, setPick] = useState<string>(p.candidates.find((c) => c.ministry && !c.usedBy)?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (p.receipt) {
    return (
      <div className="flex flex-col gap-2" data-deposit="confirmed">
        <p className="text-sm text-charcoal">
          <span className="text-2xl font-semibold tabular-nums">{money(p.receipt.amount)}</span>{" "}
          <span className="text-charcoal/80">
            received {fmtDate(p.receipt.date)}
            {p.receipt.payerName ? ` from ${p.receipt.payerName}` : ""}
          </span>
        </p>
        <p className="text-xs text-charcoal/70">
          From the Xero bank feed. Confirmed{p.confirmedByName ? ` by ${p.confirmedByName}` : ""}
          {p.confirmedAt ? `, ${fmtDateTime(p.confirmedAt)}` : ""}.
        </p>
        <button
          type="button"
          className="self-start text-xs font-medium text-lilac-700 underline-offset-4 hover:underline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await clearFundingDeposit(p.id);
              if (!r.ok) return setError(r.error);
              onDone("The deposit is no longer confirmed for this period.");
            })
          }
        >
          Not the right deposit? Choose again
        </button>
        {error && <Note tone="error">{error}</Note>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-deposit="unconfirmed">
      <p className="text-sm text-charcoal">Which deposit was this period&apos;s funding payment? Earlydesk only suggests; check it against the funding notice.</p>
      {p.candidates.length === 0 ? (
        <Note tone="info">No money came into the bank account within a week of {fmtDate(p.paymentDate)}. Sync with Xero, or check the payment date.</Note>
      ) : (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">Deposits around {fmtDate(p.paymentDate)}</legend>
          {p.candidates.map((c) => (
            <label key={c.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm ${pick === c.id ? "border-lilac-600 bg-lilac-50" : "border-charcoal/10"} ${c.usedBy ? "opacity-60" : ""}`} data-candidate={c.id}>
              <input type="radio" name={`deposit-${p.id}`} value={c.id} checked={pick === c.id} disabled={!!c.usedBy} onChange={() => setPick(c.id)} />
              <span className="font-semibold tabular-nums">{money(c.amount)}</span>
              <span>{fmtDate(c.date)}</span>
              <span className="text-charcoal/80">{c.payerName ?? "No payee"}</span>
              {c.ministry && <StatusPill tone="ready">Looks like the Ministry</StatusPill>}
              {c.usedBy && <span className="text-xs text-charcoal/70">Used for {c.usedBy}</span>}
            </label>
          ))}
        </fieldset>
      )}
      {p.candidates.length > 0 && (
        <button
          type="button"
          className="btn-primary self-start"
          disabled={!pick || pending}
          data-confirm-deposit
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await confirmFundingDeposit({ periodId: p.id, receiptId: pick });
              if (!r.ok) return setError(r.error);
              onDone("Funding deposit confirmed.");
            })
          }
        >
          {pending ? "Saving…" : "Confirm this deposit"}
        </button>
      )}
      {error && <Note tone="error">{error}</Note>}
    </div>
  );
}

type PartRow = { kind: string; amount: string; notes: string };

function Breakdown({ p, onDone }: { p: FundingPeriodView; onDone: (msg: string) => void }) {
  const initial: PartRow[] = p.parts.length ? p.parts.map((x) => ({ kind: x.kind, amount: x.amount.toFixed(2), notes: x.notes ?? "" })) : [{ kind: "moe_advance", amount: "", notes: "" }, { kind: "moe_washup", amount: "", notes: "" }];
  const [rows, setRows] = useState<PartRow[]>(initial);
  const [open, setOpen] = useState(p.parts.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!p.receipt) return null;
  const parsed = rows.map((r) => ({ kind: r.kind, amount: Number(r.amount || 0), notes: r.notes }));
  const total = partsTotal(parsed.filter((r) => r.amount > 0));
  const diff = round2(p.receipt.amount - total);
  if (!open) {
    return (
      <button type="button" className="btn-secondary self-start" onClick={() => setOpen(true)} data-open-breakdown>
        Record the funding notice breakdown (optional)
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3" data-breakdown>
      <p className="text-sm font-medium text-charcoal">Funding notice breakdown</p>
      <p className="text-xs text-charcoal/70">From the funding notice in Pourato. Enter every amount as a positive number; a wash-up deduction is taken off. The parts must add up to the deposit.</p>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]" data-part-row={i}>
          <label className="sr-only" htmlFor={`kind-${p.id}-${i}`}>What it is</label>
          <select id={`kind-${p.id}-${i}`} className="input" value={r.kind} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
            {FUNDING_PART_KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor={`amt-${p.id}-${i}`}>Amount</label>
          <input id={`amt-${p.id}-${i}`} className="input tabular-nums" inputMode="decimal" placeholder="0.00" value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^0-9.]/g, "") } : x)))} />
          <label className="sr-only" htmlFor={`note-${p.id}-${i}`}>Note</label>
          <input id={`note-${p.id}-${i}`} className="input" placeholder="Note (optional)" value={r.notes} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)))} />
          <button type="button" className="btn-ghost px-2" aria-label="Remove this line" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setRows([...rows, { kind: "equity", amount: "", notes: "" }])}>
        + Add a line
      </button>
      <p className={`text-sm ${Math.abs(diff) < 0.005 ? "text-charcoal" : "font-medium text-charcoal"}`} data-breakdown-total>
        Parts: {money(total)} · deposit {money(p.receipt.amount)}
        {Math.abs(diff) < 0.005 ? " · adds up" : ` · ${money(Math.abs(diff))} ${diff > 0 ? "still to account for" : "too much"}`}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          data-save-breakdown
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await saveFundingParts({ periodId: p.id, parts: parsed.filter((x) => x.amount > 0) });
              if (!r.ok) return setError(r.error);
              onDone("Breakdown saved.");
            })
          }
        >
          Save breakdown
        </button>
      </div>
      {error && <Note tone="error">{error}</Note>}
      {p.parts.length > 0 && (
        <ul className="text-xs text-charcoal/70">
          {p.parts.map((x) => (
            <li key={x.id}>
              Saved: {partLabel(x.kind)} {money(x.amount)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DatesForm({ p, onDone }: { p: FundingPeriodView; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pay, setPay] = useState(p.paymentDate);
  const [next, setNext] = useState(p.nextPaymentDate ?? "");
  const [bal, setBal] = useState(p.openingBalance ? p.openingBalance.amount.toFixed(2) : "");
  const [balDate, setBalDate] = useState(p.openingBalance?.date ?? "");
  const [balSource, setBalSource] = useState(p.openingBalance?.source ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-edit-dates>
        Edit payment dates or opening balance
      </button>
    );
  return (
    <form
      className="grid grid-cols-1 gap-3 rounded-xl border border-charcoal/10 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await updateFundingPeriod({ periodId: p.id, paymentDate: pay, nextPaymentDate: next || null, openingBalance: bal.trim() ? Number(bal) : null, openingBalanceDate: balDate || null, openingBalanceSource: balSource || null });
          if (!r.ok) return setError(r.error);
          setOpen(false);
          onDone("Saved.");
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Payment date</span>
        <input type="date" className="input" value={pay} onChange={(e) => setPay(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Next payment date</span>
        <input type="date" className="input" value={next} onChange={(e) => setNext(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Verified opening balance (optional)</span>
        <input className="input tabular-nums" inputMode="decimal" placeholder="e.g. 12000.00" value={bal} onChange={(e) => setBal(e.target.value.replace(/[^0-9.\-]/g, ""))} />
        <span className="text-xs text-charcoal/70">The bank balance at the end of that day, checked on a statement. Leave blank if not checked.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Balance checked on</span>
        <input type="date" className="input" value={balDate} onChange={(e) => setBalDate(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="label">Checked against</span>
        <input className="input" placeholder="e.g. BNZ statement" value={balSource} onChange={(e) => setBalSource(e.target.value)} />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <div className="sm:col-span-2">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </form>
  );
}

export function FundingPeriods({ periods, today }: { periods: FundingPeriodView[]; today: string }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState(Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 11 ? 1 : 0));
  const [month, setMonth] = useState(3);
  const [pending, start] = useTransition();
  const done = (msg: string) => {
    setNotice(msg);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-4">
      {notice && <Note tone="ok">{notice}</Note>}
      {periods.length === 0 && <Note tone="info">No funding periods yet. Add the current one below.</Note>}
      <ul className="flex flex-col gap-4" aria-label="Funding periods">
        {periods.map((p) => {
          const current = p.periodStart <= today && p.periodEnd >= today;
          const toNext = p.nextPaymentDate ? daysUntil(today, p.nextPaymentDate) : null;
          return (
            <li key={p.id} className="card flex flex-col gap-4 p-5" data-period={p.label}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-charcoal">{p.label}</h2>
                  <p className="text-sm text-charcoal/70">
                    Funding months {fmtDate(p.periodStart)} to {fmtDate(p.periodEnd)} · paid {fmtDate(p.paymentDate)}
                    {p.nextPaymentDate ? ` · next payment ${fmtDate(p.nextPaymentDate)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {current && <StatusPill tone="ready">Current period</StatusPill>}
                  {current && toNext !== null && toNext >= 0 && <StatusPill tone="neutral">{toNext === 0 ? "Next payment today" : `${toNext} days to the next payment`}</StatusPill>}
                  {!p.receipt && <StatusPill tone="attention">Deposit not confirmed</StatusPill>}
                </div>
              </div>
              <Deposit p={p} onDone={done} />
              <Breakdown p={p} onDone={done} />
              {p.openingBalance && (
                <p className="text-sm text-charcoal" data-opening-balance>
                  Verified opening balance: <span className="font-semibold tabular-nums">{money(p.openingBalance.amount)}</span> on {fmtDate(p.openingBalance.date)}
                  {p.openingBalance.source ? ` (${p.openingBalance.source})` : ""}
                </p>
              )}
              {p.notes && <p className="text-xs text-charcoal/70">{p.notes}</p>}
              <DatesForm p={p} onDone={done} />
            </li>
          );
        })}
      </ul>
      <div className="card flex flex-col gap-3 p-5">
        <h2 className="text-base font-semibold text-charcoal">Add a funding period</h2>
        <p className="text-sm text-charcoal/70">Periods start in March, July or November. Past and future periods can be added; check the payment date against the Ministry&apos;s key dates.</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">Starts</span>
            <select className="input" value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Starting month">
              <option value={3}>March</option>
              <option value={7}>July</option>
              <option value={11}>November</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">Year</span>
            <input type="number" className="input w-28" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year" />
          </label>
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            data-add-period
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await addFundingPeriod({ year, month });
                if (!r.ok) return setError(r.error);
                done("Funding period added.");
              })
            }
          >
            Add period
          </button>
        </div>
        {error && <Note tone="error">{error}</Note>}
      </div>
    </div>
  );
}
