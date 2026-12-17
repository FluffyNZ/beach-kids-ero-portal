"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { DESIGN_COLS, designFromRow, notReady, signatureAuth } from "@/lib/data/email-signatures";
import { signatureEditRefusal as refusal } from "@/lib/signatures/access";
import { normaliseFields, type SignatureDesign, type SignatureScope, type SignatureUse } from "@/lib/signatures/design";

// Email signatures (0136): save and remove. Admins can change any
// signature; anyone else with Business Inbox access only their own.
// Nothing here sends an email.

export type SignatureResult = { ok: true; design: SignatureDesign } | { ok: false; error: string };

export type SaveSignatureInput = {
  id: string | null;
  scope: SignatureScope;
  staffId: string | null;
  mailbox: string | null;
  useFor: SignatureUse;
  fields: unknown;
  othersMayUse: boolean;
  /** The version you edited (existing signatures): stops two people overwriting each other. */
  expectedVersion: number | null;
};

const NOT_READY = "Email signatures need database update 0136 before they can be saved.";
const UUID = /^[0-9a-f-]{36}$/i;

function done() {
  revalidatePath("/settings/email-signatures");
  revalidatePath("/settings");
}

export async function saveSignatureDesign(input: SaveSignatureInput): Promise<SignatureResult> {
  if (!input || !["centre", "staff", "mailbox"].includes(input.scope)) return { ok: false, error: "Choose which signature this is." };
  if (!["all", "new", "replies"].includes(input.useFor)) return { ok: false, error: "Choose which emails it's for." };
  const staffId = input.scope === "staff" ? input.staffId : null;
  const mailbox = input.scope === "mailbox" ? (input.mailbox ?? "").trim().toLowerCase() : null;
  if (input.scope === "staff" && !(staffId && UUID.test(staffId))) return { ok: false, error: "Choose whose signature this is." };
  if (input.scope === "mailbox" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mailbox ?? "")) return { ok: false, error: "Choose the mailbox address." };
  const auth = await signatureAuth();
  const refused = refusal(auth, input.scope, staffId);
  if (refused) return { ok: false, error: refused };
  const fields = normaliseFields(input.fields, input.scope);
  const admin = createAdminClient() as any;
  const now = new Date().toISOString();
  const values = { fields, use_for: input.useFor, others_may_use: input.scope === "staff" && Boolean(input.othersMayUse), updated_at: now, updated_by: auth!.userId };

  if (input.id) {
    if (!UUID.test(input.id)) return { ok: false, error: "That signature couldn't be found." };
    const { data: current, error: readErr } = await admin.from("email_signature_designs").select("id, scope, staff_id, mailbox, version, archived_at").eq("id", input.id).maybeSingle();
    if (readErr) return { ok: false, error: notReady(readErr.message) ? NOT_READY : readErr.message };
    if (!current || current.archived_at) return { ok: false, error: "That signature has been removed. Reload the page." };
    // The signature's owner can't be changed by editing it.
    if (current.scope !== input.scope || (current.staff_id ?? null) !== staffId || (current.mailbox ?? null) !== mailbox) return { ok: false, error: "That signature belongs to someone else. Reload the page." };
    const { data, error } = await admin
      .from("email_signature_designs")
      .update({ ...values, version: current.version + 1 })
      .eq("id", input.id)
      .eq("version", input.expectedVersion ?? -1)
      .is("archived_at", null)
      .select(DESIGN_COLS);
    if (error) return { ok: false, error: /one_live/.test(error.message) ? "There's already a signature for those emails. Edit that one instead." : error.message };
    if (!data || data.length === 0) return { ok: false, error: "Someone else changed this signature while you were editing. Reload the page to see their version." };
    done();
    return { ok: true, design: designFromRow(data[0]) };
  }

  const { data, error } = await admin
    .from("email_signature_designs")
    .insert({ scope: input.scope, staff_id: staffId, mailbox, ...values, version: 1, created_by: auth!.userId })
    .select(DESIGN_COLS);
  if (error) {
    if (notReady(error.message)) return { ok: false, error: NOT_READY };
    if (/one_live|duplicate key/.test(error.message)) return { ok: false, error: "There's already a signature for those emails. Reload the page to edit it." };
    return { ok: false, error: error.message };
  }
  done();
  return { ok: true, design: designFromRow(data[0]) };
}

/** Removes a signature from use. It's archived, not deleted. */
export async function archiveSignatureDesign(input: { id: string; expectedVersion: number }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input?.id || !UUID.test(input.id)) return { ok: false, error: "That signature couldn't be found." };
  const auth = await signatureAuth();
  const admin = createAdminClient() as any;
  const { data: current, error: readErr } = await admin.from("email_signature_designs").select("id, scope, staff_id, version, archived_at").eq("id", input.id).maybeSingle();
  if (readErr) return { ok: false, error: notReady(readErr.message) ? NOT_READY : readErr.message };
  if (!current || current.archived_at) return { ok: false, error: "That signature has already been removed." };
  const refused = refusal(auth, current.scope, current.staff_id ?? null);
  if (refused) return { ok: false, error: refused };
  const { data, error } = await admin
    .from("email_signature_designs")
    .update({ archived_at: new Date().toISOString(), archived_by: auth!.userId, version: current.version + 1 })
    .eq("id", input.id)
    .eq("version", input.expectedVersion)
    .is("archived_at", null)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Someone else changed this signature. Reload the page first." };
  done();
  return { ok: true };
}
