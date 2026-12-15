"use server";

// Staff → Import from Smartly (0113). Only an admin login: previews are
// worked out here from the file the person chose (read in the browser, sent
// once, never stored or logged), and an approved import is applied by the
// database in one transaction after it re-checks every profile and link.
// Publishing makes the figures visible to each staff member (their own only).

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPayrollContext, importedBefore } from "@/lib/data/payroll";
import { applyPayload, parseStaffReview, planLeaveRefresh, planStaffReview, type Plan } from "@/lib/payroll/smartly";
import { parseCsv, rowsFromCsv, sha256Hex, type ColumnMap } from "@/lib/payroll/leave-csv";
import { nzTodayDateString } from "@/lib/utils";
import { payrollDetailsProblems } from "@/lib/payroll/details";

const MAX_BYTES = 2_000_000;
const NOT_READY = "Smartly imports need the latest database update (migration 0113) to be run in Supabase first.";
const ADMIN_ONLY = "Only an admin login can import payroll information.";

export type PreviewResult =
  | { ok: true; plan: Plan; sha: string; importedBefore: string | null; read?: { noFigures: string[]; periodFromFile: string | null } }
  | { ok: false; errors: string[] };

export type ApplyResult = { ok: true; importId: string; rows: number; profileChanges: number; skipped: string[] } | { ok: false; error: string };

async function admin(): Promise<string | null> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false ? null : ADMIN_ONLY;
}

function revalidate() {
  revalidatePath("/staff");
  revalidatePath("/staff/import");
  revalidatePath("/staff/[id]", "page");
  revalidatePath("/my/leave");
}

// ---- The confirmed staff review file ----------------------------------------

async function reviewPlan(text: string): Promise<{ ok: true; plan: Plan; sha: string } | { ok: false; errors: string[] }> {
  if (text.length > MAX_BYTES) return { ok: false, errors: ["That file is too large."] };
  const parsed = parseStaffReview(text);
  if (!parsed.ok) return parsed;
  const { ready, ctx } = await getPayrollContext();
  if (!ready) return { ok: false, errors: [NOT_READY] };
  return { ok: true, plan: planStaffReview(parsed.file, ctx), sha: sha256Hex(text) };
}

export async function previewStaffReview(text: string): Promise<PreviewResult> {
  const refused = await admin();
  if (refused) return { ok: false, errors: [refused] };
  const r = await reviewPlan(text);
  if (!r.ok) return r;
  return { ...r, importedBefore: await importedBefore(r.sha) };
}

/** Applies the rows the person approved, exactly as they were previewed. */
export async function applyStaffReview(input: { text: string; approved: Array<{ code: string; fingerprint: string }>; confirmEmployer: boolean }): Promise<ApplyResult> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const r = await reviewPlan(input.text);
  if (!r.ok) return { ok: false, error: r.errors[0] };
  if (r.plan.blocked) return { ok: false, error: r.plan.blocked };
  if (r.plan.employer.needsConfirm && !input.confirmEmployer) return { ok: false, error: `Confirm that ${r.plan.employer.file} is this centre's Smartly employer first.` };
  return apply(r.plan, input.approved, r.sha, input.confirmEmployer);
}

// ---- Regular refresh: Smartly Leave Balances CSV ------------------------------

async function refreshPlan(input: { text: string; columns: ColumnMap; periodEnd: string | null }): Promise<PreviewResult> {
  if (input.text.length > MAX_BYTES) return { ok: false, errors: ["That file is too large."] };
  const read = rowsFromCsv(parseCsv(input.text), input.columns);
  if (read.errors.length) return { ok: false, errors: read.errors };
  if (read.periodFromFile && input.periodEnd && read.periodFromFile !== input.periodEnd) return { ok: false, errors: [`The file says its pay period ends ${read.periodFromFile}, not ${input.periodEnd}.`] };
  const periodEnd = read.periodFromFile ?? input.periodEnd ?? "";
  const { ready, ctx } = await getPayrollContext();
  if (!ready) return { ok: false, errors: [NOT_READY] };
  const plan = planLeaveRefresh({ employer: ctx.employer ?? "", periodEnd, rows: read.rows }, ctx, nzTodayDateString());
  const sha = sha256Hex(`${input.text}\n${periodEnd}`);
  return { ok: true, plan, sha, importedBefore: await importedBefore(sha), read: { noFigures: read.noFigures, periodFromFile: read.periodFromFile } };
}

export async function previewLeaveRefresh(input: { text: string; columns: ColumnMap; periodEnd: string | null }): Promise<PreviewResult> {
  const refused = await admin();
  if (refused) return { ok: false, errors: [refused] };
  return refreshPlan(input);
}

export async function applyLeaveRefresh(input: { text: string; columns: ColumnMap; periodEnd: string | null; approved: Array<{ code: string; fingerprint: string }> }): Promise<ApplyResult> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const r = await refreshPlan(input);
  if (!r.ok) return { ok: false, error: r.errors[0] };
  if (r.plan.blocked) return { ok: false, error: r.plan.blocked };
  const res = await apply(r.plan, input.approved, r.sha, false);
  if (res.ok) {
    // Remember which columns hold which figure (header names only).
    const clean = Object.fromEntries(Object.entries(input.columns).filter(([, v]) => typeof v === "string" && v.length <= 120));
    await (createClient().from("payroll_settings") as any).update({ leave_csv_columns: clean }).eq("id", true);
  }
  return res;
}

// ---- Shared ------------------------------------------------------------------

function friendly(message: string): string {
  if (/not_allowed/.test(message)) return ADMIN_ONLY;
  if (/employer_mismatch/.test(message)) return "The file is for a different payroll employer than this centre's. Nothing was imported.";
  if (/employer_not_set/.test(message)) return "Confirm the payroll employer first. Nothing was imported.";
  if (/nothing_to_apply/.test(message)) return "There was nothing to import.";
  const changed = /changed: (.*)/.exec(message);
  if (changed) return `Something changed since the preview (${changed[1]}). Nothing was imported: preview the file again.`;
  if (/apply_payroll_import|does not exist|schema cache/i.test(message)) return NOT_READY;
  return "The import couldn't be completed. Nothing was imported. Try again.";
}

async function apply(plan: Plan, approved: Array<{ code: string; fingerprint: string }>, sha: string, confirmEmployer: boolean): Promise<ApplyResult> {
  const { payload, skipped } = applyPayload(plan, approved, sha, confirmEmployer);
  if (skipped.length) return { ok: false, error: `Some rows changed since the preview (${skipped.join(", ")}). Nothing was imported: preview the file again.` };
  if (payload.rows.length === 0) return { ok: false, error: "Tick the rows to import first." };
  const { data, error } = await (createClient() as any).rpc("apply_payroll_import", { p: payload });
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  revalidate();
  const res = data as { import_id: string; rows: number; profile_changes: number };
  return { ok: true, importId: res.import_id, rows: res.rows, profileChanges: res.profile_changes, skipped: [] };
}

/** Makes an import's balances visible to each staff member (their own only). */
export async function publishPayrollImport(importId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const me = await getCurrentProfile();
  const { data, error } = await (createClient().from("payroll_imports") as any)
    .update({ published_at: new Date().toISOString(), published_by: me?.id ?? null })
    .eq("id", importId)
    .is("published_at", null)
    .select("id");
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  if (!((data ?? []) as any[]).length) return { ok: false, error: "That import was already published, or couldn't be found." };
  revalidate();
  return { ok: true };
}

/** Staff profile → Leave → Payroll details (0118): IRD number and bank
 * account. Admin only; nothing is sent to Smartly. */
export async function savePayrollDetails(staffId: string, input: { ird: string; bank: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const checked = payrollDetailsProblems(input);
  if (checked.errors.length) return { ok: false, error: checked.errors.join(" ") };
  const supabase = createClient();
  const { data: staff } = await supabase.from("staff").select("id").eq("id", staffId).maybeSingle();
  if (!staff) return { ok: false, error: "Staff member not found." };
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await (supabase.from("staff_payroll_details") as any).upsert(
    { staff_id: staffId, ird_number: checked.ird, bank_account: checked.bank, updated_at: new Date().toISOString(), updated_by: auth?.user?.id ?? null },
    { onConflict: "staff_id" }
  );
  if (error) return { ok: false, error: /staff_payroll_details|does not exist|schema cache/i.test(error.message) ? "This needs the latest database update (migration 0118) to be run in Supabase first." : `Couldn't save: ${error.message}` };
  revalidatePath(`/staff/${staffId}`);
  return { ok: true };
}
