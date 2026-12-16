import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { currentPeriod, getMatchExpensesData, type ExpenseCategory } from "@/lib/data/expenses";
import { getStaffCostWeek } from "@/lib/data/staff-costs";
import { mondayOf, partsOf } from "@/lib/expenses/dashboard";
import { budgetLines, periodProgress, type BudgetLine, type BudgetTotals } from "@/lib/expenses/budgets";
import { round2 } from "@/lib/expenses/funding";

// Finance → Budgets (Stage 4). Read-only here; changes go through
// lib/actions/budgets.ts and the 0130 functions, which keep the history.
// Admin only. Rostered wages are an estimate (totals only, never a person's
// pay) and the stock order list is an estimate; neither is added to actual
// spending.

export type BudgetPeriod = { id: string; label: string; start: string; end: string; current: boolean };
export type BudgetEvent = { at: string; action: string; categoryName: string; oldAmount: number | null; newAmount: number | null; note: string | null; actorName: string | null };

export type BudgetsData =
  | { state: "not_authorised" }
  | { state: "needs_update"; which: "0128" | "0130" }
  | { state: "no_periods" }
  | {
      state: "ready";
      today: string;
      periods: BudgetPeriod[];
      period: BudgetPeriod;
      progress: { elapsedDays: number; totalDays: number; share: number };
      categories: ExpenseCategory[];
      lines: BudgetLine[];
      totals: BudgetTotals;
      awaiting: { total: number; count: number };
      history: BudgetEvent[];
      estimates: {
        wages: { cents: number; weeks: number; firstWeek: string | null; incomplete: boolean } | null;
        stock: { total: number; priced: number; unpriced: number } | null;
      };
    };

function d10(v: any): string {
  return String(v).slice(0, 10);
}

export async function getBudgetsData(periodId?: string): Promise<BudgetsData> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient() as any;
  const today = nzTodayDateString();
  const [periodsRes, probe] = await Promise.all([
    supabase.from("funding_periods").select("id, label, period_start, period_end").order("period_start", { ascending: false }),
    supabase.from("expense_budgets").select("id").limit(1),
  ]);
  if (periodsRes.error) return { state: "needs_update", which: "0128" };
  if (probe.error) return { state: "needs_update", which: "0130" };
  const rows = ((periodsRes.data ?? []) as any[]).map((p) => ({ id: p.id as string, label: p.label as string, periodStart: d10(p.period_start), periodEnd: d10(p.period_end) }));
  if (!rows.length) return { state: "no_periods" };
  const cur = currentPeriod(rows, today);
  const periods: BudgetPeriod[] = rows.map((p) => ({ id: p.id, label: p.label, start: p.periodStart, end: p.periodEnd, current: cur?.id === p.id }));
  const period = periods.find((p) => p.id === periodId) ?? periods.find((p) => p.current) ?? periods[0];

  const [budgetsRes, eventsRes, expenses] = await Promise.all([
    supabase.from("expense_budgets").select("id, category_id, amount, version, notes").eq("period_id", period.id).is("removed_at", null),
    supabase.from("expense_budget_events").select("*").eq("period_id", period.id).order("at", { ascending: false }).limit(40),
    // Actual spending: what's approved in Match expenses, dated in the period (up to today).
    getMatchExpensesData({ from: period.start, to: period.end < today ? period.end : today }),
  ]);
  if (expenses.state !== "ready") return expenses.state === "not_authorised" ? { state: "not_authorised" } : { state: "needs_update", which: "0128" };

  const actualByCategory = new Map<string, number>();
  let awaiting = 0;
  let awaitingCount = 0;
  for (const i of expenses.items) {
    if (i.status === "awaiting") {
      awaiting += i.amount;
      awaitingCount++;
    }
    if (i.status !== "approved") continue;
    for (const p of partsOf({ date: i.date, amount: i.amount, status: i.status, gst: i.gst, categoryId: i.categoryId, parts: (i.splits ?? []).map((s) => ({ categoryId: s.categoryId, roomId: s.roomId, amount: s.amount, gst: s.gst })) })) {
      actualByCategory.set(p.categoryId, (actualByCategory.get(p.categoryId) ?? 0) + p.amount);
    }
  }
  const { lines, totals } = budgetLines({
    categories: expenses.categories,
    budgets: ((budgetsRes.data ?? []) as any[]).map((b) => ({ id: b.id, categoryId: b.category_id, amount: Number(b.amount), version: b.version, notes: b.notes ?? null })),
    actualByCategory,
    period,
    today,
  });

  const names = await getProfilesMap().catch(() => new Map<string, { full_name: string }>());
  const catName = new Map(expenses.categories.map((c) => [c.id, c.name]));
  const history: BudgetEvent[] = ((eventsRes.data ?? []) as any[]).map((e) => ({
    at: e.at,
    action: e.action,
    categoryName: catName.get(e.category_id) ?? "A category",
    oldAmount: e.old_amount === null || e.old_amount === undefined ? null : Number(e.old_amount),
    newAmount: e.new_amount === null || e.new_amount === undefined ? null : Number(e.new_amount),
    note: e.note ?? null,
    actorName: e.actor ? (names as Map<string, { full_name: string }>).get(e.actor)?.full_name ?? null : null,
  }));

  return {
    state: "ready",
    today,
    periods,
    period,
    progress: periodProgress(period.start, period.end, today),
    categories: expenses.categories,
    lines,
    totals,
    awaiting: { total: round2(awaiting), count: awaitingCount },
    history,
    estimates: { wages: await rosteredWages(period, today), stock: await stockListEstimate() },
  };
}

/** Rostered wages for the weeks still to come in the period (this week
 * on), from Roster → Staff costs. A total only. Null if nothing is rostered. */
async function rosteredWages(period: BudgetPeriod, today: string): Promise<{ cents: number; weeks: number; firstWeek: string | null; incomplete: boolean } | null> {
  if (period.end < today) return null;
  const from = mondayOf(period.start > today ? period.start : today);
  const { data } = await (createClient() as any).from("roster_weeks").select("week_start_date").gte("week_start_date", from).lte("week_start_date", period.end).order("week_start_date");
  const weeks = ((data ?? []) as any[]).map((w) => d10(w.week_start_date)).filter((w, i, a) => a.indexOf(w) === i).slice(0, 26);
  let cents = 0;
  let counted = 0;
  let incomplete = false;
  for (const w of weeks) {
    const wk = await getStaffCostWeek(w).catch(() => null);
    if (!wk || !wk.roster.hasShifts) continue;
    // Only the days inside the period.
    const inside = wk.week.days.filter((d: any) => d.date >= period.start && d.date <= period.end);
    cents += inside.reduce((s: number, d: any) => s + (d.cents ?? 0), 0);
    incomplete = incomplete || wk.week.totals.incomplete;
    counted++;
  }
  return counted ? { cents, weeks: counted, firstWeek: weeks[0] ?? null, incomplete } : null;
}

/** What's on the Stock Orders list now (not yet ordered), at the prices
 * saved on the list. Lines without a price are counted, not guessed. */
async function stockListEstimate(): Promise<{ total: number; priced: number; unpriced: number } | null> {
  const { data, error } = await (createClient() as any).from("stock_items").select("quantity, unit_price_nzd").is("order_id", null);
  if (error) return null;
  const rows = (data ?? []) as any[];
  if (!rows.length) return null;
  let total = 0;
  let priced = 0;
  for (const r of rows) {
    const price = r.unit_price_nzd === null || r.unit_price_nzd === undefined ? null : Number(r.unit_price_nzd);
    if (price === null || !Number.isFinite(price)) continue;
    total += price * (Number(r.quantity) || 0);
    priced++;
  }
  return { total: round2(total), priced, unpriced: rows.length - priced };
}

