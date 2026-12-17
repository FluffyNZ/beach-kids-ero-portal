"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSafetyCheck } from "@/lib/data/safety-checks";
import { MAX_FILE_BYTES, isDate, storedExtension, storedPath, type PoliceVetKind, type PoliceVetOutcome } from "@/lib/police-vets/rules";

// Protected Police vet results (0137). The "police-vets" store has no
// browser access: every step checks for an admin login here, then uses the
// service key for the file and the database function (as the admin) for
// the record, so who did what is logged.

const STORE = "police-vets";
const STAFF_BUCKET = process.env.NEXT_PUBLIC_STAFF_DOCUMENTS_BUCKET || "staff-documents";
const UUID = /^[0-9a-f-]{36}$/i;
const NOT_ALLOWED = "Only admin logins can open or change Police vet results.";

export type PvResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  police_vet_not_authorised: NOT_ALLOWED,
  police_vet_no_staff: "That staff member couldn't be found.",
  police_vet_bad_path: "The file wasn't stored in the right place. Try again.",
  police_vet_bad_date: "A date can't be in the future.",
  police_vet_not_found: "That result couldn't be found. Reload the page.",
  police_vet_result_destroyed: "That result has been destroyed.",
  police_vet_changed_elsewhere: "Someone else changed this result. Reload the page to see their version.",
  police_vet_reason_required: "Say why it's being destroyed.",
  police_vet_results_outcome: "Choose the result.",
};
function friendly(m: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (m ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/police_vet|does not exist|schema cache/i.test(m ?? "")) return "Protected Police vet results need database update 0137 first.";
  if (/moved_from_document_id|duplicate key/i.test(m ?? "")) return "That upload has already been moved.";
  return `Couldn't save: ${m ?? "unknown error"}`;
}
function done(staffId: string) {
  revalidatePath(`/staff/${staffId}`);
  revalidatePath("/staff/safety-checking");
  revalidatePath("/dashboard");
}

export type VetDetails = { kind: PoliceVetKind; country: string | null; vetDate: string | null; reference: string | null; outcome: PoliceVetOutcome | null; receivedOn: string | null };

function details(d: VetDetails): VetDetails | string {
  if (!d || !["nz_police", "overseas_certificate"].includes(d.kind)) return "Choose what kind of result this is.";
  if (d.outcome !== null && !["no_information", "information_released"].includes(d.outcome)) return "Choose the result.";
  for (const v of [d.vetDate, d.receivedOn]) if (v !== null && !isDate(v)) return "Check the dates.";
  return { kind: d.kind, country: d.kind === "overseas_certificate" ? (d.country ?? "").trim().slice(0, 80) || null : null, vetDate: d.vetDate, reference: (d.reference ?? "").trim().slice(0, 80) || null, outcome: d.outcome, receivedOn: d.receivedOn };
}

/** Step 1 of an upload: a one-off link that lets the browser put this one file in the protected store (and nothing else). */
export async function preparePoliceVetUpload(input: { staffId: string; filename: string; mimeType: string; size: number }): Promise<PvResult<{ path: string; token: string }>> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  if (!UUID.test(input?.staffId ?? "")) return { ok: false, error: "That staff member couldn't be found." };
  const ext = storedExtension(input.mimeType, input.filename);
  if (!ext) return { ok: false, error: "Upload a PDF or a photo (JPG, PNG, HEIC)." };
  if (!(input.size > 0) || input.size > MAX_FILE_BYTES) return { ok: false, error: "The file must be under 20 MB." };
  const path = storedPath(input.staffId, randomUUID(), ext);
  const { data, error } = await (createAdminClient() as any).storage.from(STORE).createSignedUploadUrl(path);
  if (error || !data?.token) return { ok: false, error: friendly(error?.message ?? "Couldn't prepare the upload.") };
  return { ok: true, path, token: data.token };
}

/** Step 2: record the uploaded file with its details. If that fails, the file is removed again. */
export async function recordPoliceVet(input: { staffId: string; path: string; filename: string; mimeType: string; size: number; details: VetDetails }): Promise<PvResult<{ id: string }>> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  const d = details(input.details);
  if (typeof d === "string") return { ok: false, error: d };
  if (!UUID.test(input.staffId ?? "") || !(input.path ?? "").startsWith(`${input.staffId}/`)) return { ok: false, error: "The file wasn't stored in the right place. Try again." };
  const admin = createAdminClient() as any;
  const folder = input.path.split("/")[0];
  const name = input.path.split("/")[1];
  const listed = await admin.storage.from(STORE).list(folder, { search: name });
  if (listed.error || !(listed.data ?? []).some((f: { name: string }) => f.name === name)) return { ok: false, error: "The file didn't finish uploading. Try again." };
  const { data, error } = await (createClient() as any).rpc("police_vet_add", {
    p_staff_id: input.staffId, p_kind: d.kind, p_country: d.country, p_vet_date: d.vetDate, p_reference: d.reference, p_outcome: d.outcome, p_received_on: d.receivedOn,
    p_storage_path: input.path, p_filename: (input.filename ?? "").slice(0, 200), p_mime_type: input.mimeType ?? null, p_size: input.size ?? null, p_moved_from: null,
  });
  if (error) {
    await admin.storage.from(STORE).remove([input.path]);
    return { ok: false, error: friendly(error.message) };
  }
  done(input.staffId);
  return { ok: true, id: data as string };
}

/**
 * Moves one existing Police Verification upload into the protected store:
 * copies the file, records it, then removes the original document and file.
 * If any step before the original is removed fails, nothing changes.
 */
export async function movePoliceVetDocument(input: { staffId: string; documentId: string; details: VetDetails }): Promise<PvResult<{ id: string }>> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  const d = details(input.details);
  if (typeof d === "string") return { ok: false, error: d };
  if (!/^[0-9a-z-]{3,64}$/i.test(input.documentId ?? "") || !UUID.test(input.staffId ?? "")) return { ok: false, error: "That upload couldn't be found." };
  const admin = createAdminClient() as any;
  const { data: doc } = await admin.from("staff_documents").select("id, staff_id, category, storage_path, original_filename, mime_type, file_size_bytes").eq("id", input.documentId).maybeSingle();
  if (!doc || doc.staff_id !== input.staffId || doc.category !== "police_vet") return { ok: false, error: "That upload couldn't be found. Reload the page." };
  const { count: linked } = await admin.from("safety_checks").select("id", { count: "exact", head: true }).eq("document_id", doc.id);
  if (linked) return { ok: false, error: "This upload is linked to a recorded safety check, so it can't be moved. Correct that check first." };
  const ext = storedExtension(doc.mime_type, doc.original_filename) ?? "pdf";
  const file = await admin.storage.from(STAFF_BUCKET).download(doc.storage_path);
  if (file.error || !file.data) return { ok: false, error: "The original file couldn't be read, so nothing was moved." };
  const path = storedPath(input.staffId, randomUUID(), ext);
  const up = await admin.storage.from(STORE).upload(path, file.data, { contentType: doc.mime_type || "application/pdf", upsert: false });
  if (up.error) return { ok: false, error: "The file couldn't be copied, so nothing was moved." };
  const { data: id, error } = await (createClient() as any).rpc("police_vet_add", {
    p_staff_id: input.staffId, p_kind: d.kind, p_country: d.country, p_vet_date: d.vetDate, p_reference: d.reference, p_outcome: d.outcome, p_received_on: d.receivedOn,
    p_storage_path: path, p_filename: doc.original_filename, p_mime_type: doc.mime_type, p_size: doc.file_size_bytes, p_moved_from: doc.id,
  });
  if (error) {
    await admin.storage.from(STORE).remove([path]);
    return { ok: false, error: friendly(error.message) };
  }
  // The copy is safe: now the original goes.
  const del = await admin.from("staff_documents").delete().eq("id", doc.id);
  if (del.error) {
    done(input.staffId);
    return { ok: false, error: "It's in protected storage now, but the original upload couldn't be removed. Remove it from Documents." };
  }
  await admin.storage.from(STAFF_BUCKET).remove([doc.storage_path]);
  done(input.staffId);
  return { ok: true, id: id as string };
}

/** A link to open or download one result, valid for 60 seconds. The view is logged first. */
export async function openPoliceVet(input: { id: string; download: boolean }): Promise<PvResult<{ url: string }>> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  if (!UUID.test(input?.id ?? "")) return { ok: false, error: "That result couldn't be found." };
  const supabase = createClient() as any;
  const { data: r } = await supabase.from("police_vet_results").select("id, storage_path, original_filename, destroyed_at").eq("id", input.id).maybeSingle();
  if (!r || r.destroyed_at || !r.storage_path) return { ok: false, error: "That result isn't available." };
  const { error: logErr } = await supabase.rpc("police_vet_log_access", { p_id: input.id, p_action: input.download ? "downloaded" : "viewed" });
  if (logErr) return { ok: false, error: friendly(logErr.message) };
  const { data, error } = await (createAdminClient() as any).storage.from(STORE).createSignedUrl(r.storage_path, 60, input.download ? { download: r.original_filename || "Police vet result" } : undefined);
  if (error || !data?.signedUrl) return { ok: false, error: "The file couldn't be opened." };
  return { ok: true, url: data.signedUrl };
}

export async function correctPoliceVet(input: { id: string; staffId: string; details: VetDetails; expectedVersion: number }): Promise<PvResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  const d = details(input.details);
  if (typeof d === "string") return { ok: false, error: d };
  const { error } = await (createClient() as any).rpc("police_vet_correct", {
    p_id: input.id, p_vet_date: d.vetDate, p_reference: d.reference, p_outcome: d.outcome, p_received_on: d.receivedOn, p_country: d.country, p_expected_version: input.expectedVersion,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true };
}

/** Destroys a result: the file is permanently deleted, then the record is marked destroyed (date, who, why). */
export async function destroyPoliceVet(input: { id: string; staffId: string; reason: string }): Promise<PvResult> {
  if (!(await canSafetyCheck())) return { ok: false, error: NOT_ALLOWED };
  if (!(input.reason ?? "").trim()) return { ok: false, error: "Say why it's being destroyed." };
  const supabase = createClient() as any;
  const { data: r } = await supabase.from("police_vet_results").select("id, storage_path, destroyed_at").eq("id", input.id).maybeSingle();
  if (!r) return { ok: false, error: "That result couldn't be found." };
  if (r.destroyed_at) return { ok: false, error: "That result has already been destroyed." };
  if (r.storage_path) {
    const rm = await (createAdminClient() as any).storage.from(STORE).remove([r.storage_path]);
    if (rm.error) return { ok: false, error: "The file couldn't be deleted, so nothing changed. Try again." };
  }
  const { error } = await supabase.rpc("police_vet_destroy", { p_id: input.id, p_reason: input.reason.trim() });
  if (error) return { ok: false, error: `The file was deleted, but the record wasn't updated: ${friendly(error.message)} Press Destroy again to finish.` };
  done(input.staffId);
  return { ok: true };
}
