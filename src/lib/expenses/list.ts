// Finance → Match expenses: filtering and totals. Pure and client-safe.
// Approved spending, money awaiting review and excluded money are always
// totalled separately, so nothing looks more (or less) spent than it is.

import type { ExpenseItem } from "@/lib/data/expenses";
import { round2 } from "@/lib/expenses/funding";

export type ExpenseView = "all" | "awaiting" | "approved" | "excluded" | "uncategorised" | "recheck" | "missing_receipts";

export const EXPENSE_VIEWS: Array<{ key: ExpenseView; label: string }> = [
  { key: "awaiting", label: "Awaiting review" },
  { key: "approved", label: "Approved" },
  { key: "excluded", label: "Excluded" },
  { key: "uncategorised", label: "Uncategorised" },
  { key: "recheck", label: "Needs a recheck" },
  { key: "missing_receipts", label: "Missing receipts" },
  { key: "all", label: "All" },
];

export type ExpenseFilters = { view: ExpenseView; payee: string; categoryId: string; search: string; from: string; to: string; supplierId?: string; roomId?: string };

/** Room filter value for spending that isn't for one room. */
export const CENTRE = "centre";

/** Uncategorised: still awaiting review with no category suggested. */
export function isUncategorised(i: ExpenseItem): boolean {
  return i.status === "awaiting" && (!i.suggestion || i.suggestion.kind === "mixed");
}

export function inView(i: ExpenseItem, v: ExpenseView): boolean {
  if (v === "all") return true;
  if (v === "uncategorised") return isUncategorised(i);
  if (v === "recheck") return i.needsRecheck;
  if (v === "missing_receipts") return !!i.missingReceipt;
  return i.status === v;
}

/** Category filter: the approved category, or for awaiting items the
 * suggested one (by name). */
export function categoryMatches(i: ExpenseItem, categoryId: string, categoryName: string | null): boolean {
  if (!categoryId) return true;
  if (i.status === "approved") return i.categoryId === categoryId || (i.splits ?? []).some((p) => p.categoryId === categoryId);
  return i.status === "awaiting" && i.suggestion?.kind === "category" && i.suggestion.name === categoryName;
}

export function filterExpenses(items: ExpenseItem[], f: ExpenseFilters, categoryName: string | null): ExpenseItem[] {
  const q = f.search.trim().toLowerCase();
  return items.filter(
    (i) =>
      inView(i, f.view) &&
      (!f.payee || (i.payee ?? "") === f.payee) &&
      categoryMatches(i, f.categoryId, categoryName) &&
      (!f.supplierId || i.supplierId === f.supplierId) &&
      (!f.roomId || (i.status === "approved" && (i.splits ?? []).some((p) => (f.roomId === CENTRE ? !p.roomId : p.roomId === f.roomId)))) &&
      (!f.from || i.date >= f.from) &&
      (!f.to || i.date <= f.to) &&
      (!q || [i.payee, i.xeroContact, i.bank?.particulars, i.bank?.code, i.bank?.reference, i.reference, i.description, i.xeroAccount, i.explanation, String(i.amount)].some((x) => (x ?? "").toLowerCase().includes(q)))
  );
}

export type ExpenseTotals = {
  approved: number;
  approvedCount: number;
  awaiting: number;
  awaitingCount: number;
  excluded: number;
  excludedCount: number;
  recheckCount: number;
};

export function expenseTotals(items: ExpenseItem[]): ExpenseTotals {
  const t: ExpenseTotals = { approved: 0, approvedCount: 0, awaiting: 0, awaitingCount: 0, excluded: 0, excludedCount: 0, recheckCount: 0 };
  for (const i of items) {
    if (i.status === "approved") {
      t.approved += i.amount;
      t.approvedCount++;
    } else if (i.status === "excluded") {
      t.excluded += i.amount;
      t.excludedCount++;
    } else {
      t.awaiting += i.amount;
      t.awaitingCount++;
    }
    if (i.needsRecheck) t.recheckCount++;
  }
  t.approved = round2(t.approved);
  t.awaiting = round2(t.awaiting);
  t.excluded = round2(t.excluded);
  return t;
}

/** Approved spending by category, largest first. */
export function byCategory(items: ExpenseItem[], names: Map<string, string>): Array<{ name: string; total: number; count: number }> {
  const m = new Map<string, { total: number; count: number }>();
  for (const i of items) {
    if (i.status !== "approved") continue;
    // Split approvals count each part in its own category (from 0129).
    const parts = i.splits && i.splits.length ? i.splits.map((p) => ({ id: p.categoryId, amount: p.amount })) : i.categoryId ? [{ id: i.categoryId, amount: i.amount }] : [];
    for (const p of parts) {
      const cur = m.get(p.id) ?? { total: 0, count: 0 };
      cur.total += p.amount;
      cur.count++;
      m.set(p.id, cur);
    }
  }
  return Array.from(m.entries())
    .map(([id, v]) => ({ name: names.get(id) ?? "Unknown category", total: round2(v.total), count: v.count }))
    .sort((a, b) => b.total - a.total);
}

/** Approved spending by room (Centre = not one room), split parts counted
 * in their own rooms. */
export function byRoom(items: ExpenseItem[], rooms: Array<{ id: string; name: string }>): Array<{ name: string; total: number }> {
  const names = new Map(rooms.map((r) => [r.id, r.name]));
  const m = new Map<string, number>();
  for (const i of items) {
    if (i.status !== "approved") continue;
    for (const p of i.splits ?? []) {
      const k = p.roomId ?? CENTRE;
      m.set(k, (m.get(k) ?? 0) + p.amount);
    }
  }
  return Array.from(m.entries())
    .map(([k, total]) => ({ name: k === CENTRE ? "Centre" : names.get(k) ?? "Unknown room", total: round2(total) }))
    .sort((a, b) => b.total - a.total);
}
