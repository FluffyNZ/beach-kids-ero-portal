"use client";

// Statements and overdue reminders for the ticked families. Always: check
// the list (who gets what, who is left out and why), optionally send
// yourself a test, then confirm. Families are sent one at a time and any
// that fail are listed with a Retry.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency } from "@/lib/utils";
import { fmtRange } from "@/lib/finance-format";
import { sendPeriodStatement } from "@/lib/actions/statements";
import {
  prepareBulkStatements,
  prepareOverdueReminders,
  sendOverdueReminder,
  sendOverdueReminderTest,
  sendStatementTest,
  listFamilyTestAddresses,
  type BulkRow,
} from "@/lib/actions/family-comms";

export type StatementPeriod = { key: string; label: string; from: string; to: string };
type Mode = "statements" | "reminders";
type Outcome = { id: string; name: string; ok: boolean; message: string };

export function FamilyBulkActions({ ids, periods, onClear }: { ids: string[]; periods: StatementPeriod[]; onClear: () => void }) {
  const router = useRouter();
  const busy = useRef(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [periodKey, setPeriodKey] = useState(periods.find((p) => p.key === "last_month")?.key ?? periods[0]?.key);
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [testTo, setTestTo] = useState<string>("");
  const [addresses, setAddresses] = useState<string[]>([]);
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null);
  const period = periods.find((p) => p.key === periodKey) ?? periods[0];

  useEffect(() => {
    if (!mode || addresses.length) return;
    listFamilyTestAddresses().then((a) => {
      setAddresses(a);
      setTestTo(a[0] ?? "");
    });
  }, [mode, addresses.length]);

  function open(m: Mode) {
    setMode(m);
    setRows(null);
    setError(null);
    setOutcomes(null);
    setTestNote(null);
    if (m === "reminders") check("reminders");
  }

  async function check(m: Mode = mode!) {
    setLoading(true);
    setError(null);
    setOutcomes(null);
    setTestNote(null);
    const res = m === "statements" ? await prepareBulkStatements(ids, period.from, period.to) : await prepareOverdueReminders(ids);
    setLoading(false);
    if (!res.ok) return setError(res.error);
    setRows(res.rows);
  }

  const sendable = (rows ?? []).filter((r) => !r.skip && r.recipient);
  // Held for a person to look at first (credit on the account, a payment waiting to be matched, or a check that failed).
  const held = (rows ?? []).filter((r) => r.skip && r.hold);
  const skipped = (rows ?? []).filter((r) => r.skip && !r.hold);
  const noun = mode === "statements" ? "statement" : "reminder";
  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;

  async function send(list: BulkRow[]) {
    if (busy.current || !mode) return;
    busy.current = true;
    const done: Outcome[] = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      setProgress(`Sending ${i + 1} of ${list.length}…`);
      const res =
        mode === "statements"
          ? await sendPeriodStatement({ billPayerId: r.billPayerId, from: period.from, to: period.to, expectedRecipient: r.recipient!, expectedClosing: r.amount, noRepeatMinutes: 60 })
          : await sendOverdueReminder({ billPayerId: r.billPayerId, expectedRecipient: r.recipient!, expectedOverdue: r.amount });
      done.push({ id: r.billPayerId, name: r.name, ok: res.success, message: res.success ? `Sent to ${res.recipient}` : res.error });
    }
    busy.current = false;
    setProgress(null);
    setOutcomes((prev) => {
      // A retry replaces the earlier result for those families.
      const keep = (prev ?? []).filter((o) => !done.some((d) => d.id === o.id));
      return [...keep, ...done];
    });
    router.refresh();
  }

  async function test() {
    const first = sendable[0];
    if (!first || !testTo) return;
    setTestNote(null);
    const res = mode === "statements" ? await sendStatementTest(first.billPayerId, period.from, period.to, testTo) : await sendOverdueReminderTest(first.billPayerId, testTo);
    setTestNote(res.success ? { ok: true, text: `Test of ${first.name}’s ${noun} sent to ${res.recipient}. Nothing was sent to the family.` } : { ok: false, text: res.error });
  }

  const failed = (outcomes ?? []).filter((o) => !o.ok);
  const retryRows = (rows ?? []).filter((r) => failed.some((f) => f.id === r.billPayerId));

  return (
    <div className="flex flex-col gap-3 border-b border-charcoal/10 bg-lilac-50/60 px-4 py-3 sm:px-5" data-family-bulk>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-charcoal" data-family-ticked>
          {ids.length} ticked
        </span>
        <button type="button" className="btn-secondary" onClick={() => open("statements")} data-bulk-statements>
          Send statements…
        </button>
        <button type="button" className="btn-secondary" onClick={() => open("reminders")} data-bulk-reminders>
          Send overdue reminders…
        </button>
        <button type="button" className="text-sm font-medium text-lilac-700 hover:underline" onClick={() => { setMode(null); onClear(); }}>
          Clear
        </button>
      </div>

      {mode && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-3 sm:p-4" data-bulk-panel={mode}>
          <h3 className="text-sm font-semibold text-charcoal">{mode === "statements" ? "Send statements" : "Send overdue reminders"}</h3>
          {mode === "statements" && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm text-charcoal">
                Period
                <select id="bulk-period" className="input" value={periodKey} onChange={(e) => { setPeriodKey(e.target.value); setRows(null); }}>
                  {periods.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label} ({fmtRange(p.from, p.to)})
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn-secondary" onClick={() => check()} disabled={loading} data-bulk-check>
                {rows ? "Check again" : "Check who gets one"}
              </button>
            </div>
          )}
          {mode === "reminders" && (
            <p className="text-xs text-charcoal/70">For each family: their overdue invoices, what&apos;s still owed on each, and how to pay. Families reminded in the last 7 days are left out.</p>
          )}
          {loading && <p className="text-sm text-charcoal/70">Checking…</p>}
          {error && (
            <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
              {error}
            </p>
          )}

          {rows && !outcomes && (
            <>
              <div data-bulk-sendable>
                <p className="text-sm font-medium text-charcoal">
                  {sendable.length ? `${plural(sendable.length)} will be emailed` : `No ${noun}s to send`}
                  {mode === "statements" && sendable.length ? ` for ${fmtRange(period.from, period.to)}` : ""}
                </p>
                {sendable.length > 0 && (
                  <ul className="mt-1 divide-y divide-charcoal/10 text-sm">
                    {sendable.map((r) => (
                      <li key={r.billPayerId} className="flex flex-wrap justify-between gap-x-3 py-1.5" data-bulk-row={r.name}>
                        <span className="text-charcoal">
                          {r.name} <span className="text-charcoal/70">· {r.recipient}</span>
                        </span>
                        <span className="tabular-nums text-charcoal">
                          {mode === "statements" ? `Closing ${formatCurrency(r.amount)}` : `${formatCurrency(r.amount)} overdue${r.invoices && r.invoices > 1 ? ` (${r.invoices} invoices)` : ""}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {held.length > 0 && (
                <div data-bulk-held className="rounded-xl border border-lilac-200 bg-lilac-50 px-3 py-2">
                  <p className="text-sm font-medium text-charcoal">On hold for review ({held.length})</p>
                  <p className="text-xs text-charcoal/70">No reminder goes to these families until someone has looked at their account.</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-charcoal/80">
                    {held.map((r) => (
                      <li key={r.billPayerId} data-bulk-hold={r.name} className="flex flex-wrap justify-between gap-x-3">
                        <span>
                          <span className="font-medium text-charcoal">{r.name}</span>: {(r.skip ?? "").replace(/^On hold: /, "")}
                        </span>
                        <a href={`/finances/clients/${r.billPayerId}`} className="shrink-0 font-medium text-lilac-700 underline-offset-2 hover:underline">
                          {r.hold === "payment" ? "View account" : r.hold === "credit" ? "Review credit" : "View account"}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {skipped.length > 0 && (
                <div data-bulk-skipped>
                  <p className="text-sm font-medium text-charcoal">Not sent ({skipped.length})</p>
                  <ul className="mt-1 text-sm text-charcoal/80">
                    {skipped.map((r) => (
                      <li key={r.billPayerId} data-bulk-skip={r.name}>
                        {r.name}: {r.skip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {sendable.length > 0 && (
                <>
                  <div className="flex flex-wrap items-end gap-2 border-t border-charcoal/10 pt-3">
                    <label className="flex flex-col gap-1 text-sm text-charcoal">
                      Send a test of {sendable[0].name}&apos;s {noun} to
                      <select className="input" value={testTo} onChange={(e) => setTestTo(e.target.value)} data-bulk-test-to>
                        {addresses.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="btn-secondary" onClick={test} disabled={!testTo} data-bulk-test>
                      Send test
                    </button>
                  </div>
                  {testNote && (
                    <p role="status" className={testNote.ok ? "rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" : "rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal"}>
                      {testNote.text}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" onClick={() => send(sendable)} disabled={Boolean(progress)} data-bulk-send>
                      {progress ?? `Email ${plural(sendable.length)}`}
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => setMode(null)} disabled={Boolean(progress)}>
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {outcomes && (
            <div className="flex flex-col gap-2" data-bulk-result>
              <p className="text-sm font-medium text-charcoal">
                {outcomes.filter((o) => o.ok).length} sent{failed.length ? `, ${failed.length} not sent` : ""}.
              </p>
              <ul className="text-sm">
                {outcomes.map((o) => (
                  <li key={o.id} className={o.ok ? "text-charcoal" : "text-status-action"} data-bulk-outcome={o.ok ? "sent" : "failed"}>
                    {o.name}: {o.message}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {retryRows.length > 0 && (
                  <button type="button" className="btn-primary" onClick={() => send(retryRows)} disabled={Boolean(progress)} data-bulk-retry>
                    {progress ?? `Retry ${retryRows.length}`}
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={() => { setMode(null); onClear(); }}>
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
