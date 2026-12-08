"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { getSignedPolicyUrl } from "@/lib/data/policies";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";

// Policies register actions. Anyone signed in can read policies and open
// their documents; creating, editing, uploading versions, approving,
// recording reviews and archiving are for authorised management
// (profiles.role = 'admin').
//
// Approval and review stay separate: uploading a file always creates a
// draft, saving details never approves anything, and recording a review
// never approves a document or changes the review cycle.

const BUCKET = process.env.NEXT_PUBLIC_POLICIES_BUCKET || "policies";
const CYCLES = ["annual", "biannual", "three_yearly"] as const;
type Cycle = (typeof CYCLES)[number];

export type PolicyResult = { success: true } | { success: false; error: string };

const NOT_AUTHORISED = { success: false as const, error: "Only authorised management can change policies." };
const NEEDS_0069 = "This needs database update 0069 (policy owner and reviews) to be run in Supabase first.";

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function safeStoragePath(file: File) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${new Date().getFullYear()}/${randomUUID()}-${safeName}`;
}

function isDate(v: string | null | undefined): v is string {
  return Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
}

function missingColumn(message: string | undefined): boolean {
  return /column|does not exist|could not find/i.test(message ?? "");
}

function revalidatePolicy(policyId?: string) {
  revalidatePath("/policies");
  if (policyId) revalidatePath(`/policies/${policyId}`);
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
}

export type CreatePolicyResult = { success: true; policyId: string } | { success: false; error: string };

export async function createPolicy(formData: FormData): Promise<CreatePolicyResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const file = formData.get("file") as File | null;
  const title = String(formData.get("title") ?? "").trim();
  const owner = String(formData.get("owner") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "").trim() || null;
  const cycleRaw = String(formData.get("review_cycle") ?? "").trim();
  const reviewCycle = (CYCLES as readonly string[]).includes(cycleRaw) ? (cycleRaw as Cycle) : null;
  const nextReviewDate = isDate(formData.get("next_review_date") as string) ? (formData.get("next_review_date") as string) : null;

  if (!title) return { success: false, error: "Give the policy a title." };
  if (title.length > 200) return { success: false, error: "Keep the title under 200 characters." };
  if (owner.length > 120) return { success: false, error: "Keep the owner under 120 characters." };
  if (!file || file.size === 0) return { success: false, error: "Choose a file to upload." };

  const supabase = createClient();
  const userId = await currentUserId();

  const { data: policyRow, error: policyError } = await supabase
    .from("policies")
    .insert({
      title,
      ...(owner ? { owner } : {}),
      category,
      description,
      review_cycle: reviewCycle,
      next_review_date: nextReviewDate,
      created_by: userId,
    } as any)
    .select("id")
    .single<{ id: string }>();

  if (policyError || !policyRow) {
    return { success: false, error: owner && missingColumn(policyError?.message) ? NEEDS_0069 : "The policy couldn’t be created. Check your connection and try again." };
  }

  const storagePath = safeStoragePath(file);
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, await file.arrayBuffer(), {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (uploadError) {
    await supabase.from("policies").delete().eq("id", policyRow.id);
    return { success: false, error: `The file couldn’t be uploaded: ${uploadError.message}` };
  }

  const { error: versionError } = await supabase.from("policy_versions").insert({
    policy_id: policyRow.id,
    version_number: 1,
    storage_path: storagePath,
    original_filename: file.name,
    mime_type: file.type || null,
    file_size_bytes: file.size,
    status: "draft",
    created_by: userId,
  } as any);
  if (versionError) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    await supabase.from("policies").delete().eq("id", policyRow.id);
    return { success: false, error: "The document couldn’t be saved. Check your connection and try again." };
  }

  revalidatePolicy();
  return { success: true, policyId: policyRow.id };
}

export type AddVersionResult = { success: true; versionNumber: number } | { success: false; error: string };

/** Uploads a replacement document as a draft. It doesn't replace the approved version until someone approves it. */
export async function addPolicyVersion(policyId: string, formData: FormData): Promise<AddVersionResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const file = formData.get("file") as File | null;
  const changeSummary = String(formData.get("change_summary") ?? "").trim() || null;
  if (!file || file.size === 0) return { success: false, error: "Choose a file to upload." };

  const supabase = createClient();
  const userId = await currentUserId();
  const { data: existing } = await supabase
    .from("policy_versions")
    .select("version_number")
    .eq("policy_id", policyId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextVersionNumber = ((existing as any)?.version_number ?? 0) + 1;

  const storagePath = safeStoragePath(file);
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, await file.arrayBuffer(), {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (uploadError) return { success: false, error: `The file couldn’t be uploaded: ${uploadError.message}` };

  const { error: versionError } = await supabase.from("policy_versions").insert({
    policy_id: policyId,
    version_number: nextVersionNumber,
    storage_path: storagePath,
    original_filename: file.name,
    mime_type: file.type || null,
    file_size_bytes: file.size,
    change_summary: changeSummary,
    status: "draft",
    created_by: userId,
  } as any);
  if (versionError) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return { success: false, error: "The new version couldn’t be saved. Check your connection and try again." };
  }

  revalidatePolicy(policyId);
  return { success: true, versionNumber: nextVersionNumber };
}

/** Approves a draft that is newer than the current approved version and makes it current. */
export async function approvePolicyVersion(policyId: string, versionId: string): Promise<PolicyResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const userId = await currentUserId();

  const [{ data: policy }, { data: version }] = await Promise.all([
    supabase.from("policies").select("id, current_version_id").eq("id", policyId).maybeSingle(),
    supabase.from("policy_versions").select("id, policy_id, version_number, status").eq("id", versionId).maybeSingle(),
  ]);
  if (!policy || !version || (version as any).policy_id !== policyId) return { success: false, error: "That version couldn’t be found." };
  if ((version as any).status === "approved") {
    if ((policy as any).current_version_id === versionId) return { success: true };
    return { success: false, error: "That version was approved before and has since been replaced." };
  }
  if ((policy as any).current_version_id) {
    const { data: current } = await supabase.from("policy_versions").select("version_number").eq("id", (policy as any).current_version_id).maybeSingle();
    if (current && (current as any).version_number > (version as any).version_number) {
      return { success: false, error: "A newer version is already approved, so this older draft can’t be approved." };
    }
  }

  const { error: approveError } = await (supabase.from("policy_versions") as any)
    .update({ status: "approved", approved_by: userId, approved_at: new Date().toISOString() })
    .eq("id", versionId)
    .eq("status", "draft");
  if (approveError) return { success: false, error: "The version couldn’t be approved. Check your connection and try again." };
  const { error: currentError } = await (supabase.from("policies") as any).update({ current_version_id: versionId }).eq("id", policyId);
  if (currentError) return { success: false, error: "The version was approved but couldn’t be made current. Refresh and try again." };

  revalidatePolicy(policyId);
  return { success: true };
}

export type PolicyDetailsInput = {
  title: string;
  owner?: string | null;
  category: string | null;
  description: string | null;
  review_cycle: Cycle | null;
  next_review_date: string | null;
};

/** Saves the policy's details. Never approves a document or records a review. */
export async function updatePolicyDetails(policyId: string, fields: PolicyDetailsInput): Promise<PolicyResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const title = fields.title.trim();
  if (!title) return { success: false, error: "Give the policy a title." };
  if (title.length > 200) return { success: false, error: "Keep the title under 200 characters." };
  if ((fields.owner ?? "").length > 120) return { success: false, error: "Keep the owner under 120 characters." };
  if (fields.review_cycle && !(CYCLES as readonly string[]).includes(fields.review_cycle)) return { success: false, error: "Choose a review cycle." };
  if (fields.next_review_date && !isDate(fields.next_review_date)) return { success: false, error: "Enter a valid next review date." };

  const supabase = createClient();
  const { error } = await (supabase.from("policies") as any)
    .update({
      title,
      ...(fields.owner !== undefined ? { owner: fields.owner?.trim() || null } : {}),
      category: fields.category || null,
      description: fields.description?.trim() || null,
      review_cycle: fields.review_cycle || null,
      next_review_date: fields.next_review_date || null,
    })
    .eq("id", policyId);
  if (error) return { success: false, error: fields.owner !== undefined && missingColumn(error.message) ? NEEDS_0069 : "Your changes couldn’t be saved. Check your connection and try again." };

  revalidatePolicy(policyId);
  return { success: true };
}

export type RecordReviewInput = { reviewedOn: string; nextReviewDate: string | null; notes: string };

/** Records that the policy was reviewed: saves the review in its history and updates the last and next review dates. */
export async function recordPolicyReview(policyId: string, input: RecordReviewInput): Promise<PolicyResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const today = nzTodayDateString();
  if (!isDate(input.reviewedOn) || input.reviewedOn > today) return { success: false, error: "Enter the date it was reviewed (today or earlier)." };
  if (input.nextReviewDate && !isDate(input.nextReviewDate)) return { success: false, error: "Enter a valid next review date." };
  if (input.nextReviewDate && input.nextReviewDate < input.reviewedOn) return { success: false, error: "The next review can’t be before the review date." };
  if (input.notes.length > 2000) return { success: false, error: "Keep notes under 2,000 characters." };

  const supabase = createClient();
  const userId = await currentUserId();
  const { data: policy } = await supabase.from("policies").select("id, current_version_id").eq("id", policyId).maybeSingle();
  if (!policy) return { success: false, error: "This policy couldn’t be found." };

  const { error: reviewError } = await supabase.from("policy_reviews").insert({
    policy_id: policyId,
    reviewed_on: input.reviewedOn,
    next_review_date: input.nextReviewDate,
    reviewed_version_id: (policy as any).current_version_id ?? null,
    notes: input.notes.trim() || null,
    reviewed_by: userId,
  } as any);
  if (reviewError) return { success: false, error: missingColumn(reviewError.message) ? NEEDS_0069 : "The review couldn’t be saved. Check your connection and try again." };

  // The newest review date wins, so recording an older review never rolls the dates back.
  const { data: latest } = await supabase
    .from("policy_reviews")
    .select("reviewed_on, next_review_date")
    .eq("policy_id", policyId)
    .order("reviewed_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const newest = (latest as any) ?? { reviewed_on: input.reviewedOn, next_review_date: input.nextReviewDate };
  const { error: updateError } = await (supabase.from("policies") as any)
    .update({ last_reviewed_at: newest.reviewed_on, last_reviewed_by: userId, next_review_date: newest.next_review_date })
    .eq("id", policyId);
  if (updateError) return { success: false, error: "The review was saved but the policy dates couldn’t be updated. Refresh and try again." };

  revalidatePolicy(policyId);
  return { success: true };
}

export async function setPolicyStatus(policyId: string, status: "active" | "archived"): Promise<PolicyResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const { error } = await (supabase.from("policies") as any).update({ status }).eq("id", policyId);
  if (error) return { success: false, error: "The policy couldn’t be updated. Check your connection and try again." };
  revalidatePolicy(policyId);
  return { success: true };
}

export async function getSignedUrlForPolicy(storagePath: string, download?: boolean): Promise<string | null> {
  return getSignedPolicyUrl(storagePath, download ? { download: true } : undefined);
}
