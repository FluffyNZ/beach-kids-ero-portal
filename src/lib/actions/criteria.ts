"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ComplianceStatus, EvidenceStatusValue } from "@/lib/supabase/database.types";

// Criterion assessment updates. Each one changes only its own field:
// uploading evidence, completing a task or saving review dates never
// changes the assessment, and the assessment never changes them — with one
// existing rule kept on purpose: marking a criterion N/A also records its
// evidence as Not required (the result says so, so the page can tell you).

export type CriterionResult = { success: true; evidenceSetToNotRequired?: boolean } | { success: false; error: string };

const COMPLIANCE: ComplianceStatus[] = ["not_assessed", "yes", "no", "unsure", "na"];
const EVIDENCE: EvidenceStatusValue[] = ["missing", "partial", "ready", "not_required"];

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

async function ensureAssessmentRow(criterionId: string): Promise<{ userId: string | null; error: string | null }> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { data: existing, error } = await supabase
    .from("criterion_assessments")
    .select("id")
    .eq("criterion_id", criterionId)
    .maybeSingle();
  if (error) return { userId, error: error.message };

  if (!existing) {
    const { error: insertError } = await supabase.from("criterion_assessments").insert({
      criterion_id: criterionId,
      updated_by: userId,
    } as any);
    if (insertError) return { userId, error: insertError.message };
  }
  return { userId, error: null };
}

async function logActivity(criterionId: string, eventType: string, description: string) {
  const supabase = createClient();
  const userId = await currentUserId();
  await supabase.from("activity_log").insert({
    criterion_id: criterionId,
    entity_type: "criterion",
    entity_id: criterionId,
    event_type: eventType,
    description,
    performed_by: userId,
  } as any);
}

function revalidateCriterion(criterionCode: string) {
  revalidatePath(`/checklist/${criterionCode}`);
  revalidatePath("/checklist");
  revalidatePath("/dashboard");
  revalidatePath("/audit-pack");
}

const SAVE_FAILED = "Couldn’t save. Check your connection and try again.";

export async function updateComplianceStatus(
  criterionId: string,
  criterionCode: string,
  status: ComplianceStatus
): Promise<CriterionResult> {
  if (!COMPLIANCE.includes(status)) return { success: false, error: "Choose an assessment." };
  const { userId, error: rowError } = await ensureAssessmentRow(criterionId);
  if (rowError) return { success: false, error: SAVE_FAILED };
  const supabase = createClient();
  const { error } = await (supabase.from("criterion_assessments") as any)
    // Marking something N/A means it doesn't apply to this service at all —
    // so evidence isn't required for it either, without an extra click.
    .update({
      compliance_status: status,
      ...(status === "na" ? { evidence_status: "not_required" as const } : {}),
      updated_by: userId,
    } as any)
    .eq("criterion_id", criterionId);
  if (error) return { success: false, error: SAVE_FAILED };

  await logActivity(criterionId, "compliance_status_changed", `Compliance status set to "${status}"`);
  revalidateCriterion(criterionCode);
  return { success: true, evidenceSetToNotRequired: status === "na" };
}

export async function updateEvidenceStatus(
  criterionId: string,
  criterionCode: string,
  status: EvidenceStatusValue
): Promise<CriterionResult> {
  if (!EVIDENCE.includes(status)) return { success: false, error: "Choose an evidence status." };
  const { userId, error: rowError } = await ensureAssessmentRow(criterionId);
  if (rowError) return { success: false, error: SAVE_FAILED };
  const supabase = createClient();
  const { error } = await (supabase.from("criterion_assessments") as any)
    .update({ evidence_status: status, updated_by: userId } as any)
    .eq("criterion_id", criterionId);
  if (error) return { success: false, error: SAVE_FAILED };

  await logActivity(criterionId, "evidence_status_changed", `Evidence status set to "${status}"`);
  revalidateCriterion(criterionCode);
  return { success: true };
}

export async function updateManagementNotes(criterionId: string, criterionCode: string, notes: string): Promise<CriterionResult> {
  if (notes.length > 10000) return { success: false, error: "Notes are too long to save (10,000 characters at most)." };
  const { userId, error: rowError } = await ensureAssessmentRow(criterionId);
  if (rowError) return { success: false, error: SAVE_FAILED };
  const supabase = createClient();
  const { error } = await (supabase.from("criterion_assessments") as any)
    .update({ management_notes: notes, updated_by: userId } as any)
    .eq("criterion_id", criterionId);
  if (error) return { success: false, error: SAVE_FAILED };

  revalidatePath(`/checklist/${criterionCode}`);
  return { success: true };
}

export async function updateFlag(
  criterionId: string,
  criterionCode: string,
  fields: { is_flagged: boolean; flag_notes: string | null }
): Promise<CriterionResult> {
  const { userId, error: rowError } = await ensureAssessmentRow(criterionId);
  if (rowError) return { success: false, error: SAVE_FAILED };
  const supabase = createClient();
  const { error } = await (supabase.from("criterion_assessments") as any)
    .update({ is_flagged: fields.is_flagged, flag_notes: fields.flag_notes, updated_by: userId } as any)
    .eq("criterion_id", criterionId);
  if (error) {
    return {
      success: false,
      error: /column/i.test(error.message)
        ? "The flag couldn’t be saved: migration 0010_criterion_flag.sql hasn’t been run in Supabase yet."
        : SAVE_FAILED,
    };
  }

  await logActivity(
    criterionId,
    fields.is_flagged ? "flagged" : "unflagged",
    fields.is_flagged ? `Flagged: ${fields.flag_notes ?? "no details given"}` : "Flag cleared"
  );
  revalidateCriterion(criterionCode);
  return { success: true };
}

export async function updateReviewInfo(
  criterionId: string,
  criterionCode: string,
  fields: { last_reviewed_at: string | null; next_review_date: string | null }
): Promise<CriterionResult> {
  const isDate = (v: string | null) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(fields.last_reviewed_at) || !isDate(fields.next_review_date)) return { success: false, error: "Enter valid dates." };
  if (fields.last_reviewed_at && fields.next_review_date && fields.next_review_date < fields.last_reviewed_at) {
    return { success: false, error: "The next review can’t be before the last review." };
  }
  const { userId, error: rowError } = await ensureAssessmentRow(criterionId);
  if (rowError) return { success: false, error: SAVE_FAILED };
  const supabase = createClient();
  const { error } = await (supabase.from("criterion_assessments") as any)
    .update({
      last_reviewed_at: fields.last_reviewed_at,
      next_review_date: fields.next_review_date,
      reviewed_by: userId,
      updated_by: userId,
    } as any)
    .eq("criterion_id", criterionId);
  if (error) return { success: false, error: SAVE_FAILED };

  const parts = [
    fields.last_reviewed_at ? `last reviewed ${fields.last_reviewed_at}` : null,
    fields.next_review_date ? `next review ${fields.next_review_date}` : null,
  ].filter(Boolean);
  await logActivity(criterionId, "reviewed", parts.length ? `Review information updated (${parts.join(", ")})` : "Review information updated");
  revalidateCriterion(criterionCode);
  return { success: true };
}
