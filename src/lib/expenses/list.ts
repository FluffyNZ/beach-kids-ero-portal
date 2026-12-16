// Finance → Match expenses: filtering and totals. Pure and client-safe.
// Approved spending, money awaiting review and excluded money are always
// totalled separately, so nothing looks more (or less) spent than it is.

import type { ExpenseItem } from "@/lib/data/expenses";
import { round2 } from "@/lib/expenses/funding";

export type ExpenseView = "all" | "awaiting" | "approved" | "excluded" | "uncategorised" | "recheck";

export const EXPENSE_VIEWS: Array<{ key: ExpenseView; label: string }> = [
  { key: "awaiting", label: "Awaiting review" },
  { key: "approved", label: "Approved" },
  { key: "excluded", label: "Excluded" },
  { key: "uncategorised", label: "Uncategorised" },
  { key: "recheck", label: "Needs a recheck" },
  { key: "all", label: "All" },
];

export type ExpenseFilters = { view: ExpenseView; payee: string; categoryId: string; search: string; from: string; to: string };

/** Uncategorised: still awaiting review with no category suggested. */
export function isUncategorised(i: ExpenseItem): boolean {
  return i.status === "awaiting" && (!i.suggestion || i.suggestion.kind === "mixed");
}

export function inView(i: ExpenseItem, v: ExpenseView): boolean {
  if (v === "all") return true;
  if (v === "uncategorised") return isUncategorised(i);
  if (v === "recheck") return i.needsRecheck;
  return i.status === v;
}

/** Category filter: the approved category, or for awaiting items the
 * suggested one (by name). */
export function categoryMatches(i: ExpenseItem, categoryId: string, categoryName: string | null): boolean {
  if (!categoryId) return true;
  if (i.status === "approved") return i.categoryId === categoryId;
  return i.status === "awaiting" && i.suggestion?.kind === "category" && i.suggestion.name === categoryName;
}

export function filterExpenses(items: ExpenseItem[], f: ExpenseFilters, categoryName: string | null): ExpenseItem[] {
  const q = f.search.trim().toLowerCase();
  return items.filter(
    (i) =>
      inView(i, f.view) &&
      (!f.payee || (i.payee ?? "") === f.payee) &&
      categoryMatches(i, f.categoryId, categoryName) &&
      (!f.from || i.date >= f.from) &&
      (!f.to || i.date <= f.to) &&
      (!q || [i.payee, i.reference, i.description, i.xeroAccount, String(i.amount)].some((x) => (x ?? "").toLowerCase().includes(q)))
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
    if (i.status !== "approved" || !i.categoryId) continue;
    const cur = m.get(i.categoryId) ?? { total: 0, count: 0 };
    cur.total += i.amount;
    cur.count++;
    m.set(i.categoryId, cur);
  }
  return Array.from(m.entries())
    .map(([id, v]) => ({ name: names.get(id) ?? "Unknown category", total: round2(v.total), count: v.count }))
    .sort((a, b) => b.total - a.total);
}
