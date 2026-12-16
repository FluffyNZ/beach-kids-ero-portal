// Finance → Match expenses, Stage 2: payee rules, supplier matching,
// splits and the AI tidy-up check. Pure and client-safe.
//
// Matching is exact: the payee as written, ignoring capitals and spacing.
// Never a "close" match — a different spelling is a different payee.

import type { XeroLine } from "@/lib/xero/client";
import { suggestFor } from "@/lib/expenses/suggest";

export function payeeKey(name: string | null | undefined): string {
  return String(name ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export type PayeeRule = {
  id: string;
  payeeKey: string;
  payeeLabel: string;
  supplierId: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  roomId: string | null;
  roomIsCentre: boolean;
};

export function ruleFor(payee: string | null | undefined, rules: PayeeRule[]): PayeeRule | null {
  const k = payeeKey(payee);
  return k ? rules.find((r) => r.payeeKey === k) ?? null : null;
}

/** A supplier whose name is exactly the payee (capitals and spaces aside). */
export function supplierFor<T extends { id: string; name: string; archivedAt?: string | null }>(payee: string | null | undefined, suppliers: T[]): T | null {
  const k = payeeKey(payee);
  if (!k) return null;
  const hits = suppliers.filter((s) => payeeKey(s.name) === k);
  return hits.find((s) => !s.archivedAt) ?? hits[0] ?? null;
}

export const RECURRING: Array<{ key: string; label: string }> = [
  { key: "weekly", label: "Weekly" },
  { key: "fortnightly", label: "Fortnightly" },
  { key: "monthly", label: "Monthly" },
  { key: "quarterly", label: "Quarterly" },
  { key: "yearly", label: "Yearly" },
];

export type SplitPart = { categoryId: string; subcategoryId: string | null; roomId: string | null; amount: number };

export function cents(n: number): number {
  return Math.round(n * 100);
}

/** Problems with a set of parts, in plain words; empty when they're fine. */
export function splitProblems(total: number, parts: SplitPart[]): string[] {
  const out: string[] = [];
  if (parts.length === 0) out.push("Add at least one part.");
  if (parts.length > 20) out.push("Use 20 parts or fewer.");
  parts.forEach((p, i) => {
    if (!p.categoryId) out.push(`Part ${i + 1} needs a category.`);
    if (!(p.amount > 0)) out.push(`Part ${i + 1} needs an amount.`);
  });
  const sum = parts.reduce((s, p) => s + cents(p.amount || 0), 0);
  if (parts.length && sum !== cents(total)) {
    const diff = (cents(total) - sum) / 100;
    out.push(diff > 0 ? `The parts are $${diff.toFixed(2)} short of the $${total.toFixed(2)} paid.` : `The parts are $${(-diff).toFixed(2)} more than the $${total.toFixed(2)} paid.`);
  }
  return out;
}

/** Parts that follow Xero's own lines, each with its suggested category. */
export function partsFromXeroLines(lines: XeroLine[], total: number, categoryIdByName: Map<string, string>): SplitPart[] {
  const usable = lines.filter((l) => l.line_amount > 0);
  if (usable.length === 0) return [];
  const parts = usable.map((l) => {
    const s = suggestFor({ lines: [l], payee: null });
    return { categoryId: s?.kind === "category" ? categoryIdByName.get(s.name) ?? "" : "", subcategoryId: null, roomId: null, amount: Math.round(l.line_amount * 100) / 100 };
  });
  // Xero line amounts can be GST-exclusive; the parts must add up to what was
  // paid, so any difference goes on the largest part (shown before saving).
  const diff = cents(total) - parts.reduce((s, p) => s + cents(p.amount), 0);
  if (diff !== 0) {
    const big = parts.reduce((a, b, i) => (b.amount > parts[a].amount ? i : a), 0);
    parts[big] = { ...parts[big], amount: (cents(parts[big].amount) + diff) / 100 };
  }
  return parts;
}

/** Every number in a piece of text (amounts, dates, quantities), as written
 * without spaces or thousands commas. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,:/]\d+)*/g) ?? []).map((n) => n.replace(/,(?=\d{3}\b)/g, "")).sort();
}

/** The tidy-up may reword, never change or add a number. */
export function sameNumbers(before: string, after: string): boolean {
  return JSON.stringify(numbersIn(before)) === JSON.stringify(numbersIn(after));
}
