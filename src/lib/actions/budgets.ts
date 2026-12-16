"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";

// Finance → Budgets. Every change goes through expense_budget_set or
// expense_budgets_copy (0130), which check the login and keep the history.
// Nothing here touches spending, funding periods or Xero.

export type BudgetResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  budget_not_authorised: "Only an admin can change budgets.",
  budget_no_period: "That funding period couldn't be found. Refresh the page.",
  budget_bad_amount: "Budgets are dollars and cents, $0 or more.",
  budget_bad_category: "Budgets go on a current top-level category.",
  budget_changed: "Someone changed this budget since you opened the page. Refresh and check it again.",
  budget_same_period: "Choose a different period to copy from.",
};

function friendly(message: string | undefined): string {
  const m = message ?? "";
  for (const k of Object.keys(ERRORS)) if (m.includes(k)) return ERRORS[k];
  if (/expense_budget|does not exist|schema cache/i.test(m)) return "Budgets need database update 0130 applied first.";
  return m || "Something went wrong.";
}

async function isAdmin(): Promise<boolean> {
  return (await getCurrentProfile())?.role === "admin";
}

export type BudgetChange = { categoryId: string; amount: number | null; expectedVersion: number | null };

/** Saves several categories' budgets for one period. Each change is its own
 * recorded step; if one fails the rest still stand and the error names it. */
export async function saveBudgets(input: { periodId: string; changes: BudgetChange[]; note: string }): Promise<BudgetResult<{ changed: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.budget_not_authorised };
  if (!input.changes.length) return { ok: true, changed: 0 };
  if (input.changes.length > 100) return { ok: false, error: "Too many changes at once." };
  const supabase = createClient() as any;
  let changed = 0;
  for (const c of input.changes) {
    if (c.amount !== null && (!Number.isFinite(c.amount) || c.amount < 0)) return { ok: false, error: ERRORS.budget_bad_amount };
    const { data, error } = await supabase.rpc("expense_budget_set", {
      p_period_id: input.periodId,
      p_category_id: c.categoryId,
      p_amount: c.amount === null ? null : Math.round(c.amount * 100) / 100,
      p_note: input.note.trim().slice(0, 500) || null,
      p_expected_version: c.expectedVersion,
    });
    if (error) {
      revalidatePath("/finances/budgets");
      return { ok: false, error: changed ? `${changed} saved, then: ${friendly(error.message)}` : friendly(error.message) };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.changed) changed++;
  }
  revalidatePath("/finances/budgets");
  return { ok: true, changed };
}

export async function copyBudgets(input: { fromPeriodId: string; toPeriodId: string; replace: boolean }): Promise<BudgetResult<{ copied: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.budget_not_authorised };
  const { data, error } = await (createClient() as any).rpc("expense_budgets_copy", { p_from: input.fromPeriodId, p_to: input.toPeriodId, p_replace: input.replace });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/finances/budgets");
  return { ok: true, copied: Number(data ?? 0) };
}
