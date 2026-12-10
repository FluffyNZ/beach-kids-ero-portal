"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { cn } from "@/lib/utils";
import {
  amountOnlyHints,
  familyMatchesSearch,
  money,
  possibleManualDuplicates,
  previewApproval,
  proposeAllocation,
  round2,
  suggestFamilies,
  type FeeFamily,
  type FeeReceipt,
  type ManualRecord,
  type Suggestion,
} from "@/lib/fees/matching";
import {
  approveFeePayment,
  keepFeePaymentAfterChange,
  linkFeePayment,
  reverseFeePayment,
  setFeeReceiptNotFees,
} from "@/lib/actions/fee-payments";
import type { FeeApprovalRecord } from "@/lib/data/fee-payments";

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export const LEVEL_LABEL: Record<Suggestion["level"], string> = { strong: "Strong match", likely: "Likely match", possible: "Possible" };
export const LEVEL_TONE: Record<Suggestion["level"], "ready" | "attention" | "neutral"> = { strong: "ready", likely: "attention", possible: "neutral" };

export function sourceLabel(r: FeeReceipt): string {
  if (r.source === "invoice_payment") return `Payment on Xero invoice${r.xeroInvoiceNumber ? ` ${r.xeroInvoiceNumber}` : ""}`;
  const t = (r.xeroType ?? "").toUpperCase();
  if (t === "RECEIVE-OVERPAYMENT") return "Xero overpayment received";
  if (t === "RECEIVE-PREPAYMENT") return "Xero prepayment received";
  if (t.endsWith("TRANSFER")) return "Xero bank transfer";
  if (t.startsWith("SPEND")) return "Xero spend money";
  return "Xero receive money";
}

function PaymentFacts({ r }: { r: FeeReceipt }) {
  return (
    <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-4 py-3 text-sm">
      <dt className="text-charcoal/70">Amount</dt>
      <dd className="text-base font-semibold text-charcoal">{money(r.amount)}</dd>
      <dt className="text-charcoal/70">Date</dt>
      <dd className="text-charcoal">{fmtDate(r.date)}</dd>
      <dt className="text-charcoal/70">Payer</dt>
      <dd className="break-words text-charcoal">{r.payerName ?? "—"}</dd>
      <dt className="text-charcoal/70">Reference</dt>
      <dd className="break-words text-charcoal">{r.reference ?? "—"}</dd>
      {r.details && (
        <>
          <dt className="text-charcoal/70">Details</dt>
          <dd className="break-words text-charcoal">{r.details}</dd>
        </>
      )}
      <dt className="text-charcoal/70">From</dt>
      <dd className="text-charcoal/80">
        {sourceLabel(r)}
        {r.xeroStatus && r.xeroStatus.toUpperCase() !== "AUTHORISED" ? ` · ${r.xeroStatus.toLowerCase()}` : ""}
      </dd>
    </dl>
  );
}

function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
      {message}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Pending payment: choose family, split, preview, approve (or link / not fees)

export function ReviewPaymentDrawer({
  receipt,
  families,
  manual,
  onClose,
}: {
  receipt: FeeReceipt;
  families: FeeFamily[];
  manual: ManualRecord[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // One key per opened review: a double click or retry sends the same key,
  // so the database applies the approval once.
  const requestKey = useMemo(() => newKey(), [receipt.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggestions = useMemo(() => suggestFamilies(receipt, families), [receipt, families]);
  const familyById = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const first = suggestions[0] && suggestions[0].level !== "possible" && suggestions.filter((s) => s.level === suggestions[0].level).length === 1 ? suggestions[0] : null;
  const [familyId, setFamilyId] = useState<string | null>(first?.familyId ?? null);
  const [search, setSearch] = useState("");
  const family = familyId ? familyById.get(familyId) ?? null : null;
  const preferred = suggestions.find((s) => s.familyId === familyId)?.preferredInvoiceIds ?? [];

  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [keepCredit, setKeepCredit] = useState(false);
  useEffect(() => {
    if (!family) return setAmounts({});
    const p = proposeAllocation(receipt.amount, family, preferred);
    const next: Record<string, string> = {};
    for (const inv of family.openInvoices) next[inv.id] = "";
    for (const l of p.lines) next[l.invoiceId] = l.amount.toFixed(2);
    setAmounts(next);
    setKeepCredit(false);
  }, [familyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = Object.entries(amounts)
    .map(([invoiceId, v]) => ({ invoiceId, amount: round2(Number(v) || 0) }))
    .filter((l) => l.amount > 0);
  const preview = family ? previewApproval(receipt.amount, family, lines, keepCredit) : null;
  const leftover = preview ? round2(receipt.amount - preview.allocated) : 0;

  const duplicates = possibleManualDuplicates(receipt, manual, familyId);
  const amountHints = amountOnlyHints(receipt, families).filter((f) => !suggestions.some((s) => s.familyId === f.id));
  const searchResults = search.trim() ? families.filter((f) => familyMatchesSearch(f, search)).slice(0, 12) : [];

  const [notFeesOpen, setNotFeesOpen] = useState(false);
  const [notFeesReason, setNotFeesReason] = useState("");
  const [linkTarget, setLinkTarget] = useState<ManualRecord | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError((res as any).error ?? "Something went wrong.");
      setDone(success);
      router.refresh();
    });
  };

  const approve = () =>
    run(
      () =>
        approveFeePayment({
          receiptId: receipt.id,
          familyId: family!.id,
          lines,
          credit: preview!.credit,
          requestKey,
          fingerprint: receipt.fingerprint,
        }),
      `Approved — ${family!.name}'s balance is now ${money(preview!.balanceAfter)}.`
    );

  const footer = done ? (
    <div className="flex justify-end">
      <button type="button" className="btn-primary" onClick={onClose}>
        Done
      </button>
    </div>
  ) : (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <button type="button" className="btn-ghost justify-center" onClick={() => setNotFeesOpen((v) => !v)} disabled={pending}>
        Not fees…
      </button>
      <button
        type="button"
        className="btn-primary justify-center"
        disabled={!preview?.ok || pending}
        onClick={approve}
        data-approve-match
      >
        {pending ? "Approving…" : "Approve match"}
      </button>
    </div>
  );

  return (
    <Drawer open onRequestClose={onClose} title="Review payment" description="Nothing is credited to a family until you approve it." footer={footer}>
      <div className="flex flex-col gap-5">
        <PaymentFacts r={receipt} />

        {done && (
          <p role="status" className="rounded-xl border border-status-ready/40 bg-status-readyBg px-3 py-2 text-sm font-medium text-charcoal">
            {done}
          </p>
        )}
        <ErrorNote message={error} />

        {!done && notFeesOpen && (
          <section className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-4 py-3">
            <h3 className="text-sm font-semibold text-charcoal">Mark as not fees</h3>
            <p className="text-sm text-charcoal/70">It moves to Not fees and can be restored any time. No family balance changes.</p>
            <label className="label" htmlFor="nf-reason">
              Note (optional)
            </label>
            <input
              id="nf-reason"
              className="input"
              value={notFeesReason}
              onChange={(e) => setNotFeesReason(e.target.value)}
              placeholder="e.g. Grant, refund from supplier, owner top-up"
            />
            <div className="flex justify-end">
              <button
                type="button"
                className="btn-secondary"
                disabled={pending}
                onClick={() => run(() => setFeeReceiptNotFees(receipt.id, true, notFeesReason), "Marked Not fees. You can restore it from the Not fees view.")}
              >
                Mark not fees
              </button>
            </div>
          </section>
        )}

        {!done && duplicates.length > 0 && (
          <section className="flex flex-col gap-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3" data-duplicates>
            <h3 className="text-sm font-semibold text-charcoal">Already recorded in Earlydesk?</h3>
            <p className="text-sm text-charcoal/80">
              These were entered by hand for the same amount around the same date. If this bank payment is one of them, link it instead — linking credits
              nothing again.
            </p>
            <ul className="flex flex-col gap-2">
              {duplicates.map((m) => (
                <li key={`${m.kind}:${m.id}`} className="flex flex-col gap-2 rounded-lg bg-white px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-charcoal">
                    {m.label} · {fmtDate(m.date)} · {money(m.amount)}
                  </span>
                  <button type="button" className="btn-secondary shrink-0" onClick={() => setLinkTarget(m)} disabled={pending}>
                    Link instead
                  </button>
                </li>
              ))}
            </ul>
            {linkTarget && (
              <div className="flex flex-col gap-2 rounded-lg border border-charcoal/10 bg-white px-3 py-2 text-sm">
                <p className="text-charcoal">
                  Link this {money(receipt.amount)} bank payment to <strong>{linkTarget.label}</strong>? No balance changes — it records that the bank
                  payment is the one already entered.
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-ghost" onClick={() => setLinkTarget(null)} disabled={pending}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={pending}
                    data-confirm-link
                    onClick={() =>
                      run(
                        () => linkFeePayment({ receiptId: receipt.id, kind: linkTarget.kind, targetId: linkTarget.id, requestKey, fingerprint: receipt.fingerprint }),
                        "Linked to the payment already recorded. No balance changed."
                      )
                    }
                  >
                    Confirm link
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {!done && (
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-charcoal">Which family is this from?</h3>
            {suggestions.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {/* With a clear suggestion, weaker name-only ones are just noise. */}
                {suggestions
                  .filter((s) => !first || s.level !== "possible" || s.familyId === familyId)
                  .slice(0, 5)
                  .map((s) => {
                  const f = familyById.get(s.familyId)!;
                  const chosen = s.familyId === familyId;
                  return (
                    <li key={s.familyId}>
                      <button
                        type="button"
                        onClick={() => setFamilyId(s.familyId)}
                        aria-pressed={chosen}
                        className={cn(
                          "flex w-full flex-col gap-1 rounded-xl border px-3 py-2.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                          chosen ? "border-lilac-600 bg-lilac-50" : "border-charcoal/10 hover:bg-charcoal/[0.03]"
                        )}
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-charcoal">{f.name}</span>
                          {f.reference && <span className="text-xs font-semibold tracking-wide text-charcoal/70">{f.reference}</span>}
                          <StatusPill tone={LEVEL_TONE[s.level]}>{LEVEL_LABEL[s.level]}</StatusPill>
                          <span className="ml-auto text-xs text-charcoal/70">Balance {money(f.balance)}</span>
                        </span>
                        <ul className="list-disc pl-5 text-charcoal/75">
                          {s.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-charcoal/70">Nothing in the payer name or reference identifies a family.</p>
            )}
            {amountHints.length > 0 && (
              <p className="text-sm text-charcoal/70" data-amount-hint>
                {amountHints.length === 1 ? "1 family owes" : `${amountHints.length} families owe`} exactly {money(receipt.amount)} (
                {amountHints
                  .slice(0, 4)
                  .map((f) => f.name)
                  .join(", ")}
                {amountHints.length > 4 ? ", …" : ""}). A matching amount alone isn&apos;t enough to suggest one — search below if you know who paid.
              </p>
            )}

            <div>
              <label className="label" htmlFor="fam-search">
                Search for a different family
              </label>
              <input
                id="fam-search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, child, BK reference or invoice number"
                autoComplete="off"
              />
              {searchResults.length > 0 && (
                <ul className="mt-2 flex max-h-64 flex-col divide-y divide-charcoal/10 overflow-y-auto rounded-xl border border-charcoal/10">
                  {searchResults.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        className={cn("flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-charcoal/[0.03]", f.id === familyId && "bg-lilac-50")}
                        onClick={() => {
                          setFamilyId(f.id);
                          setSearch("");
                        }}
                      >
                        <span className="font-medium text-charcoal">{f.name}</span>
                        {f.reference && <span className="text-xs font-semibold tracking-wide text-charcoal/70">{f.reference}</span>}
                        {f.childNames.length > 0 && <span className="text-charcoal/60">· {f.childNames.join(", ")}</span>}
                        <span className="ml-auto text-xs text-charcoal/70">Balance {money(f.balance)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {search.trim() && searchResults.length === 0 && <p className="mt-2 text-sm text-charcoal/70">No family matches “{search}”.</p>}
            </div>
          </section>
        )}

        {!done && family && preview && (
          <section className="flex flex-col gap-3" data-allocation>
            <h3 className="text-sm font-semibold text-charcoal">
              Apply to {family.name}&apos;s invoices {family.reference ? <span className="font-normal text-charcoal/70">({family.reference})</span> : null}
            </h3>
            {family.openInvoices.length === 0 ? (
              <p className="text-sm text-charcoal/70">{family.name} has no unpaid invoices.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {family.openInvoices.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-3 rounded-xl border border-charcoal/10 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-charcoal">{inv.number}</p>
                      <p className="text-charcoal/70">
                        Owing {money(inv.owed)}
                        {inv.owed < inv.total - 0.005 ? ` of ${money(inv.total)}` : ""} · due {fmtDate(inv.dueDate ?? inv.issuedDate)}
                      </p>
                    </div>
                    <label className="sr-only" htmlFor={`amt-${inv.id}`}>
                      Amount to apply to {inv.number}
                    </label>
                    <div className="relative w-28 shrink-0">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/50">$</span>
                      <input
                        id={`amt-${inv.id}`}
                        inputMode="decimal"
                        className="input h-10 pl-6 text-right"
                        value={amounts[inv.id] ?? ""}
                        placeholder="0.00"
                        onChange={(e) => setAmounts((a) => ({ ...a, [inv.id]: e.target.value.replace(/[^0-9.]/g, "") }))}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {leftover > 0.005 && (
              <fieldset className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-4 py-3 text-sm">
                <legend className="px-1 font-medium text-charcoal">{money(leftover)} isn&apos;t applied to an invoice</legend>
                <label className="flex items-start gap-2">
                  <input type="radio" name="leftover" className="mt-1" checked={!keepCredit} onChange={() => setKeepCredit(false)} />
                  <span>Leave it unallocated — the family isn&apos;t credited with it</span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="leftover" className="mt-1" checked={keepCredit} onChange={() => setKeepCredit(true)} data-keep-credit />
                  <span>Keep it as credit on {family.name}&apos;s account</span>
                </label>
              </fieldset>
            )}

            <div className="rounded-xl border border-lilac-600/40 bg-lilac-50 px-4 py-3 text-sm" data-preview>
              <h4 className="font-semibold text-charcoal">Before you approve</h4>
              <dl className="mt-2 grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1">
                <dt className="text-charcoal/70">Family</dt>
                <dd className="text-charcoal">
                  {family.name}
                  {family.reference ? ` (${family.reference})` : ""}
                </dd>
                <dt className="text-charcoal/70">Paying</dt>
                <dd className="text-charcoal">
                  {preview.invoices.length === 0 ? (
                    "No invoices"
                  ) : (
                    <ul>
                      {preview.invoices.map((i) => (
                        <li key={i.id}>
                          {i.number}: {money(i.paying)} — {i.fullyPaid ? "paid in full" : `${money(i.owedAfter)} still owing`}
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
                {preview.credit > 0 && (
                  <>
                    <dt className="text-charcoal/70">Kept as credit</dt>
                    <dd className="text-charcoal">{money(preview.credit)}</dd>
                  </>
                )}
                {preview.unallocated > 0 && (
                  <>
                    <dt className="text-charcoal/70">Unallocated</dt>
                    <dd className="text-charcoal">{money(preview.unallocated)} (not credited)</dd>
                  </>
                )}
                <dt className="text-charcoal/70">Balance</dt>
                <dd className="font-semibold text-charcoal" data-balance-change>
                  {money(preview.balanceBefore)} → {money(preview.balanceAfter)}
                  {preview.balanceAfter < 0 ? " (in credit)" : ""}
                </dd>
              </dl>
              {preview.problems.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-status-action">
                  {preview.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Approved payment: details, history, reverse; flagged changes

export function ApprovedPaymentDrawer({
  receipt,
  approvals,
  onClose,
}: {
  receipt: FeeReceipt;
  approvals: FeeApprovalRecord[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reason, setReason] = useState("");
  const history = approvals.filter((a) => a.receiptId === receipt.id);
  const active = history.find((a) => a.id === receipt.approvalId && !a.reversedAt) ?? null;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError((res as any).error ?? "Something went wrong.");
      setDone(success);
      router.refresh();
    });
  };

  return (
    <Drawer
      open
      onRequestClose={onClose}
      title={receipt.state === "approved" ? "Approved payment" : "Payment history"}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <PaymentFacts r={receipt} />
        {done && (
          <p role="status" className="rounded-xl border border-status-ready/40 bg-status-readyBg px-3 py-2 text-sm font-medium text-charcoal">
            {done}
          </p>
        )}
        <ErrorNote message={error} />

        {!done && receipt.needsRecheck && active && (
          <section className="flex flex-col gap-2 rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-recheck>
            <h3 className="font-semibold text-charcoal">Changed in Xero after approval</h3>
            <p className="text-charcoal">{receipt.recheckReason}</p>
            <p className="text-charcoal/80">Check it in Xero. Keep the approval if it still stands, or reverse it below.</p>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn-secondary"
                disabled={pending}
                onClick={() => run(() => keepFeePaymentAfterChange(receipt.id), "Approval kept. The flag is cleared.")}
              >
                Keep approval
              </button>
            </div>
          </section>
        )}

        {history.length === 0 && <p className="text-sm text-charcoal/70">No approvals recorded for this payment.</p>}
        {history.map((a) => (
          <section key={a.id} className={cn("flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm", a.reversedAt ? "border-charcoal/10 bg-charcoal/[0.02]" : "border-lilac-600/40")}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-charcoal">{a.kind === "allocate" ? a.familyName ?? "Family" : "Linked to a payment already recorded"}</h3>
              <StatusPill tone={a.reversedAt ? "neutral" : "ready"}>{a.reversedAt ? "Reversed" : "In force"}</StatusPill>
            </div>
            {a.kind !== "allocate" ? (
              <p className="text-charcoal">{a.linkedLabel ?? "Linked record"} — no balance changed.</p>
            ) : (
              <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1">
                <dt className="text-charcoal/70">Paid</dt>
                <dd className="text-charcoal">
                  {a.lines.filter((l) => l.invoiceId).length === 0 ? (
                    "No invoices"
                  ) : (
                    <ul>
                      {a.lines
                        .filter((l) => l.invoiceId)
                        .map((l, i) => (
                          <li key={i}>
                            {l.invoiceNumber ?? "Invoice"}: {money(l.amount)}
                          </li>
                        ))}
                    </ul>
                  )}
                </dd>
                {a.credit > 0 && (
                  <>
                    <dt className="text-charcoal/70">Kept as credit</dt>
                    <dd className="text-charcoal">{money(a.credit)}</dd>
                  </>
                )}
                {a.unallocated > 0 && (
                  <>
                    <dt className="text-charcoal/70">Unallocated</dt>
                    <dd className="text-charcoal">{money(a.unallocated)}</dd>
                  </>
                )}
                {a.balanceBefore != null && a.balanceAfter != null && (
                  <>
                    <dt className="text-charcoal/70">Balance</dt>
                    <dd className="text-charcoal">
                      {money(a.balanceBefore)} → {money(a.balanceAfter)}
                    </dd>
                  </>
                )}
              </dl>
            )}
            <p className="text-xs text-charcoal/70">
              Approved {fmtDateTime(a.approvedAt)}
              {a.approvedByName ? ` by ${a.approvedByName}` : ""}
              {a.reversedAt ? ` · Reversed ${fmtDateTime(a.reversedAt)}${a.reversedByName ? ` by ${a.reversedByName}` : ""}: ${a.reversalReason ?? ""}` : ""}
            </p>
          </section>
        ))}

        {!done && active && (
          <section className="flex flex-col gap-2">
            {!reverseOpen ? (
              <div className="flex justify-end">
                <button type="button" className="btn-ghost text-status-action" onClick={() => setReverseOpen(true)}>
                  Reverse this match…
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 rounded-xl border border-status-action/40 px-4 py-3 text-sm">
                <h3 className="font-semibold text-charcoal">Reverse this match</h3>
                <p className="text-charcoal/80">
                  The invoices go back to owing what they did, any credit is removed, and the payment returns to the queue. The approval stays in
                  the history.
                </p>
                <label className="label" htmlFor="rev-reason">
                  Reason (required)
                </label>
                <input id="rev-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong family" />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-ghost" onClick={() => setReverseOpen(false)} disabled={pending}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={pending || !reason.trim()}
                    onClick={() => run(() => reverseFeePayment(active.id, reason), "Reversed. The payment is back in the queue.")}
                  >
                    {pending ? "Reversing…" : "Reverse match"}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </Drawer>
  );
}
