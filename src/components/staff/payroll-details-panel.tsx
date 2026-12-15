"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { savePayrollDetails } from "@/lib/actions/payroll";
import { maskBankAccount, maskIrd } from "@/lib/payroll/details";

/** Staff profile → Leave → Payroll details (0118). Admin only: IRD number
 * and bank account as in Smartly, hidden until Show is pressed. */
export function PayrollDetailsPanel({ staffId, ready, ird, bank }: { staffId: string; ready: boolean; ird: string | null; bank: string | null }) {
  const router = useRouter();
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState(false);
  const [irdIn, setIrdIn] = useState(ird ?? "");
  const [bankIn, setBankIn] = useState(bank ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startT] = useTransition();

  if (!ready) {
    return (
      <Panel title="Payroll details" bodyClassName="px-5 pb-5">
        <p className="text-sm text-charcoal/70" data-payroll-details-not-ready>
          IRD numbers and bank accounts need the latest database update (migration 0118).
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="Payroll details"
      description="As in Smartly. Only admin logins can see these; they're never on the roster, in emails or in exports."
      headerAction={
        !editing && (ird || bank) ? (
          <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShown((s) => !s)} data-payroll-details-show>
            {shown ? "Hide" : "Show"}
          </button>
        ) : null
      }
      bodyClassName="px-5 pb-5"
    >
      {editing ? (
        <form
          className="flex flex-col gap-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startT(async () => {
              const r = await savePayrollDetails(staffId, { ird: irdIn, bank: bankIn });
              if (!r.ok) return setError(r.error);
              setEditing(false);
              setShown(false);
              router.refresh();
            });
          }}
          data-payroll-details-form
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-medium">IRD number</span>
              <input className="input" autoComplete="off" value={irdIn} onChange={(e) => setIrdIn(e.target.value)} placeholder="123-456-789" data-payroll-ird />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Bank account</span>
              <input className="input" autoComplete="off" value={bankIn} onChange={(e) => setBankIn(e.target.value)} placeholder="12-3456-1234567-00" data-payroll-bank />
            </label>
          </div>
          {error && (
            <p className="rounded-lg bg-status-actionBg px-3 py-2 text-status-action" role="alert" data-payroll-details-error>
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setError(null); setIrdIn(ird ?? ""); setBankIn(bank ?? ""); }}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={pending} data-payroll-details-save>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" data-payroll-details>
            <dt className="text-charcoal/70">IRD number</dt>
            <dd className="font-medium tabular-nums text-charcoal" data-payroll-ird-value>
              {ird ? (shown ? ird : maskIrd(ird)) : "Not recorded"}
            </dd>
            <dt className="text-charcoal/70">Bank account</dt>
            <dd className="font-medium tabular-nums text-charcoal" data-payroll-bank-value>
              {bank ? (shown ? bank : maskBankAccount(bank)) : "Not recorded"}
            </dd>
          </dl>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setEditing(true)} data-payroll-details-edit>
            {ird || bank ? "Change" : "Add"}
          </button>
        </div>
      )}
    </Panel>
  );
}
