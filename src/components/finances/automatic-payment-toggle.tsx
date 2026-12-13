"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setFamilyAutomaticPayment } from "@/lib/actions/billing-settings";

/** Notes that this family pays by automatic payment, so their invoice
 * emails say so instead of asking them to pay again. It changes no
 * balance and doesn't mark anything as paid. */
export function AutomaticPaymentToggle({ billPayerId, on }: { billPayerId: string; on: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState(on);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1" data-ap-toggle>
      <label className="flex items-start gap-2 text-sm text-charcoal">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
          checked={checked}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setChecked(next);
            setError(null);
            start(async () => {
              const r = await setFamilyAutomaticPayment(billPayerId, next);
              if (!r.ok) {
                setChecked(!next);
                setError(r.error);
              } else router.refresh();
            });
          }}
        />
        <span>
          Pays by automatic payment
          <span className="block text-xs text-charcoal/70">Their invoice emails then say “if your automatic payment covers this, you’re all sorted”. Nothing is marked as paid.</span>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-xs text-status-action">
          {error}
        </p>
      )}
    </div>
  );
}
