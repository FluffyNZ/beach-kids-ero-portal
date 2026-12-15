"use server";

// Staff → Pay parity (0119). Admin logins only (the database refuses anyone
// else too). Starting figures are drafts until an admin approves them; an
// approved one replaces the previous approved figure, which is kept. Pay
// history is previewed from the file in the browser and imported only when
// approved; the file itself isn't stored. Nothing is sent to anyone and
// nothing goes to Smartly.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPayImportContext, payImportedBefore } from "@/lib/data/pay-parity";
import { readPayHistory } from "@/lib/pay-parity/pay-history";
import { planPayImport, type ImportPlan } from "@/lib/pay-parity/import-plan";
import { maxStep, QUALIFICATION_GROUPS, type FundingLevel, type QualificationGroup } from "@/lib/pay-parity/scales";
import { sha256Hex } from "@/lib/payroll/leave-csv";
import { isIsoDate } from "@/lib/payroll/smartly";
import { nzTodayDateString } from "@/lib/utils";
import { balanceProblems, type BalanceInput } from "@/lib/pay-parity/balance";

const ADMIN_ONLY = "Only an admin login can see or change pay parity.";
const NOT_READY = "Pay parity needs the latest database update (migration 0119) to be run in Supabase first.";
const MAX_BYTES = 3_000_000;
type Result = { ok: true } | { ok: false; error: string };

async function admin(): Promise<string | null> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false ? null : ADMIN_ONLY;
}
const friendly = (m: string) => (/pay_parity|pay_history|does not exist|schema cache/i.test(m) ? NOT_READY : /row-level security|permission/i.test(m) ? ADMIN_ONLY : `Couldn't save: ${m}`);
const refresh = () => revalidatePath("/staff/pay-parity");
async function userId() {
  const { data } = await createClient().auth.getUser();
  return data?.user?.id ?? null;
}

export async function savePayParitySettings(input: { fundingLevel: FundingLevel; attestedSince: string | null }): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  if (!["base", "parity", "extended_parity", "full_parity"].includes(input.fundingLevel)) return { ok: false, error: "Choose a funding level." };
  if (input.attestedSince && !isIsoDate(input.attestedSince)) return { ok: false, error: "That date isn't valid." };
  const { error } = await (createClient().from("pay_parity_settings") as any)
    .update({ funding_level: input.fundingLevel, attested_since: input.attestedSince || null, updated_at: new Date().toISOString(), updated_by: await userId() })
    .eq("id", "default");
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true };
}

export async function savePayParityTeacher(staffId: string, input: { tracked: boolean; group: QualificationGroup | null; notes: string }): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  if (input.group && !QUALIFICATION_GROUPS.some((g) => g.key === input.group)) return { ok: false, error: "Choose a qualification group." };
  if ((input.notes ?? "").length > 500) return { ok: false, error: "Notes can be up to 500 characters." };
  const supabase = createClient();
  const { data: staff } = await supabase.from("staff").select("id").eq("id", staffId).maybeSingle();
  if (!staff) return { ok: false, error: "Staff member not found." };
  const { error } = await (supabase.from("pay_parity_teachers") as any).upsert(
    { staff_id: staffId, tracked: input.tracked, qualification_group: input.group, notes: input.notes.trim() || null, updated_at: new Date().toISOString(), updated_by: await userId() },
    { onConflict: "staff_id" },
  );
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true };
}

/** Saves (or replaces) the draft starting figure. The approved one is untouched. */
export async function savePayParityDraft(staffId: string, input: BalanceInput): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const [{ data: teacher }, { data: settings }] = await Promise.all([
    (supabase.from("pay_parity_teachers") as any).select("qualification_group").eq("staff_id", staffId).maybeSingle(),
    (supabase.from("pay_parity_settings") as any).select("funding_level").eq("id", "default").maybeSingle(),
  ]);
  if (!teacher) return { ok: false, error: "Add this teacher to pay parity first." };
  const problems = balanceProblems(input, maxStep(teacher.qualification_group, (settings?.funding_level ?? "full_parity") as FundingLevel), nzTodayDateString());
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const { error: delError } = await (supabase.from("pay_parity_balances") as any).delete().eq("staff_id", staffId).eq("status", "draft");
  if (delError) return { ok: false, error: friendly(delError.message ?? "") };
  const { error } = await (supabase.from("pay_parity_balances") as any).insert({
    staff_id: staffId,
    step: input.step,
    on_step_since: input.onStepSince || null,
    hours_towards_next: Math.round(input.hoursTowardsNext * 100) / 100,
    as_at: input.asAt,
    count_part_week: input.countPartWeek,
    source: input.source,
    evidence: input.evidence.trim() || null,
    status: "draft",
    created_by: await userId(),
  });
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true };
}

export async function discardPayParityDraft(balanceId: string): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const { error } = await (createClient().from("pay_parity_balances") as any).delete().eq("id", balanceId).eq("status", "draft");
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true };
}

/** Approves a draft. The previous approved figure is kept, marked replaced. */
export async function approvePayParityDraft(balanceId: string): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: draft } = await (supabase.from("pay_parity_balances") as any).select("id, staff_id, status, superseded_at").eq("id", balanceId).maybeSingle();
  if (!draft || draft.status !== "draft" || draft.superseded_at) return { ok: false, error: "That draft has already been approved or removed. Refresh the page." };
  const now = new Date().toISOString();
  const { data: old, error: e1 } = await (supabase.from("pay_parity_balances") as any)
    .update({ superseded_at: now })
    .eq("staff_id", draft.staff_id)
    .eq("status", "approved")
    .is("superseded_at", null)
    .select("id");
  if (e1) return { ok: false, error: friendly(e1.message ?? "") };
  const { error: e2 } = await (supabase.from("pay_parity_balances") as any).update({ status: "approved", approved_at: now, approved_by: await userId() }).eq("id", balanceId).eq("status", "draft");
  if (e2) {
    // Put the previous figure back so the teacher always has one.
    const ids = ((old ?? []) as any[]).map((o) => o.id);
    if (ids.length) await (supabase.from("pay_parity_balances") as any).update({ superseded_at: null }).in("id", ids);
    return { ok: false, error: friendly(e2.message ?? "") };
  }
  refresh();
  return { ok: true };
}

// ---- Pay history from Smartly ------------------------------------------------

export type PayPreview = { ok: true; plan: ImportPlan; sha: string; importedBefore: string | null; readErrors: string[] } | { ok: false; errors: string[] };

async function plan(text: string): Promise<PayPreview> {
  if (text.length > MAX_BYTES) return { ok: false, errors: ["That file is too large."] };
  const read = readPayHistory(text);
  if (!read.lines.length) return { ok: false, errors: read.errors.length ? read.errors : ["No pay lines were found."] };
  const ctx = await getPayImportContext();
  if (!ctx.ready) return { ok: false, errors: [NOT_READY] };
  const p = planPayImport(read.lines, { ...ctx, today: nzTodayDateString() });
  return { ok: true, plan: p, sha: sha256Hex(text), importedBefore: null, readErrors: read.errors };
}

export async function previewPayHistory(text: string): Promise<PayPreview> {
  const refused = await admin();
  if (refused) return { ok: false, errors: [refused] };
  const r = await plan(text);
  if (!r.ok) return r;
  return { ...r, importedBefore: await payImportedBefore(r.sha) };
}

/** Imports the new lines for the people ticked, exactly as previewed. */
export async function applyPayHistory(input: { text: string; fileName: string; staffIds: string[]; expect: Record<string, number> }): Promise<{ ok: true; rows: number } | { ok: false; error: string }> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const r = await plan(input.text);
  if (!r.ok) return { ok: false, error: r.errors.join(" ") };
  const chosen = r.plan.people.filter((p) => p.staffId && (p.match === "code" || p.match === "name") && input.staffIds.includes(p.staffId));
  const changed = chosen.filter((p) => input.expect[p.staffId!] !== p.newCount).map((p) => p.profileName ?? p.fileName);
  if (changed.length || chosen.length !== input.staffIds.length) return { ok: false, error: `Something changed since the preview${changed.length ? ` (${changed.join(", ")})` : ""}. Nothing was imported: preview the file again.` };
  const lines = chosen.flatMap((p) => p.lines.filter((l) => l.status === "new").map((l) => ({ ...l, staffId: p.staffId! })));
  if (!lines.length) return { ok: false, error: "There's nothing new to import for the people ticked." };
  const supabase = createClient();
  const dates = lines.map((l) => l.periodEnd).sort();
  const { data: imp, error: e1 } = await (supabase.from("pay_history_imports") as any)
    .insert({ file_sha256: r.sha, file_name: input.fileName.slice(0, 200) || null, period_from: dates[0], period_to: dates[dates.length - 1], row_count: lines.length, approved_by: await userId() })
    .select("id")
    .single();
  if (e1 || !imp) return { ok: false, error: friendly(e1?.message ?? "") };
  const { error: e2 } = await (supabase.from("pay_history_rows") as any).insert(
    lines.map((l) => ({
      import_id: imp.id,
      staff_id: l.staffId,
      period_end: l.periodEnd,
      hours_paid: l.hoursPaid,
      leave_hours: l.leaveHours,
      days_paid: l.daysPaid,
      normal_pay: l.normalPay,
      gross_pay: l.grossPay,
      row_key: l.rowKey,
    })),
  );
  if (e2) {
    await (supabase.from("pay_history_imports") as any).delete().eq("id", imp.id);
    return { ok: false, error: /duplicate|pay_history_rows_once/i.test(e2.message ?? "") ? "Some of these lines were imported in the meantime. Nothing was imported: preview the file again." : friendly(e2.message ?? "") };
  }
  refresh();
  return { ok: true, rows: lines.length };
}

/** Removes an import and its pay lines. Starting figures aren't touched. */
export async function undoPayHistoryImport(importId: string): Promise<Result> {
  const refused = await admin();
  if (refused) return { ok: false, error: refused };
  const { data, error } = await (createClient().from("pay_history_imports") as any).delete().eq("id", importId).select("id");
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  if (!((data ?? []) as any[]).length) return { ok: false, error: "That import couldn't be found." };
  refresh();
  return { ok: true };
}
