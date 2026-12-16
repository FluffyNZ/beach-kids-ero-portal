// Finance → Budgets (Stage 4). Pure and client-safe: budget against actual
// for one funding period, the straight-line projection to the period's end,
// and the warnings. Budgets are as paid (GST inclusive), the same basis as
// the bank and the funding deposit. Estimates (rostered wages, the stock
// order list) are never added to actual spending.

import { round2 } from "@/lib/expenses/funding";
import { daysBetween } from "@/lib/expenses/dashboard";

export type BudgetStatus = "none" | "ok" | "near" | "heading_over" | "over";

export type BudgetLine = {
  categoryId: string;
  name: string;
  archived: boolean;
  budget: number | null;
  budgetId: string | null;
  version: number | null;
  notes: string | null;
  actual: number;
  remaining: number | null;
  /** Actual as a share of the budget (0.5 = 50%); null with no budget, or a $0 budget. */
  used: number | null;
  projected: number;
  status: BudgetStatus;
};

export type BudgetTotals = { budget: number; actual: number; actualBudgeted: number; remaining: number; projected: number; unbudgeted: number; overCount: number; headingOverCount: number };

/** How far through the period today is: 0 before it starts, 1 once it has
 * ended. Counts whole days, both ends included. */
export function periodProgress(start: string, end: string, today: string): { elapsedDays: number; totalDays: number; share: number } {
  const totalDays = Math.max(1, daysBetween(start, end) + 1);
  const elapsedDays = today < start ? 0 : today > end ? totalDays : daysBetween(start, today) + 1;
  return { elapsedDays, totalDays, share: elapsedDays / totalDays };
}

/** Straight-line projection: spending so far at the same daily rate for the
 * whole period. A period that has ended projects to what was spent; one
 * that hasn't started, to nothing. */
export function projectSpend(actual: number, start: string, end: string, today: string): number {
  const p = periodProgress(start, end, today);
  if (p.elapsedDays === 0) return 0;
  if (p.share >= 1) return round2(actual);
  return round2((actual / p.elapsedDays) * p.totalDays);
}

export function statusFor(budget: number | null, actual: number, projected: number): BudgetStatus {
  if (budget === null) return "none";
  if (actual > budget + 0.004) return "over";
  if (projected > budget + 0.004) return "heading_over";
  if (budget > 0 && actual / budget >= 0.9) return "near";
  return "ok";
}

export const STATUS_LABEL: Record<BudgetStatus, string> = {
  none: "No budget",
  ok: "On track",
  near: "Nearly used",
  heading_over: "Heading over",
  over: "Over budget",
};

/** One line per category that has a budget or approved spending in the
 * period (current categories with neither are listed too, at the end, so a
 * budget can be added). */
export function budgetLines(args: {
  categories: Array<{ id: string; name: string; parentId: string | null; sortOrder: number; archived: boolean }>;
  budgets: Array<{ id: string; categoryId: string; amount: number; version: number; notes: string | null }>;
  actualByCategory: Map<string, number>;
  period: { start: string; end: string };
  today: string;
}): { lines: BudgetLine[]; totals: BudgetTotals } {
  const tops = args.categories.filter((c) => c.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const byCat = new Map(args.budgets.map((b) => [b.categoryId, b]));
  const lines: BudgetLine[] = [];
  for (const c of tops) {
    const b = byCat.get(c.id) ?? null;
    const actual = round2(args.actualByCategory.get(c.id) ?? 0);
    if (c.archived && !b && actual === 0) continue;
    const budget = b ? b.amount : null;
    const projected = projectSpend(actual, args.period.start, args.period.end, args.today);
    lines.push({
      categoryId: c.id,
      name: c.name,
      archived: c.archived,
      budget,
      budgetId: b?.id ?? null,
      version: b?.version ?? null,
      notes: b?.notes ?? null,
      actual,
      remaining: budget === null ? null : round2(budget - actual),
      used: budget === null || budget === 0 ? null : actual / budget,
      projected,
      status: statusFor(budget, actual, projected),
    });
  }
  // Budgeted and spent first (by size of budget), then spent with no budget, then the rest.
  const rank = (l: BudgetLine) => (l.budget !== null ? 0 : l.actual > 0 ? 1 : 2);
  lines.sort((a, b) => rank(a) - rank(b) || (b.budget ?? b.actual) - (a.budget ?? a.actual) || a.name.localeCompare(b.name));
  const budgeted = lines.filter((l) => l.budget !== null);
  const totals: BudgetTotals = {
    budget: round2(budgeted.reduce((s, l) => s + (l.budget ?? 0), 0)),
    actual: round2(lines.reduce((s, l) => s + l.actual, 0)),
    actualBudgeted: round2(budgeted.reduce((s, l) => s + l.actual, 0)),
    remaining: 0,
    projected: round2(lines.reduce((s, l) => s + l.projected, 0)),
    unbudgeted: round2(lines.filter((l) => l.budget === null).reduce((s, l) => s + l.actual, 0)),
    overCount: lines.filter((l) => l.status === "over").length,
    headingOverCount: lines.filter((l) => l.status === "heading_over").length,
  };
  totals.remaining = round2(totals.budget - totals.actualBudgeted);
  return { lines, totals };
}

/** A typed budget amount: "" means no budget; otherwise dollars and cents
 * ("1,200", "$450.5"), never negative. */
export function parseBudget(v: string): { ok: true; amount: number | null } | { ok: false } {
  const t = v.replace(/[$,\s]/g, "");
  if (t === "") return { ok: true, amount: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false };
  const n = Number(t);
  return n <= 10000000 ? { ok: true, amount: round2(n) } : { ok: false };
}
