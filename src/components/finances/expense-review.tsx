"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Drawer } from "@/components/ui/drawer";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { cn } from "@/lib/utils";
import { EXCLUDE_TYPES, excludeLabel, suggestionText } from "@/lib/expenses/suggest";
import { RECURRING, cents, partsFromXeroLines, splitProblems, type SplitPart } from "@/lib/expenses/rules";
import {
  createSupplierFromExpense,
  decideExpense,
  expenseReceiptLink,
  getExpenseHistory,
  linkStatementLine,
  removeExpenseReceipt,
  saveExpense,
  tidyExpenseExplanation,
  uploadExpenseReceipt,
  type ExpenseDetails,
} from "@/lib/actions/expenses";
import type { ExpenseHistoryEntry, ExpenseItem, MatchExpensesData } from "@/lib/data/expenses";

type Ready = Extract<MatchExpensesData, { state: "ready" }>;

export function Note({ tone, children }: { tone: "error" | "ok" | "info"; children: React.ReactNode }) {
  const cls = tone === "error" ? "border-status-action/40 bg-status-actionBg" : tone === "ok" ? "border-status-ready/40 bg-status-readyBg" : "border-charcoal/10 bg-charcoal/[0.03]";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-3 py-2 text-sm text-charcoal ${cls}`}>
      {children}
    </p>
  );
}

function Facts({ i }: { i: ExpenseItem }) {
  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt className="text-charcoal/70">{label}</dt>
      <dd className="break-words text-charcoal">{value}</dd>
    </>
  );
  return (
    <section aria-label="Original bank record" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-charcoal">{i.source === "xero" ? "Original Xero transaction" : "Bank statement line (not in Xero)"}</h3>
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-4 py-3 text-sm" data-facts>
        {row("Amount", <span className="text-base font-semibold tabular-nums">{money(i.amount)}</span>)}
        {row("Date", fmtDate(i.date))}
        {i.bank ? row("Paid to (bank)", <span data-bank-payee>{i.bank.payee ?? "—"}</span>) : row("Payee", i.payee ?? "—")}
        {i.bank && (i.bank.particulars || i.bank.code || i.bank.reference) ? row("Particulars, code, reference", [i.bank.particulars, i.bank.code, i.bank.reference].filter(Boolean).join(" · ")) : row("Bank reference", i.reference ?? "—")}
        {i.source === "xero" && i.bank && row("Xero contact", i.xeroContact ?? "—")}
        {row("Description", i.bank?.description ?? i.description ?? "—")}
        {i.source === "xero" && row("GST", i.gst === null ? "Not stated in Xero" : `${money(i.gst)}${i.lineAmountTypes ? ` (amounts ${i.lineAmountTypes.toLowerCase()})` : ""}`)}
        {i.source === "xero" && row("In Xero", [i.xeroType === "SPEND" ? "Spend money" : i.xeroType ?? "—", i.xeroStatus?.toLowerCase(), i.isReconciled ? "reconciled" : i.isReconciled === false ? "not reconciled" : null].filter(Boolean).join(" · "))}
        {i.inStatement && row("Also in", "A bank statement import (counted once)")}
      </dl>
      {i.lines.length > 0 && (
        <table className="w-full text-left text-xs" data-xero-lines>
          <caption className="sr-only">Xero lines</caption>
          <thead className="text-charcoal/70">
            <tr>
              <th className="py-1 pr-2 font-medium">Xero account</th>
              <th className="py-1 pr-2 font-medium">Line</th>
              <th className="py-1 pr-2 text-right font-medium">Amount</th>
              <th className="py-1 font-medium">GST type</th>
            </tr>
          </thead>
          <tbody>
            {i.lines.map((l, n) => (
              <tr key={n} className="border-t border-charcoal/10 align-top">
                <td className="py-1 pr-2">{[l.account_code, l.account_name].filter(Boolean).join(" ") || "—"}</td>
                <td className="py-1 pr-2">{l.description ?? "—"}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{money(l.line_amount)}</td>
                <td className="py-1">{l.tax_type ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

type PartDraft = { categoryId: string; subcategoryId: string; roomId: string; amount: string };

const toDraft = (p: { categoryId: string; subcategoryId: string | null; roomId: string | null; amount: number }): PartDraft => ({
  categoryId: p.categoryId,
  subcategoryId: p.subcategoryId ?? "",
  roomId: p.roomId ?? "",
  amount: p.amount.toFixed(2),
});
const fromDraft = (p: PartDraft): SplitPart => ({ categoryId: p.categoryId, subcategoryId: p.subcategoryId || null, roomId: p.roomId || null, amount: Number(p.amount) || 0 });

function detailsOf(i: ExpenseItem): ExpenseDetails {
  return {
    // A suggested supplier is filled in only while it's awaiting review.
    supplierId: i.supplierId ?? (i.status === "awaiting" ? i.suggestedSupplierId : null) ?? null,
    explanation: i.explanation ?? "",
    notes: i.notes ?? "",
    recurring: i.recurring ?? null,
    stockOrderId: i.stockOrderId ?? null,
    noReceiptNeeded: i.noReceiptNeeded,
  };
}
const sameDetails = (a: ExpenseDetails, b: ExpenseDetails) =>
  (a.supplierId ?? "") === (b.supplierId ?? "") && a.explanation.trim() === b.explanation.trim() && a.notes.trim() === b.notes.trim() && (a.recurring ?? "") === (b.recurring ?? "") && (a.stockOrderId ?? "") === (b.stockOrderId ?? "") && a.noReceiptNeeded === b.noReceiptNeeded;

function historyLabel(h: ExpenseHistoryEntry): string {
  switch (h.action) {
    case "approved":
      return h.fromStatus === "approved" ? `Approval corrected${h.categoryName ? `: ${h.categoryName}` : ""}` : `Approved${h.categoryName ? ` as ${h.categoryName}` : ""}`;
    case "excluded":
      return `Excluded: ${excludeLabel(h.excludeType)}`;
    case "reopened":
      return "Reopened";
    case "linked":
      return "Linked";
    case "changed":
      return "Details changed";
    case "receipt_added":
      return "Receipt added";
    case "receipt_removed":
      return "Receipt removed";
    default:
      return "Recheck cleared";
  }
}

function kb(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function Review({ i, data, onClose, onDone, onChanged }: { i: ExpenseItem; data: Ready; onClose: () => void; onDone: (msg: string) => void; onChanged: (msg: string) => void }) {
  const stage2 = data.stage2Ready;
  const categories = data.categories;
  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const tops = categories.filter((c) => c.parentId === null && !c.archived);
  const subsOf = (id: string) => categories.filter((c) => c.parentId === id && !c.archived);
  const roomName = (id: string | null) => (id ? data.rooms.find((r) => r.id === id)?.name ?? "Unknown room" : "Centre");

  const sug = i.suggestion;
  const suggestedCat = sug?.kind === "category" ? tops.find((c) => c.name === sug.name)?.id ?? "" : "";
  const rule = i.rule && i.rule.categoryId === suggestedCat ? i.rule : null;
  const first = i.splits[0];
  const [choice, setChoice] = useState<"approve" | "exclude">(sug?.kind === "exclude" ? "exclude" : "approve");
  const [mode, setMode] = useState<"one" | "split">(i.splits.length > 1 ? "split" : "one");
  const [categoryId, setCategoryId] = useState(first?.categoryId ?? i.categoryId ?? suggestedCat);
  const [subcategoryId, setSubcategoryId] = useState(first?.subcategoryId ?? rule?.subcategoryId ?? "");
  const [roomId, setRoomId] = useState(first?.roomId ?? rule?.roomId ?? "");
  const [parts, setParts] = useState<PartDraft[]>(i.splits.length > 1 ? i.splits.map(toDraft) : []);
  const [details, setDetails] = useState<ExpenseDetails>(() => detailsOf(i));
  const initialDetails = useMemo(() => detailsOf({ ...i, suggestedSupplierId: null }), [i]);
  const [remember, setRemember] = useState(false);
  const [editing, setEditing] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [excludeType, setExcludeType] = useState<string>(sug?.kind === "exclude" ? sug.type : "");
  const [reason, setReason] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [newSupplier, setNewSupplier] = useState<string | null>(null);
  const [extraSuppliers, setExtraSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [removing, setRemoving] = useState<{ id: string; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [history, setHistory] = useState<ExpenseHistoryEntry[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    getExpenseHistory({ receiptId: i.receiptId, lineId: i.lineId }).then((h) => live && setHistory(h)).catch(() => live && setHistory([]));
    return () => {
      live = false;
    };
  }, [i.receiptId, i.lineId, i.version]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string | ((r: any) => string), stay = false) =>
    start(async () => {
      setError(null);
      setInfo(null);
      const r = await fn();
      if (!r.ok) return setError((r as any).error);
      const text = typeof msg === "function" ? msg(r) : msg;
      if (stay) onChanged(text);
      else onDone(text);
    });
  const target = { receiptId: i.receiptId, lineId: i.lineId, expectedVersion: i.version };

  const splitParts = parts.map(fromDraft);
  const problems = mode === "split" ? splitProblems(i.amount, splitParts) : [];
  const allocated = splitParts.reduce((s, p) => s + cents(p.amount), 0) / 100;
  const placement = mode === "split" ? { splits: splitParts } : { categoryId, subcategoryId: subcategoryId || null, roomId: roomId || null };
  const placementReady = mode === "split" ? problems.length === 0 : !!categoryId;
  const detailsDirty = stage2 && !sameDetails(details, initialDetails);
  const showPlacement = i.status === "awaiting" ? choice === "approve" : i.status === "approved" && editing;
  const suppliers = [
    ...data.suppliers.filter((s) => !s.archivedAt || s.id === details.supplierId),
    ...extraSuppliers.filter((x) => !data.suppliers.some((s) => s.id === x.id)).map((x) => ({ ...x, inStockOrders: false, archivedAt: null })),
  ].sort((a, b) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));
  const orders = [...data.stockOrders].sort((a, b) => Number(b.supplierId === details.supplierId) - Number(a.supplierId === details.supplierId));
  const set = <K extends keyof ExpenseDetails>(k: K, v: ExpenseDetails[K]) => setDetails((d) => ({ ...d, [k]: v }));
  const describePlacement = () =>
    mode === "split" ? `${splitParts.length} parts` : `${names.get(categoryId) ?? "—"}${subcategoryId ? ` › ${names.get(subcategoryId)}` : ""}, ${roomName(roomId || null)}`;

  const startSplit = (fromXero: boolean) => {
    const byName = new Map(tops.map((c) => [c.name, c.id]));
    const fromLines = fromXero ? partsFromXeroLines(i.lines, i.amount, byName) : [];
    if (fromLines.length > 1) setParts(fromLines.map(toDraft));
    else {
      const half = Math.floor(cents(i.amount) / 2) / 100;
      setParts([
        { categoryId, subcategoryId, roomId, amount: half.toFixed(2) },
        { categoryId: "", subcategoryId: "", roomId: "", amount: (Math.round((i.amount - half) * 100) / 100).toFixed(2) },
      ]);
    }
    setMode("split");
    if (fromXero) setInfo("Started from Xero's lines. Check each part's category and room before saving.");
  };
  const setPart = (n: number, patch: Partial<PartDraft>) => setParts((ps) => ps.map((p, k) => (k === n ? { ...p, ...patch, ...(patch.categoryId !== undefined ? { subcategoryId: "" } : {}) } : p)));

  const save = (action: "approve" | "exclude" | "save") =>
    run(
      () =>
        saveExpense({
          ...target,
          action,
          ...(action === "approve" ? placement : {}),
          excludeType: action === "exclude" ? excludeType : null,
          reason: action === "exclude" ? reason : action === "approve" && i.status === "approved" ? correctionReason : null,
          details: stage2 ? details : null,
          rememberPayee: action === "approve" && remember ? i.payee : null,
        }),
      (r) =>
        action === "approve"
          ? `${i.status === "approved" ? "Approval corrected" : "Approved"}: ${money(i.amount)} — ${describePlacement()}.${r.ruleSaved ? ` Saved as a suggestion for “${i.payee}”.` : ""}`
          : action === "exclude"
            ? `Excluded: ${money(i.amount)}.`
            : r.changed
              ? "Details saved."
              : "Nothing had changed.",
      action === "save"
    );

  const footer = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" className="btn-ghost" onClick={onClose}>
        {i.status === "awaiting" ? "Cancel" : "Close"}
      </button>
      {detailsDirty && !(i.status === "awaiting") && !editing && (
        <button type="button" className="btn-secondary" disabled={pending} data-save-details onClick={() => save("save")}>
          {pending ? "Saving…" : "Save changes"}
        </button>
      )}
      {i.status === "awaiting" && detailsDirty && (
        <button type="button" className="btn-secondary" disabled={pending} data-save-details onClick={() => save("save")}>
          Save for later
        </button>
      )}
      {i.status === "awaiting" &&
        (choice === "approve" ? (
          <button type="button" className="btn-primary" disabled={pending || !placementReady} data-approve onClick={() => save("approve")}>
            {pending ? "Saving…" : "Approve as centre spending"}
          </button>
        ) : (
          <button type="button" className="btn-primary" disabled={pending || !excludeType || !reason.trim()} data-exclude onClick={() => save("exclude")}>
            {pending ? "Saving…" : "Exclude from spending"}
          </button>
        ))}
      {i.status === "approved" && editing && (
        <button type="button" className="btn-primary" disabled={pending || !placementReady || !correctionReason.trim()} data-save-correction onClick={() => save("approve")}>
          {pending ? "Saving…" : "Save correction"}
        </button>
      )}
    </div>
  );

  const placementEditor = (
    <div className="flex flex-col gap-3" data-placement>
      {stage2 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="radiogroup" aria-label="How it's allocated">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="mode" checked={mode === "one"} onChange={() => setMode("one")} data-mode-one /> One category
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="mode" checked={mode === "split"} onChange={() => (parts.length ? setMode("split") : startSplit(false))} data-mode-split /> Split it
          </label>
          {i.lines.filter((l) => l.line_amount > 0).length > 1 && (
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => startSplit(true)} data-split-xero>
              Split like Xero
            </button>
          )}
        </div>
      )}
      {mode === "one" ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">Category</span>
            <select
              className="input"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubcategoryId("");
              }}
              data-category
            >
              <option value="">Choose a category</option>
              {tops.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {stage2 && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">Subcategory</span>
              <select className="input" value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)} disabled={!categoryId || subsOf(categoryId).length === 0} data-subcategory>
                <option value="">{categoryId && subsOf(categoryId).length === 0 ? "None set up" : "None"}</option>
                {subsOf(categoryId).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {stage2 && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">Room</span>
              <select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)} data-room>
                <option value="">Centre (whole centre)</option>
                {data.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2" data-split>
          {parts.map((p, n) => (
            <fieldset key={n} className="grid grid-cols-2 gap-2 rounded-xl border border-charcoal/10 p-2.5 sm:grid-cols-[1.4fr_1.2fr_1fr_6.5rem_auto]" data-part={n}>
              <legend className="sr-only">Part {n + 1}</legend>
              <select className="input" aria-label={`Part ${n + 1} category`} value={p.categoryId} onChange={(e) => setPart(n, { categoryId: e.target.value })} data-part-category>
                <option value="">Category</option>
                {tops.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select className="input" aria-label={`Part ${n + 1} subcategory`} value={p.subcategoryId} onChange={(e) => setPart(n, { subcategoryId: e.target.value })} disabled={!p.categoryId || subsOf(p.categoryId).length === 0}>
                <option value="">No subcategory</option>
                {subsOf(p.categoryId).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select className="input" aria-label={`Part ${n + 1} room`} value={p.roomId} onChange={(e) => setPart(n, { roomId: e.target.value })} data-part-room>
                <option value="">Centre</option>
                {data.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <input className="input text-right tabular-nums" inputMode="decimal" aria-label={`Part ${n + 1} amount`} value={p.amount} onChange={(e) => setPart(n, { amount: e.target.value.replace(/[^0-9.]/g, "") })} data-part-amount />
              <button type="button" className="btn-ghost col-span-2 justify-self-end px-2 py-1 text-xs sm:col-span-1" disabled={parts.length <= 1} onClick={() => setParts((ps) => ps.filter((_, k) => k !== n))} aria-label={`Remove part ${n + 1}`}>
                Remove
              </button>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <button type="button" className="btn-secondary px-3 py-1" disabled={parts.length >= 20} onClick={() => setParts((ps) => [...ps, { categoryId: "", subcategoryId: "", roomId: "", amount: Math.max(0, (cents(i.amount) - cents(allocated)) / 100).toFixed(2) }])} data-add-part>
              Add a part
            </button>
            <span className={cn("tabular-nums", cents(allocated) === cents(i.amount) ? "text-charcoal/70" : "font-medium text-status-action")} data-split-total>
              {money(allocated)} of {money(i.amount)} allocated
            </span>
          </div>
          {problems.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-charcoal/80" data-split-problems>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {i.gst !== null && <p className="text-xs text-charcoal/70">GST of {money(i.gst)} is shared across the parts in proportion to their amounts, and marked as calculated.</p>}
        </div>
      )}
      {rule && i.status === "awaiting" && <p className="text-xs text-charcoal/70" data-rule-note>Filled in from your rule for “{rule.payeeLabel}”. Check it before approving.</p>}
      {stage2 && i.payee && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={remember} onChange={(e) => setRemember(e.target.checked)} data-remember />
          <span>
            Suggest {mode === "split" ? "this supplier" : "these"} next time for “{i.payee}”
            <span className="block text-xs text-charcoal/70">Exact payee name only. A suggestion never approves anything by itself.</span>
          </span>
        </label>
      )}
    </div>
  );

  return (
    <Drawer open onRequestClose={onClose} title={i.payee ?? "Bank transaction"} description={`${money(i.amount)} · ${fmtDate(i.date)}`} footer={footer}>
      <div className="flex flex-col gap-5" data-review={i.key}>
        <Facts i={i} />

        {i.needsRecheck && (
          <div className="flex flex-col gap-2 rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-recheck>
            <p className="font-medium text-charcoal">{i.recheckReason ?? "This needs a recheck."}</p>
            <p className="text-charcoal/80">Keep the decision as it is, against the bank record as it stands now, or reopen it below.</p>
            <button type="button" className="btn-secondary self-start" disabled={pending} data-keep onClick={() => run(() => decideExpense({ ...target, action: "clear_recheck" }), "Decision kept.")}>
              Keep the decision
            </button>
          </div>
        )}

        {i.source === "csv" && i.candidates.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm" data-candidates>
            <p className="font-medium text-charcoal">This may be the same money as a Xero transaction:</p>
            <ul className="flex flex-col gap-1.5">
              {i.candidates.map((c) => (
                <li key={c.receiptId} className="flex flex-wrap items-center gap-2">
                  <span>
                    {fmtDate(c.date)} · {c.payee ?? "No payee"} · {money(c.amount)}
                  </span>
                  <button type="button" className="btn-secondary px-3 py-1" disabled={pending} onClick={() => run(() => linkStatementLine(i.lineId!, c.receiptId), "Linked: it's now counted once, as the Xero transaction.")}>
                    Same transaction
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-charcoal/70">If none of these is the same money, review the line here.</p>
          </div>
        )}

        {i.status === "awaiting" ? (
          <section aria-label="Decision" className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-charcoal">Is this centre spending?</h3>
            {sug && (
              <p className="text-xs text-charcoal/70" data-suggestion>
                Suggested: <span className="font-medium text-charcoal">{suggestionText(sug)}</span>
                {"from" in sug ? ` — from ${sug.from.replace(/^Xero account /, "the Xero account ")}` : ""}. A suggestion only; nothing is approved until you choose.
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Decision">
              {(["approve", "exclude"] as const).map((c) => (
                <label key={c} className={cn("flex cursor-pointer items-start gap-2 rounded-xl border-2 px-3 py-2.5 text-sm", choice === c ? "border-lilac-600 bg-lilac-50" : "border-charcoal/10")}>
                  <input type="radio" name="decision" value={c} checked={choice === c} onChange={() => setChoice(c)} className="mt-0.5" />
                  <span>
                    <span className="block font-medium text-charcoal">{c === "approve" ? "Yes, centre spending" : "No, exclude it"}</span>
                    <span className="block text-xs text-charcoal/70">{c === "approve" ? "Counts in approved spending." : "Transfers, financing, drawings, tax, refunds."}</span>
                  </span>
                </label>
              ))}
            </div>
            {choice === "approve" ? (
              placementEditor
            ) : (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="label">Why it's excluded</span>
                  <select className="input" value={excludeType} onChange={(e) => setExcludeType(e.target.value)} data-exclude-type>
                    <option value="">Choose one</option>
                    {EXCLUDE_TYPES.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  {excludeType && <span className="text-xs text-charcoal/70">{EXCLUDE_TYPES.find((t) => t.key === excludeType)?.hint}</span>}
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="label">Reason</span>
                  <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Monthly loan repayment" data-reason />
                </label>
              </div>
            )}
          </section>
        ) : (
          <section aria-label="Decision" className="flex flex-col gap-2 text-sm" data-decision={i.status}>
            <h3 className="text-sm font-semibold text-charcoal">Decision</h3>
            <p className="text-charcoal">
              {i.status === "approved" ? (
                <>
                  Approved as <span className="font-medium">{i.splits.length > 1 ? `${i.splits.length} parts` : names.get(i.categoryId ?? "") ?? "—"}</span>
                  {i.splits.length === 1 && stage2 ? ` (${[i.splits[0].subcategoryId ? names.get(i.splits[0].subcategoryId) : null, roomName(i.splits[0].roomId)].filter(Boolean).join(", ")})` : ""}
                </>
              ) : (
                <>
                  Excluded: <span className="font-medium">{excludeLabel(i.excludeType)}</span>
                  {i.excludeReason ? ` — ${i.excludeReason}` : ""}
                </>
              )}
              {i.decidedByName ? ` by ${i.decidedByName}` : ""}
              {i.decidedAt ? `, ${fmtDateTime(i.decidedAt)}` : ""}.
            </p>
            {i.status === "approved" && i.splits.length > 1 && (
              <table className="w-full text-left text-xs" data-split-summary>
                <caption className="sr-only">Parts</caption>
                <tbody>
                  {i.splits.map((p, n) => (
                    <tr key={n} className="border-t border-charcoal/10">
                      <td className="py-1 pr-2">
                        {names.get(p.categoryId) ?? "—"}
                        {p.subcategoryId ? ` › ${names.get(p.subcategoryId) ?? ""}` : ""}
                      </td>
                      <td className="py-1 pr-2">{roomName(p.roomId)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{money(p.amount)}</td>
                      <td className="py-1 text-right tabular-nums text-charcoal/70">{p.gst === null ? "" : `GST ${money(p.gst)}${p.gstCalculated ? " (calculated)" : ""}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {i.status === "approved" && stage2 && !editing && (
              <button type="button" className="btn-secondary self-start" onClick={() => setEditing(true)} data-correct>
                Change category, room or split
              </button>
            )}
            {i.status === "approved" && editing && (
              <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3">
                {placementEditor}
                <label className="flex flex-col gap-1">
                  <span className="label">Why it's changing</span>
                  <input className="input" value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} placeholder="e.g. Half of this was for Pukewa" data-correction-reason />
                </label>
                <p className="text-xs text-charcoal/70">The earlier allocation stays in the history. Xero isn&apos;t changed.</p>
                <button type="button" className="btn-ghost self-start px-2 py-1 text-xs" onClick={() => setEditing(false)}>
                  Cancel the change
                </button>
              </div>
            )}
            {!editing && (
              <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3">
                <label className="flex flex-col gap-1">
                  <span className="label">Reopen this decision</span>
                  <input className="input" value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="Why it's being reopened" data-reopen-reason />
                </label>
                <p className="text-xs text-charcoal/70">Reopening takes it out of the totals until it's decided again. Xero isn't changed, and the earlier decision stays in the history.</p>
                <button type="button" className="btn-secondary self-start" disabled={pending || !reopenReason.trim()} data-reopen onClick={() => run(() => decideExpense({ ...target, action: "reopen", reason: reopenReason }), "Reopened. It's awaiting review again.")}>
                  Reopen
                </button>
              </div>
            )}
          </section>
        )}

        {stage2 && (
          <section aria-label="Details" className="flex flex-col gap-3" data-details>
            <h3 className="text-sm font-semibold text-charcoal">Details</h3>
            <div className="flex flex-col gap-1 text-sm">
              <label className="flex flex-col gap-1">
                <span className="label">Supplier</span>
                <select className="input" value={details.supplierId ?? ""} onChange={(e) => set("supplierId", e.target.value || null)} data-supplier>
                  <option value="">No supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.archivedAt ? " (archived)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {!i.supplierId && i.suggestedSupplierId && details.supplierId !== i.suggestedSupplierId && i.status !== "awaiting" && (
                <button type="button" className="btn-ghost self-start px-2 py-1 text-xs" onClick={() => set("supplierId", i.suggestedSupplierId)} data-use-suggested-supplier>
                  Use the suggested supplier: {suppliers.find((s) => s.id === i.suggestedSupplierId)?.name ?? data.suppliers.find((s) => s.id === i.suggestedSupplierId)?.name}
                </button>
              )}
              {!i.supplierId && i.suggestedSupplierId && details.supplierId === i.suggestedSupplierId && (
                <span className="text-xs text-charcoal/70" data-supplier-suggested>
                  Suggested {i.rule?.supplierId ? `from your rule for “${i.rule.payeeLabel}”` : "because the name is the same as the payee"}.
                </span>
              )}
              {newSupplier === null ? (
                <button type="button" className="btn-ghost self-start px-2 py-1 text-xs" onClick={() => setNewSupplier(i.payee ?? "")} data-new-supplier>
                  Add a new supplier
                </button>
              ) : (
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-charcoal/10 p-2.5">
                  <label className="flex flex-1 flex-col gap-1">
                    <span className="label">New supplier name</span>
                    <input className="input" value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} data-new-supplier-name />
                  </label>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={pending || !newSupplier.trim()}
                    data-add-supplier
                    onClick={() =>
                      start(async () => {
                        setError(null);
                        const r = await createSupplierFromExpense(newSupplier);
                        if (!r.ok) return setError(r.error);
                        setExtraSuppliers((x) => [...x, { id: r.id, name: r.name }]);
                        set("supplierId", r.id);
                        setNewSupplier(null);
                        setInfo(r.existing ? `“${r.name}” was already a supplier, so it's been chosen.` : `Added “${r.name}”. It isn't shown in Stock Orders unless you tick it in Categories and rules.`);
                      })
                    }
                  >
                    Add
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setNewSupplier(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">What it was for</span>
              <textarea className="input min-h-[4rem]" maxLength={500} value={details.explanation} onChange={(e) => set("explanation", e.target.value)} placeholder="e.g. Nappies and wipes for the term" data-explanation />
            </label>
            <div className="-mt-2 flex flex-wrap items-center gap-2 text-xs text-charcoal/70">
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-xs"
                disabled={pending || !details.explanation.trim()}
                data-tidy
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const r = await tidyExpenseExplanation(details.explanation);
                    if (!r.ok) return setError(r.error);
                    set("explanation", r.text);
                    setInfo("Tidied. Check it reads right before saving.");
                  })
                }
              >
                Tidy with AI
              </button>
              <span>Sends only this sentence. It&apos;s refused if any number changes.</span>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">Internal notes</span>
              <textarea className="input min-h-[3.5rem]" maxLength={2000} value={details.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Only admins see these" data-notes />
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="label">Repeats</span>
                <select className="input" value={details.recurring ?? ""} onChange={(e) => set("recurring", e.target.value || null)} data-recurring>
                  <option value="">Not a regular payment</option>
                  {RECURRING.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="label">Stock order</span>
                <select className="input" value={details.stockOrderId ?? ""} onChange={(e) => set("stockOrderId", e.target.value || null)} data-stock-order>
                  <option value="">None</option>
                  {details.stockOrderId && !orders.some((o) => o.id === details.stockOrderId) && <option value={details.stockOrderId}>Linked order (older)</option>}
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {fmtDate(o.placedOn)} · {o.supplierName ?? "Supplier"}
                      {o.reference ? ` · ${o.reference}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        )}

        {stage2 && (
          <section aria-label="Receipts" className="flex flex-col gap-2 text-sm" data-receipts>
            <h3 className="text-sm font-semibold text-charcoal">Receipts and invoices</h3>
            {i.attachments.length === 0 ? (
              <p className="text-charcoal/70" data-no-receipts>
                {details.noReceiptNeeded ? "No receipt needed." : "No receipt yet."}
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5" data-receipt-list>
                {i.attachments.map((a) => (
                  <li key={a.id} className="flex flex-col gap-1.5 rounded-xl border border-charcoal/10 px-3 py-2" data-receipt={a.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 break-all font-medium text-charcoal">{a.fileName}</span>
                      <span className="text-xs text-charcoal/60">
                        {kb(a.sizeBytes)} · {fmtDateTime(a.uploadedAt)}
                      </span>
                      <button
                        type="button"
                        className="btn-secondary px-3 py-1"
                        disabled={pending}
                        data-view-receipt
                        onClick={() =>
                          start(async () => {
                            setError(null);
                            const r = await expenseReceiptLink(a.id);
                            if (!r.ok) return setError(r.error);
                            window.open(r.url, "_blank", "noopener,noreferrer");
                          })
                        }
                      >
                        View
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setRemoving({ id: a.id, reason: "" })} data-remove-receipt>
                        Remove
                      </button>
                    </div>
                    {removing?.id === a.id && (
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="flex flex-1 flex-col gap-1">
                          <span className="label">Why it's being removed</span>
                          <input className="input" value={removing.reason} onChange={(e) => setRemoving({ id: a.id, reason: e.target.value })} placeholder="e.g. Wrong invoice" data-remove-reason />
                        </label>
                        <button type="button" className="btn-secondary" disabled={pending || !removing.reason.trim()} data-confirm-remove onClick={() => run(() => removeExpenseReceipt(a.id, removing.reason), "Receipt removed. It's kept on record, just not shown.", true)}>
                          Remove it
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                className="sr-only"
                accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
                id={`receipt-${i.key}`}
                data-receipt-file
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const fd = new FormData();
                  fd.set("file", f);
                  if (i.receiptId) fd.set("receiptId", i.receiptId);
                  if (i.lineId) fd.set("lineId", i.lineId);
                  run(() => uploadExpenseReceipt(fd), `Receipt added: ${f.name}.`, true);
                  e.target.value = "";
                }}
              />
              <label htmlFor={`receipt-${i.key}`} className={cn("btn-secondary cursor-pointer", pending && "pointer-events-none opacity-60")}>
                {pending ? "Working…" : "Add a receipt"}
              </label>
              <span className="text-xs text-charcoal/70">PDF or photo, up to 10 MB. Kept private to admins.</span>
            </div>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={details.noReceiptNeeded} onChange={(e) => set("noReceiptNeeded", e.target.checked)} data-no-receipt-needed />
              <span>
                No receipt needed
                <span className="block text-xs text-charcoal/70">For things like bank fees. It won&apos;t show under Missing receipts.</span>
              </span>
            </label>
          </section>
        )}

        {!stage2 && <Note tone="info">Suppliers, rooms, splits and receipts need database update 0129 applied first.</Note>}
        {info && <Note tone="info">{info}</Note>}
        {error && <Note tone="error">{error}</Note>}

        <section aria-label="History" className="flex flex-col gap-1.5 text-sm">
          <h3 className="text-sm font-semibold text-charcoal">History</h3>
          {history === null ? (
            <p className="text-charcoal/60">Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-charcoal/70">No decisions yet.</p>
          ) : (
            <ol className="flex flex-col gap-1" data-history>
              {history.map((h, n) => (
                <li key={n} className="text-charcoal">
                  <span className="font-medium">{historyLabel(h)}</span>
                  {h.summary ? ` (${h.summary})` : ""}
                  {h.reason ? ` — ${h.reason}` : ""}
                  <span className="text-charcoal/60">
                    {" "}
                    · {h.actorName ?? "unknown"}, {fmtDateTime(h.at)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Drawer>
  );
}
