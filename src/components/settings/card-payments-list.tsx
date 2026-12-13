import type { CardPaymentRow } from "@/lib/data/card-payments";

const nzd = (n: number) => `$${n.toFixed(2)}`;
const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "");
const STATUS: Record<CardPaymentRow["status"], string> = { created: "Starting", open: "Open", paid: "Paid", expired: "Expired", failed: "Failed", refunded: "Refunded" };

/** Recent card payments under Settings → Invoices & payments: tests while trying it out, then real ones, with anything a person should look at called out. */
export function CardPaymentsList({ rows }: { rows: CardPaymentRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mt-4 border-t border-charcoal/10 pt-3" data-card-payments>
      <h3 className="text-sm font-medium text-charcoal">Recent card payments</h3>
      <ul className="mt-2 divide-y divide-charcoal/10 text-sm text-charcoal">
        {rows.map((r) => (
          <li key={r.id} className="py-2" data-card-payment={r.status} data-card-test={r.test ? "yes" : "no"}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>
                <span className="font-medium">{r.invoiceNumber ?? "Invoice"}</span>
                <span className="text-charcoal/70"> · {when(r.paidAt ?? r.createdAt)}</span>
                {r.test && <span className="ml-2 rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-medium">Test</span>}
              </span>
              <span className="tabular-nums">
                {STATUS[r.status]} · {nzd(r.amount)} + {nzd(r.surcharge)} card fee
              </span>
            </div>
            <p className="text-xs text-charcoal/70">
              {[r.card, r.cardCountry && r.cardCountry !== "NZ" ? `card from ${r.cardCountry}` : null, r.stripeFee != null ? `Stripe kept ${nzd(r.stripeFee)}` : null, r.refundedAmount > 0 ? `${nzd(r.refundedAmount)} refunded` : null, r.test ? "no money moved, no balance changed" : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {r.needsAttention && r.attentionReason && (
              <p role="note" className="mt-1 rounded-lg border border-status-attention/40 bg-status-attentionBg px-2 py-1 text-xs text-charcoal" data-card-attention>
                {r.attentionReason}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
