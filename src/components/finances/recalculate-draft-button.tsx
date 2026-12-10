"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recalculateDraftInvoice } from "@/lib/actions/invoices";

/** Recalculates one DRAFT invoice from the current fee agreements. */
export function RecalculateDraftButton({ invoiceId, className = "btn-secondary h-9 px-3" }: { invoiceId: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        disabled={pending}
        data-recalculate={invoiceId}
        onClick={() =>
          start(async () => {
            setMsg(null);
            try {
              const r = await recalculateDraftInvoice(invoiceId);
              setMsg({
                ok: true,
                text: r.held ? "Recalculated — still flagged: a 20 Hours ECE allocation isn't confirmed or a fee needs checking." : `Recalculated — ${new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" }).format(r.total)}. Ready to send.`,
              });
              router.refresh();
            } catch (e) {
              setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't recalculate." });
            }
          })
        }
      >
        {pending ? "Recalculating…" : "Recalculate draft"}
      </button>
      {msg && (
        <span role={msg.ok ? "status" : "alert"} className="text-xs text-charcoal">
          {msg.text}
        </span>
      )}
    </span>
  );
}
