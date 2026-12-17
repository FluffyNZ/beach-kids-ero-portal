"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { randomUUID } from "crypto";
import { canSafetyCheck, getSafetyChecklist } from "@/lib/data/safety-checks";
import { checklistCtx, completionProblems, overseasOutcome, type ChecklistAnswers } from "@/lib/safety-checks/checklist";
import { buildSafetyCheckPdf, jpegFromDataUrl, jpegSize, safetyPdfName } from "@/lib/safety-checks/pdf";
import { KIND_LABEL, nextDueFrom } from "@/lib/safety-checks/status";
import { CENTRE_NAME } from "@/lib/stock/format";

// Safety checking, stage 1 (0134). Every change goes through a database
// function that records who did it and when; completed checks are never
// edited, only corrected by a new version.

export type SafetyResult = { ok: true; id?: string } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  safety_not_authorised: "Only admin logins can record safety checks.",
  safety_no_staff: "That staff member couldn't be found.",
  safety_bad_kind: "Choose the type of check.",
  safety_bad_date: "Enter the date the check was completed. It can't be in the future.",
  safety_name_required: "Enter who completed the check.",
  safety_outcome_required: "Choose the outcome of the overseas convictions check.",
  safety_bad_outcome: "An outcome only applies to an overseas convictions record.",
  safety_bad_document: "That document isn't one of this person's.",
  safety_reason_required: "Give a reason.",
  safety_not_completed: "Only a completed check can be corrected.",
  safety_already_amended: "This check has already been corrected. Correct the newest version instead.",
  safety_bad_worker_type: "Choose core or non-core.",
};

function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/safety_check|does not exist|schema cache/i.test(message ?? "")) return "Safety checking needs the latest database update (0134).";
  return `Couldn't save: ${message ?? "unknown error"}`;
}

function done(staffId: string) {
  revalidatePath(`/staff/${staffId}`);
  revalidatePath("/staff/safety-checking");
  revalidatePath("/dashboard");
}

export type RecordInput = {
  staffId: string;
  kind: "initial" | "periodic" | "early_recheck" | "overseas_convictions";
  completedOn: string;
  completedBy: string;
  documentId: string | null;
  outcome: "none_found" | "conviction_found" | "not_applicable" | null;
  notes: string;
};

const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function recordSafetyCheck(input: RecordInput): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (!input || !isDate(input.completedOn)) return { ok: false, error: MESSAGES.safety_bad_date };
  const { data, error } = await (createClient() as any).rpc("safety_check_record", {
    p_staff_id: input.staffId,
    p_kind: input.kind,
    p_completed_on: input.completedOn,
    p_completed_by_name: input.completedBy,
    p_document_id: input.documentId || null,
    p_outcome: input.kind === "overseas_convictions" ? input.outcome : null,
    p_notes: input.notes || null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, id: data as string };
}

export async function amendSafetyCheck(input: Omit<RecordInput, "kind"> & { checkId: string; reason: string; kind: RecordInput["kind"] }): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (!input || !isDate(input.completedOn)) return { ok: false, error: MESSAGES.safety_bad_date };
  if (!input.reason?.trim()) return { ok: false, error: "Say why the record is being corrected." };
  const { data, error } = await (createClient() as any).rpc("safety_check_amend", {
    p_check_id: input.checkId,
    p_reason: input.reason,
    p_completed_on: input.completedOn,
    p_completed_by_name: input.completedBy,
    p_document_id: input.documentId || null,
    p_outcome: input.kind === "overseas_convictions" ? input.outcome : null,
    p_notes: input.notes || null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, id: data as string };
}

export async function setSafetyWorkerType(input: { staffId: string; workerType: "core" | "non_core"; reason: string }): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (input.workerType === "non_core" && !input.reason?.trim()) return { ok: false, error: "Say why this person is a non-core children's worker." };
  const { error } = await (createClient() as any).rpc("safety_worker_type_set", { p_staff_id: input.staffId, p_worker_type: input.workerType, p_reason: input.reason || null });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Stage 2 (0135): the checklists
// ---------------------------------------------------------------------------

Object.assign(MESSAGES, {
  safety_already_in_progress: "A check is already in progress for this person. Continue that one, or discard it first.",
  safety_not_in_progress: "This check isn't in progress any more. Reload the page.",
  safety_changed_elsewhere: "This check was changed in another window. Reload the page to see the latest answers.",
  safety_bad_answers: "The answers couldn't be saved. Reload the page and try again.",
  safety_decision_required: "Choose a decision in the risk assessment.",
});

const STAFF_BUCKET = process.env.NEXT_PUBLIC_STAFF_DOCUMENTS_BUCKET || "staff-documents";

function validAnswers(a: unknown): a is ChecklistAnswers {
  return Boolean(a && typeof a === "object" && (a as any).v === 1 && (a as any).steps && typeof (a as any).steps === "object" && !Array.isArray((a as any).steps));
}

export async function startSafetyCheck(input: { staffId: string; kind: "initial" | "periodic" | "early_recheck" }): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (input.kind !== "initial" && input.kind !== "periodic" && input.kind !== "early_recheck") return { ok: false, error: MESSAGES.safety_bad_kind };
  const { data, error } = await (createClient() as any).rpc("safety_check_start", { p_staff_id: input.staffId, p_kind: input.kind });
  if (error) return { ok: false, error: friendly(error.message).replace("(0134)", "(0135)") };
  done(input.staffId);
  return { ok: true, id: data as string };
}

export type DraftResult = { ok: true; version: number } | { ok: false; error: string };

export async function saveSafetyDraft(input: { staffId: string; checkId: string; answers: ChecklistAnswers; version: number }): Promise<DraftResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (!validAnswers(input.answers)) return { ok: false, error: MESSAGES.safety_bad_answers };
  const { data, error } = await (createClient() as any).rpc("safety_check_save", { p_check_id: input.checkId, p_answers: input.answers, p_expected_version: input.version });
  if (error) return { ok: false, error: friendly(error.message) };
  return { ok: true, version: Number(data) };
}

export async function abandonSafetyCheck(input: { staffId: string; checkId: string; reason: string }): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (!input.reason?.trim()) return { ok: false, error: "Say why this check is being discarded." };
  const { error } = await (createClient() as any).rpc("safety_check_abandon", { p_check_id: input.checkId, p_reason: input.reason.trim() });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true };
}

export type CompleteResult = { ok: true; nextDue: string; documentId: string } | { ok: false; error: string; problems?: string[]; version?: number };

/**
 * Saves the answers, checks nothing is left open (on the server, from the
 * database's own view of the person), draws the signed PDF, files it under
 * the person's Safety Checking documents and completes the check. If the
 * last step fails the PDF is removed again, so nothing half-done is left.
 */
export async function completeSafetyCheck(input: { staffId: string; checkId: string; answers: ChecklistAnswers; version: number }): Promise<CompleteResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  if (!validAnswers(input.answers)) return { ok: false, error: MESSAGES.safety_bad_answers };
  const supabase = createClient() as any;
  const saved = await saveSafetyDraft(input);
  if (!saved.ok) return saved;
  // The answers are saved now: tell the page the new version if anything below fails.
  const version = saved.version;

  const data = await getSafetyChecklist(input.staffId, input.checkId);
  if (data.state !== "ready") return { ok: false, error: data.state === "needs_update" ? "Safety checking needs the latest database update (0135)." : "This check couldn't be found.", version };
  if (data.check.status !== "in_progress") return { ok: false, error: MESSAGES.safety_not_in_progress, version };
  const ctx = checklistCtx(data);
  const answers = input.answers;
  const problems = completionProblems(ctx, answers);
  if (problems.length) return { ok: false, error: "Some steps still need answers.", problems, version };

  const so = answers.steps.signoff ?? {};
  const completedOn = String(so.date);
  const jpeg = jpegFromDataUrl(so.signature);
  const size = jpeg ? jpegSize(jpeg) : null;
  if (!jpeg || !size) return { ok: false, error: "Sign in the signature box, then try again.", version };

  const pdf = buildSafetyCheckPdf({
    checkId: input.checkId,
    centreName: CENTRE_NAME,
    personName: data.person.name,
    role: data.person.role,
    workerType: data.person.workerType,
    ctx,
    answers,
    completedOn,
    nextDue: nextDueFrom(completedOn),
    signature: { jpeg, ...size },
  });
  const filename = safetyPdfName(data.person.name, data.check.kind, completedOn);
  const storagePath = `${completedOn.slice(0, 4)}/${randomUUID()}-${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const { error: upErr } = await supabase.storage.from(STAFF_BUCKET).upload(storagePath, pdf, { contentType: "application/pdf", upsert: false });
  if (upErr) return { ok: false, error: `Couldn't save the PDF: ${upErr.message}`, version };
  const { data: auth } = await supabase.auth.getUser();
  const { data: doc, error: docErr } = await supabase
    .from("staff_documents")
    .insert({
      staff_id: input.staffId,
      category: "safety_check",
      storage_path: storagePath,
      original_filename: filename,
      mime_type: "application/pdf",
      file_size_bytes: pdf.byteLength,
      document_date: completedOn,
      expiry_date: null,
      notes: `${data.check.kind === "initial" ? "Initial safety check" : KIND_LABEL[data.check.kind]} completed in Earlydesk`,
      uploaded_by: auth?.user?.id ?? null,
    })
    .select("id")
    .single();
  if (docErr || !doc) {
    await supabase.storage.from(STAFF_BUCKET).remove([storagePath]);
    return { ok: false, error: `Couldn't save the PDF: ${docErr?.message ?? "unknown error"}`, version };
  }
  const { data: due, error } = await supabase.rpc("safety_check_complete", {
    p_check_id: input.checkId,
    p_answers: answers,
    p_completed_on: completedOn,
    p_completed_by_name: String(so.name ?? ""),
    p_decision: String(answers.steps.risk?.decision ?? ""),
    p_outcome: overseasOutcome(ctx, answers),
    p_document_id: doc.id,
  });
  if (error) {
    await supabase.from("staff_documents").delete().eq("id", doc.id);
    await supabase.storage.from(STAFF_BUCKET).remove([storagePath]);
    return { ok: false, error: friendly(error.message), version };
  }
  done(input.staffId);
  revalidatePath(`/staff/${input.staffId}/safety-check`);
  return { ok: true, nextDue: String(due), documentId: doc.id };
}

/**
 * Rebuilds a completed Earlydesk checklist's signed PDF from its saved answers
 * and replaces the file in place (same document, same place on the profile).
 * Nothing about the check itself changes.
 */
export async function rebuildSafetyCheckPdf(input: { staffId: string; checkId: string }): Promise<SafetyResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: MESSAGES.safety_not_authorised };
  const supabase = await createClient();
  const data = await getSafetyChecklist(input.staffId, input.checkId);
  if (data.state !== "ready") return { ok: false, error: "This check couldn't be found." };
  if (data.check.status !== "completed" || !data.check.completedOn || !data.check.documentId) return { ok: false, error: "Only a completed checklist with a saved PDF can be rebuilt." };
  const answers = data.check.answers as ChecklistAnswers;
  if (!answers || typeof answers !== "object" || !answers.steps) return { ok: false, error: "This check's saved answers couldn't be read." };
  const { data: doc } = await supabase
    .from("staff_documents")
    .select("id, storage_path")
    .eq("id", data.check.documentId)
    .eq("staff_id", input.staffId)
    .eq("category", "safety_check")
    .maybeSingle();
  if (!doc?.storage_path) return { ok: false, error: "This check's PDF couldn't be found." };
  const so = answers.steps.signoff ?? {};
  const jpeg = jpegFromDataUrl(so.signature);
  const size = jpeg ? jpegSize(jpeg) : null;
  const completedOn = data.check.completedOn;
  const pdf = buildSafetyCheckPdf({
    checkId: input.checkId,
    centreName: CENTRE_NAME,
    personName: data.person.name,
    role: data.person.role,
    workerType: data.person.workerType,
    ctx: checklistCtx(data),
    answers,
    completedOn,
    nextDue: nextDueFrom(completedOn),
    signature: jpeg && size ? { jpeg, ...size } : null,
  });
  const { error: upErr } = await supabase.storage.from(STAFF_BUCKET).upload(doc.storage_path, pdf, { contentType: "application/pdf", upsert: true });
  if (upErr) return { ok: false, error: `Couldn't save the PDF: ${upErr.message}` };
  await supabase.from("staff_documents").update({ file_size_bytes: pdf.byteLength }).eq("id", doc.id);
  done(input.staffId);
  return { ok: true, id: doc.id };
}
