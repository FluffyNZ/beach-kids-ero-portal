"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyFamilyCredit } from "@/lib/actions/family-billing";
import { formatCurrency } from "@/lib/utils";

/** Puts the family's credit onto their unpaid invoices, oldest first. Their balance doesn't change. */
export function ApplyCreditButton({ billPayerId, credit }: { billPayerId: string; credit: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col items-start gap-1" data-apply-credit>
      <button
        type="button"
        className="btn-secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await applyFamilyCredit(billPayerId);
            setMsg(r.ok ? { ok: true, text: r.applied > 0 ? `${formatCurrency(r.applied)} of credit applied to unpaid invoices.` : "Nothing to apply it to." } : { ok: false, text: r.error });
            if (r.ok) router.refresh();
          })
        }
      >
        {pending ? "Applying…" : `Apply ${formatCurrency(credit)} credit to unpaid invoices`}
      </button>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-xs text-charcoal/70" : "text-xs text-status-action"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
