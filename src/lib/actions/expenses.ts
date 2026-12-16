"use server";

import { createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getExpenseHistory as loadHistory, type ExpenseHistoryEntry } from "@/lib/data/expenses";
import { parseStatementCsv } from "@/lib/expenses/statement-csv";
import { autoLinkStatementLines } from "@/lib/expenses/link";
import { EXCLUDE_TYPES } from "@/lib/expenses/suggest";

// Finance → Match expenses. Read-only towards Xero: nothing here calls
// Xero at all. Decisions go through expense_review_decide (0128), which
// checks the login, records history and can't be bypassed.

export type ExpenseResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  expense_not_authorised: "Only an admin can review expenses.",
  expense_missing: "That transaction couldn't be found — refresh the page.",
  expense_changed: "Someone changed this transaction since you opened it. Refresh and check it again.",
  expense_category_required: "Choose a category to approve it.",
  expense_exclude_type_required: "Choose why it's excluded.",
  expense_reason_required: "Add a short reason.",
  expense_not_outgoing: "Only money going out can be an expense.",
  expense_not_decided: "It hasn't been approved or excluded yet.",
  expense_no_recheck: "There's nothing to recheck.",
  expense_line_matched: "This bank statement line is the same as a Xero transaction; review it there.",
  expense_link_mismatch: "That Xero transaction has a different amount or direction.",
  expense_receipt_linked: "That Xero transaction is already linked to another statement line.",
};

function friendly(message: string | undefined): string {
  const m = message ?? "";
  for (const k of Object.keys(ERRORS)) if (m.includes(k)) return ERRORS[k];
  if (/expense_review|bank_statement|funding_periods|does not exist|schema cache|function .* not found/i.test(m)) return "Match expenses needs database update 0128 applied first.";
  return m || "Something went wrong.";
}

async function isAdmin(): Promise<boolean> {
  return (await getCurrentProfile())?.role === "admin";
}

function refresh() {
  revalidatePath("/finances/match-expenses");
  revalidatePath("/finances/funding");
}

export type DecideInput = {
  receiptId?: string | null;
  lineId?: string | null;
  action: "approve" | "exclude" | "reopen" | "clear_recheck";
  categoryId?: string | null;
  excludeType?: string | null;
  reason?: string | null;
  expectedVersion?: number | null;
};

export async function decideExpense(input: DecideInput): Promise<ExpenseResult<{ status: string; version: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.expense_not_authorised };
  if (!input.receiptId === !input.lineId) return { ok: false, error: ERRORS.expense_missing };
  if (input.action === "exclude" && !EXCLUDE_TYPES.some((t) => t.key === input.excludeType)) return { ok: false, error: ERRORS.expense_exclude_type_required };
  const reason = (input.reason ?? "").trim().slice(0, 1000);
  const { data, error } = await (createClient() as any).rpc("expense_review_decide", {
    p_receipt_id: input.receiptId ?? null,
    p_statement_line_id: input.lineId ?? null,
    p_action: input.action,
    p_category_id: input.action === "approve" ? input.categoryId ?? null : null,
    p_exclude_type: input.action === "exclude" ? input.excludeType ?? null : null,
    p_reason: reason || null,
    p_expected_version: input.expectedVersion ?? null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  const row = Array.isArray(data) ? data[0] : data;
  refresh();
  return { ok: true, status: row?.status ?? input.action, version: Number(row?.version ?? 0) };
}

/** Excludes several transactions at once (e.g. all the drawings). Only
 * ones still awaiting review are changed; decided ones are left alone. */
export async function excludeExpenses(input: { targets: Array<{ receiptId?: string | null; lineId?: string | null; expectedVersion?: number | null }>; excludeType: string; reason: string }): Promise<ExpenseResult<{ changed: number; skipped: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.expense_not_authorised };
  if (!EXCLUDE_TYPES.some((t) => t.key === input.excludeType)) return { ok: false, error: ERRORS.expense_exclude_type_required };
  if (!input.reason.trim()) return { ok: false, error: ERRORS.expense_reason_required };
  if (input.targets.length === 0 || input.targets.length > 500) return { ok: false, error: "Choose between 1 and 500 transactions." };
  const supabase = createClient() as any;
  let changed = 0;
  let skipped = 0;
  for (const t of input.targets) {
    // Never overwrite a decision made since the list was loaded.
    let q = supabase.from("expense_reviews").select("status, version");
    q = t.receiptId ? q.eq("receipt_id", t.receiptId) : q.eq("statement_line_id", t.lineId);
    const { data: cur } = await q.maybeSingle();
    if (cur && cur.status !== "awaiting") {
      skipped++;
      continue;
    }
    const { error } = await supabase.rpc("expense_review_decide", {
      p_receipt_id: t.receiptId ?? null,
      p_statement_line_id: t.lineId ?? null,
      p_action: "exclude",
      p_category_id: null,
      p_exclude_type: input.excludeType,
      p_reason: input.reason.trim().slice(0, 1000),
      p_expected_version: cur ? cur.version : null,
    });
    if (error) skipped++;
    else changed++;
  }
  refresh();
  return { ok: true, changed, skipped };
}

export async function getExpenseHistory(target: { receiptId?: string | null; lineId?: string | null }): Promise<ExpenseHistoryEntry[]> {
  return loadHistory(target);
}

/** Links a bank statement line to the Xero transaction it's the same as. */
export async function linkStatementLine(lineId: string, receiptId: string): Promise<ExpenseResult<{ result: string }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.expense_not_authorised };
  const { data, error } = await (createClient() as any).rpc("bank_statement_line_link", { p_line_id: lineId, p_receipt_id: receiptId });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, result: String(data ?? "linked") };
}

const MAX_CSV_BYTES = 2_000_000;

/** Imports a bank statement CSV. Lines already imported (from this file or
 * any other) are skipped; lines that are the same as a Xero transaction are
 * linked, so no money is counted twice. Nothing is approved. */
export async function importBankStatement(formData: FormData): Promise<ExpenseResult<{ added: number; duplicates: number; linked: number; problems: string[]; outgoing: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.expense_not_authorised };
  const me = await getCurrentProfile();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a CSV file." };
  if (file.size > MAX_CSV_BYTES) return { ok: false, error: "That file is larger than 2 MB. Export a shorter date range." };
  if (!/\.csv$/i.test(file.name) && !/csv|text\/plain/i.test(file.type)) return { ok: false, error: "Use a CSV export from the bank." };
  const text = await file.text();
  const parsed = parseStatementCsv(text);
  if (parsed.lines.length === 0) return { ok: false, error: parsed.problems[0] ?? "No transactions were found in that file." };
  const sha = createHash("sha256").update(text).digest("hex");
  const supabase = createClient() as any;

  const { data: already } = await supabase.from("bank_statement_imports").select("id").eq("file_sha256", sha).maybeSingle();
  if (already) return { ok: false, error: "This exact file has already been imported. Nothing was added." };

  // Which lines are already stored (from any earlier file)?
  const keys = parsed.lines.map((l) => l.line_key);
  const existing = new Set<string>();
  for (let i = 0; i < keys.length; i += 300) {
    const { data, error } = await supabase.from("bank_statement_lines").select("line_key").in("line_key", keys.slice(i, i + 300));
    if (error) return { ok: false, error: friendly(error.message) };
    ((data ?? []) as any[]).forEach((r) => existing.add(r.line_key));
  }
  const fresh = parsed.lines.filter((l) => !existing.has(l.line_key));
  const { data: imp, error: impError } = await supabase
    .from("bank_statement_imports")
    .insert({ file_name: file.name.slice(0, 200), file_sha256: sha, line_count: parsed.lines.length, added_count: fresh.length, duplicate_count: parsed.lines.length - fresh.length, imported_by: me?.id ?? null })
    .select("id")
    .single();
  if (impError || !imp) return { ok: false, error: friendly(impError?.message) };
  for (let i = 0; i < fresh.length; i += 200) {
    const { error } = await supabase.from("bank_statement_lines").insert(fresh.slice(i, i + 200).map((l) => ({ ...l, import_id: imp.id })));
    if (error) return { ok: false, error: friendly(error.message) };
  }
  const { data: conn } = await supabase.from("xero_connection").select("bank_account_id").eq("id", true).maybeSingle();
  const linked = await autoLinkStatementLines(supabase, conn?.bank_account_id ?? null);
  refresh();
  return { ok: true, added: fresh.length, duplicates: parsed.lines.length - fresh.length, linked, problems: parsed.problems.slice(0, 20), outgoing: fresh.filter((l) => l.direction === "out").length };
}
