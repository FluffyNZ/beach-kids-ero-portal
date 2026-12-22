"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { ieMissing, getIeState } from "@/lib/data/evaluation";
import { SETUP_MESSAGE } from "@/lib/evaluation/constants";
import { buildSummaryPdf, summaryPdfName } from "@/lib/evaluation/summary-pdf";
import { createQuickTask, organiseTask } from "@/lib/actions/quick-tasks";
import { saveWork } from "@/lib/actions/growth";
import { getMyGrowth } from "@/lib/data/growth";
import { ieDateTime } from "@/lib/evaluation/constants";

// Internal evaluation (0157): every change goes through one of the ie_*
// database functions, which check who is asking on every call. Nothing here
// trusts an author, role or audience sent from the page. No text a person
// wrote is ever logged.

export type IeFail = { ok: false; error: string; conflict?: boolean; setup?: boolean };
export type IeOkRes<T = {}> = { ok: true } & T;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Login ids are uuids in the database (which checks the type); kept loose here so a malformed id is simply refused there.
const PID = /^[0-9a-z][0-9a-z-]{0,63}$/i;
const EVIDENCE_BUCKET = process.env.NEXT_PUBLIC_EVIDENCE_BUCKET || "evidence";

function friendly(error: { code?: string; message?: string }, fallback: string): IeFail {
  if (ieMissing(error)) return { ok: false, error: SETUP_MESSAGE, setup: true };
  const msg = error.message ?? "";
  if (error.code === "40001") return { ok: false, error: msg || "This changed since you opened it. Reload, then try again.", conflict: true };
  if (error.code === "42501") return { ok: false, error: /permission denied/i.test(msg) ? "You don't have access to do that." : msg };
  if (error.code === "22023" && msg) return { ok: false, error: msg };
  return { ok: false, error: fallback };
}

async function call<T = any>(fn: string, args: Record<string, unknown>, fallback: string): Promise<{ ok: true; data: T } | IeFail> {
  try {
    const { data, error } = await (createClient() as any).rpc(fn, args);
    if (error) return friendly(error, fallback);
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: fallback };
  }
}

function refresh(id?: string | null) {
  revalidatePath("/internal-evaluation");
  if (id) revalidatePath(`/internal-evaluation/${id}`);
  revalidatePath("/my/evaluation");
  revalidatePath("/my/evaluation/lead");
  revalidatePath("/my");
}

const SAVE_FAIL = "That couldn't be saved. Everything you entered is still here — check your connection and try again.";

// ---------------------------------------------------------------------------
// Stage 1

export async function ieSaveEvaluation(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number }> | IeFail> {
  const r = await call<{ id: string; version: number }>("ie_save_evaluation", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(r.data.id);
  return { ok: true, id: r.data.id, version: r.data.version };
}

export async function ieSetStage(evaluationId: string, expectedVersion: number, stage: string | null, status: string | null, reason: string): Promise<IeOkRes<{ version: number }> | IeFail> {
  if (!UUID.test(evaluationId)) return { ok: false, error: "That evaluation wasn't found." };
  const r = await call<{ version: number }>("ie_set_stage", { p_eval: evaluationId, p_expected: expectedVersion, p_stage: stage, p_status: status, p_reason: reason ?? "" }, "The stage couldn't be changed. Try again.");
  if (!r.ok) return r;
  refresh(evaluationId);
  revalidatePath("/calendar");
  return { ok: true, version: r.data.version };
}

export async function ieSetLead(evaluationId: string, profileId: string, on: boolean): Promise<IeOkRes | IeFail> {
  if (!UUID.test(evaluationId) || !PID.test(profileId)) return { ok: false, error: "Choose a login from the list." };
  const r = await call("ie_set_lead", { p_eval: evaluationId, p_profile: profileId, p_on: on }, "The lead couldn't be changed. Try again.");
  if (!r.ok) return r;
  refresh(evaluationId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Stage 2

export async function ieSaveContribution(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number; status: string }> | IeFail> {
  const r = await call<{ id: string; version: number; status: string }>("ie_save_contribution", { p: input }, "Your draft couldn't be saved. It's still here — try again.");
  if (!r.ok) return r;
  refresh(typeof input.evaluationId === "string" ? input.evaluationId : null);
  return { ok: true, ...r.data };
}

/** Share with exactly the people the author was shown. */
export async function ieShareContribution(id: string, expectedVersion: number, audience: string[]): Promise<IeOkRes<{ version: number }> | IeFail> {
  if (!UUID.test(id)) return { ok: false, error: "That example wasn't found." };
  const r = await call<{ version: number }>("ie_share_contribution", { p_id: id, p_expected: expectedVersion, p_audience: audience.filter((x) => PID.test(x)) }, "It wasn't shared. It's saved as your draft — try again.");
  if (!r.ok) return r;
  refresh();
  return { ok: true, version: r.data.version };
}

export async function ieCorrectContribution(id: string, expectedVersion: number, input: Record<string, unknown>): Promise<IeOkRes<{ version: number }> | IeFail> {
  const r = await call<{ version: number }>("ie_correct_contribution", { p_id: id, p_expected: expectedVersion, p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh();
  return { ok: true, version: r.data.version };
}

export async function ieWithdrawContribution(id: string): Promise<IeOkRes | IeFail> {
  const r = await call("ie_withdraw_contribution", { p_id: id }, "It couldn't be withdrawn. Try again.");
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** Also start a private draft in My growth. Off by default; a separate share is needed there. */
export async function ieCopyToGrowth(contributionId: string, title: string, text: string): Promise<IeOkRes<{ entryId: string }> | IeFail> {
  if (!UUID.test(contributionId)) return { ok: false, error: "That example wasn't found." };
  const body = (text ?? "").trim();
  if (!body) return { ok: false, error: "Write the de-identified note for your growth cycle." };
  const mine = await getMyGrowth().catch(() => null);
  if (!mine || mine.state !== "ok") return { ok: false, error: "My growth isn't available for your login right now. Your evaluation example is unaffected." };
  if (!mine.current) return { ok: false, error: "You don't have an open growth cycle yet, so nothing was added. Your evaluation example is unaffected." };
  const today = mine.today;
  const r = await saveWork({
    clientKey: randomUUID(),
    cycleId: mine.current.id,
    kind: "note",
    workType: "internal_evaluation",
    title: (title ?? "").trim().slice(0, 200) || "Internal evaluation example",
    workDate: today,
    tried: body.slice(0, 6000),
    sourceKind: "secure_reference",
    sourceId: `ie:${contributionId}`,
    sourceLabel: "Internal evaluation example",
  });
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/my/growth");
  return { ok: true, entryId: r.id };
}

// ---------------------------------------------------------------------------
// Stage 3

export async function ieSaveExcerpt(input: Record<string, unknown>): Promise<IeOkRes<{ id: string }> | IeFail> {
  const r = await call<{ id: string }>("ie_save_excerpt", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  return { ok: true, id: r.data.id };
}

export async function ieSaveKorero(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number }> | IeFail> {
  const r = await call<{ id: string; version: number }>("ie_save_korero", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  revalidatePath("/calendar");
  return { ok: true, ...r.data };
}

export async function ieRespond(input: Record<string, unknown>): Promise<IeOkRes | IeFail> {
  const r = await call("ie_respond", { p: input }, "Your response couldn't be sent. It's still here — try again.");
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  return { ok: true };
}

export async function ieSaveFinding(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number; status: string }> | IeFail> {
  const r = await call<{ id: string; version: number; status: string }>("ie_save_finding", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  return { ok: true, ...r.data };
}

// ---------------------------------------------------------------------------
// Stage 4

export async function ieSaveAction(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number }> | IeFail> {
  const r = await call<{ id: string; version: number }>("ie_save_action", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  revalidatePath("/calendar");
  return { ok: true, ...r.data };
}

export async function ieActionNote(input: Record<string, unknown>): Promise<IeOkRes | IeFail> {
  const r = await call("ie_action_note", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** Add a trial to Tasks: one stable key per trial, so pressing it again (or a
 * retry after a lost answer) never makes a second task. Neutral wording, no
 * licensing criterion. */
export async function ieAddToTasks(evaluationId: string, actionId: string): Promise<IeOkRes<{ taskId: string }> | IeFail> {
  if (!UUID.test(evaluationId) || !UUID.test(actionId)) return { ok: false, error: "That trial wasn't found." };
  const s = await getIeState(evaluationId);
  if (s.kind !== "ok" || !s.viewer.mgmt) return { ok: false, error: "Only management can add trials to Tasks." };
  const a = s.actions.find((x) => x.id === actionId);
  if (!a) return { ok: false, error: "That trial wasn't found." };
  if (a.taskId && a.taskState === "linked") return { ok: true, taskId: a.taskId };
  const link = await call<{ key: string; taskId: string | null; state: string }>("ie_task_link", { p_action: actionId, p_task: null, p_state: null }, "It couldn't be added to Tasks. Try again.");
  if (!link.ok) return link;
  const created = await createQuickTask(link.data.key, "Internal evaluation: trial review");
  if (!created.success) {
    await call("ie_task_link", { p_action: actionId, p_task: null, p_state: "failed" }, "");
    return { ok: false, error: `Not added to Tasks yet: ${created.error} You can try again — it won't make a second task.` };
  }
  const owner = a.ownerProfileId ? s.people.find((p) => p.profileId === a.ownerProfileId) : null;
  let staffId: string | null = null;
  if (owner) {
    const { data } = await (createClient() as any).from("profiles").select("staff_id").eq("id", owner.profileId).maybeSingle();
    staffId = (data as { staff_id?: string | null } | null)?.staff_id ?? null;
  }
  const organised = await organiseTask(created.task.id, {
    title: "Internal evaluation: trial review",
    notes: "Check how the agreed trial went and record it in Internal evaluation.",
    assignedStaffId: staffId,
    roomId: a.roomIds.length === 1 ? a.roomIds[0] : null,
    area: "",
    dueDate: a.revisitDate ?? a.trialTo ?? null,
  });
  const done = await call("ie_task_link", { p_action: actionId, p_task: created.task.id, p_state: organised.success ? "linked" : "failed" }, "");
  refresh(evaluationId);
  revalidatePath("/tasks");
  if (!organised.success) return { ok: false, error: `The task was made, but its owner and date weren't saved: ${organised.error} Try again to finish it.` };
  if (!done.ok) return { ok: false, error: "The task was made, but the link back here wasn't saved. Try again — it won't make a second task." };
  return { ok: true, taskId: created.task.id };
}

// ---------------------------------------------------------------------------
// Stage 5 and whānau

export async function ieSaveImpact(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number; newActionId?: string | null }> | IeFail> {
  const r = await call<{ id: string; version: number; newActionId?: string | null }>("ie_save_impact", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  revalidatePath("/calendar");
  return { ok: true, ...r.data };
}

export async function ieSaveInvite(input: Record<string, unknown>): Promise<IeOkRes | IeFail> {
  const r = await call("ie_save_invite", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Outputs and release

export async function ieSaveOutput(input: Record<string, unknown>): Promise<IeOkRes<{ id: string; version: number }> | IeFail> {
  const r = await call<{ id: string; version: number }>("ie_save_output", { p: input }, SAVE_FAIL);
  if (!r.ok) return r;
  refresh(String(input.evaluationId ?? ""));
  return { ok: true, ...r.data };
}

export async function ieApproveOutput(evaluationId: string, outputId: string, expectedVersion: number): Promise<IeOkRes | IeFail> {
  const r = await call("ie_approve_output", { p_id: outputId, p_expected: expectedVersion }, "It couldn't be approved. Try again.");
  if (!r.ok) return r;
  refresh(evaluationId);
  return { ok: true };
}

/** Release the exact approved version. To the Evidence Library this saves an
 * A4 PDF of the approved wording; to the Audit Pack it records the release,
 * which the Audit Pack then lists. Each version goes to each place once. */
export async function ieRelease(evaluationId: string, outputId: string, expectedVersion: number, destination: "evidence_library" | "audit_pack", audience: string): Promise<IeOkRes<{ existing: boolean }> | IeFail> {
  if (!UUID.test(evaluationId) || !UUID.test(outputId)) return { ok: false, error: "That summary wasn't found." };
  const s = await getIeState(evaluationId);
  if (s.kind !== "ok" || !s.viewer.mgmt) return { ok: false, error: "Only management can release this." };
  const o = s.outputs.find((x) => x.id === outputId);
  if (!o || o.kind !== "ero_summary") return { ok: false, error: "That summary wasn't found." };
  if (o.status !== "approved" || o.version !== expectedVersion) return { ok: false, error: "This version hasn't been approved. Review and approve it before it's released." };
  if (s.releases.some((r) => r.outputId === outputId && r.outputVersion === o.version && r.destination === destination)) return { ok: true, existing: true };
  let evidenceId: string | null = null;
  let storagePath: string | null = null;
  const supabase = createClient() as any;
  if (destination === "evidence_library") {
    const pdf = buildSummaryPdf({ content: o.content, interim: o.interim, version: o.version, approvedBy: o.approvedBy ?? "Management", approvedAt: ieDateTime(o.approvedAt) });
    const name = summaryPdfName(String(o.content.focus ?? s.evaluation?.theme_title ?? ""), o.version, o.interim);
    storagePath = `${new Date().getFullYear()}/${randomUUID()}-internal-evaluation-summary.pdf`;
    const up = await supabase.storage.from(EVIDENCE_BUCKET).upload(storagePath, pdf, { contentType: "application/pdf", upsert: false });
    if (up.error) return { ok: false, error: "The PDF couldn't be saved to the Evidence Library. Nothing was released — try again." };
    const { data: auth } = await supabase.auth.getUser();
    const ins = await supabase
      .from("evidence")
      .insert({
        title: `Internal evaluation summary: ${String(o.content.focus ?? "").slice(0, 120) || "focus"}${o.interim ? " (interim)" : ""}`,
        original_filename: name,
        storage_path: storagePath,
        mime_type: "application/pdf",
        file_size_bytes: pdf.byteLength,
        description: `Approved version ${o.version}. Audience: ${audience}.`,
        category: "Curriculum",
        document_date: s.today,
        uploaded_by: auth?.user?.id ?? null,
        notes: "Released from Internal evaluation. Withdraw it there, not here.",
      })
      .select("id")
      .single();
    if (ins.error || !ins.data) {
      await supabase.storage.from(EVIDENCE_BUCKET).remove([storagePath]);
      return { ok: false, error: "The summary couldn't be added to the Evidence Library. Nothing was released — try again." };
    }
    evidenceId = ins.data.id;
  }
  const r = await call<{ id: string; existing: boolean }>("ie_release_output", { p_id: outputId, p_expected: expectedVersion, p_destination: destination, p_audience: audience, p_evidence: evidenceId }, "The release couldn't be recorded. Try again.");
  if (!r.ok) {
    if (evidenceId && storagePath) {
      await supabase.from("evidence").delete().eq("id", evidenceId);
      await supabase.storage.from(EVIDENCE_BUCKET).remove([storagePath]);
    }
    return r;
  }
  refresh(evaluationId);
  revalidatePath("/evidence");
  revalidatePath("/audit-pack");
  return { ok: true, existing: r.data.existing };
}

/** Stops future access. A copy someone already downloaded can't be recalled. */
export async function ieWithdrawRelease(evaluationId: string, releaseId: string, reason: string): Promise<IeOkRes<{ note?: string }> | IeFail> {
  const s = await getIeState(evaluationId);
  if (s.kind !== "ok" || !s.viewer.mgmt) return { ok: false, error: "Only management can withdraw a release." };
  const rel = s.releases.find((r) => r.id === releaseId);
  if (!rel) return { ok: false, error: "That release wasn't found." };
  const r = await call("ie_withdraw_release", { p_id: releaseId, p_reason: reason ?? "" }, "It couldn't be withdrawn. Try again.");
  if (!r.ok) return r;
  let note: string | undefined;
  if (rel.evidenceId) {
    const supabase = createClient() as any;
    const { data } = await supabase.from("evidence").select("storage_path").eq("id", rel.evidenceId).maybeSingle();
    const del = await supabase.from("evidence").delete().eq("id", rel.evidenceId);
    if (data?.storage_path) await supabase.storage.from(EVIDENCE_BUCKET).remove([data.storage_path]);
    if (del.error) note = "Withdrawn here, but the Evidence Library copy couldn't be removed. Remove it there.";
  }
  refresh(evaluationId);
  revalidatePath("/evidence");
  revalidatePath("/audit-pack");
  return { ok: true, note };
}
