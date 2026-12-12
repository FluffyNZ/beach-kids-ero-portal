"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/actions/email";
import { getDraftBatch, tokenValuesFor, type MessageRow } from "@/lib/data/email-hub";
import { searchChildrenForEmail } from "@/lib/data/email";
import { isValidEmail } from "@/lib/email-format";
import { getResendClient } from "@/lib/email/resend-client";
import { buildFamilyEmail } from "@/lib/email/family-email";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { explainTestSendError, normaliseAddress } from "@/lib/email/test-email";
import { contentFingerprint, normalizeDesign, photosIn, type Design } from "@/lib/email-design/model";
import { designProblems, designToText, fillDesign, SAMPLE_VALUES } from "@/lib/email-design/render";
import type { EmailTemplateCategory } from "@/lib/types";
import { managementOnly } from "@/lib/data/profiles";

// Design emails: saving, photos, approval, tests and sending. They're
// stored exactly like quick emails (one email_messages row per recipient,
// saved together), with the layout in `design`. Sending goes through the
// same sendEmail() as every other family email.

const IMAGES_BUCKET = "email-images";
const NEWSLETTER_PERMISSION = "image_newsletter";

export type DesignRecipientInput = {
  email: string;
  name: string | null;
  childId: string | null;
  billPayerId: string | null;
  staffId: string | null;
  enquiryId: string | null;
};

export type Approval = { at: string; byName: string | null; hash: string } | null;

export type SaveDesignResult =
  | { success: true; rows: Array<{ id: string; email: string }>; savedAt: string; approval: Approval }
  | { success: false; error: string };

function revalidate() {
  revalidatePath("/email");
  revalidatePath("/email/history");
  revalidatePath("/email/design");
  revalidatePath("/dashboard");
}

function friendly(message: string): string {
  if (/column .*(design|preview_text|approved_)/i.test(message) || /could not find the '(design|preview_text|approved_\w+)' column/i.test(message)) {
    return "Design emails need the latest database update (migration 0094) to be run in Supabase first.";
  }
  return message;
}

async function userAndName(): Promise<{ id: string; name: string | null } | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  return { id: user.id, name: (data as { full_name?: string | null } | null)?.full_name ?? null };
}

async function profileName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await createClient().from("profiles").select("full_name").eq("id", id).maybeSingle();
  return (data as { full_name?: string | null } | null)?.full_name ?? null;
}

/** Every row saved with `leadId`, whatever its status (so a half-sent draft
 * still has the recipient list it was approved with). */
async function wholeBatch(leadId: string): Promise<any[]> {
  const supabase = createClient();
  const { data: lead } = await supabase.from("email_messages").select("*").eq("id", leadId).maybeSingle();
  if (!lead) return [];
  let q = supabase.from("email_messages").select("*").eq("created_at", lead.created_at);
  q = lead.created_by ? q.eq("created_by", lead.created_by) : q.is("created_by", null);
  const { data } = await q.order("recipient_email");
  return (data ?? []).length ? data! : [lead];
}

function fingerprintOf(rows: any[]): string | null {
  const unsent = rows.find((r) => r.status === "draft" || r.status === "failed");
  if (!unsent || !unsent.design) return null;
  return contentFingerprint({
    subject: unsent.subject ?? "",
    previewText: unsent.preview_text ?? "",
    design: normalizeDesign(unsent.design),
    recipients: rows.map((r) => r.recipient_email),
  });
}

// ---------------------------------------------------------------------------
// Saving (autosave)
// ---------------------------------------------------------------------------

/** Saves the whole design draft. Content goes to every recipient's row in
 * one update; recipients added or removed are added or removed. If the
 * subject, preview text, design or recipients differ from what was
 * approved, the approval is cleared. Only unsent rows are ever touched. */
export async function saveDesignDraft(input: {
  batchIds: string[];
  recipients: DesignRecipientInput[];
  subject: string;
  previewText: string;
  design: unknown;
  templateKey: string | null;
}): Promise<SaveDesignResult> {
  if (input.recipients.length === 0) return { success: false, error: "Choose who it's to before it can be saved." };
  if (input.recipients.length > 400) return { success: false, error: "That's more than 400 recipients. Split it into smaller emails." };
  const seen = new Set<string>();
  for (const r of input.recipients) {
    const key = r.email.trim().toLowerCase();
    if (!isValidEmail(key)) return { success: false, error: `${r.email || "A recipient"} isn't a valid email address.` };
    if (seen.has(key)) return { success: false, error: `${r.email} is listed twice. Each address gets one email.` };
    seen.add(key);
  }
  const subject = input.subject.slice(0, 250);
  const previewText = input.previewText.slice(0, 200);
  const design = normalizeDesign(input.design);
  const body = designToText(design) || subject || "(design email)";

  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const supabase = createClient();

  let existing: any[] = [];
  if (input.batchIds.length) {
    const { data, error } = await supabase.from("email_messages").select("*").in("id", input.batchIds);
    if (error) return { success: false, error: friendly(`Couldn't load this draft: ${error.message}`) };
    existing = data ?? [];
    if (existing.length !== input.batchIds.length) return { success: false, error: "Part of this draft no longer exists. Reopen it from Email history." };
    if (existing.some((r) => r.status !== "draft" && r.status !== "failed")) {
      return { success: false, error: "Some of these emails have already been sent, so this draft can't be changed." };
    }
  }

  const shared = { subject, body, design, preview_text: previewText, template_key: input.templateKey };
  const createdAt: string = existing[0]?.created_at ?? new Date().toISOString();
  const createdBy: string | null = existing[0]?.created_by ?? me.id;
  const byEmail = new Map(existing.map((r) => [String(r.recipient_email).toLowerCase(), r]));
  const recipientFields = (r: DesignRecipientInput) => ({
    recipient_email: r.email.trim(),
    recipient_name: r.name?.trim() || null,
    child_id: r.childId,
    bill_payer_id: r.billPayerId,
    staff_id: r.staffId,
    family_enquiry_id: r.enquiryId,
  });

  // Recipients taken off.
  const removeIds = existing.filter((r) => !seen.has(String(r.recipient_email).toLowerCase())).map((r) => r.id);
  if (removeIds.length) {
    const { error } = await supabase.from("email_messages").delete().in("id", removeIds).in("status", ["draft", "failed"]);
    if (error) return { success: false, error: `Couldn't remove a recipient: ${error.message}` };
  }
  const keptIds = existing.filter((r) => seen.has(String(r.recipient_email).toLowerCase())).map((r) => r.id);

  // Content for everyone already on the draft, in one go.
  if (keptIds.length) {
    const { error } = await (supabase.from("email_messages") as any).update(shared).in("id", keptIds).in("status", ["draft", "failed"]);
    if (error) return { success: false, error: friendly(`Couldn't save the draft: ${error.message}`) };
  }
  // Names or linked records that changed for a kept recipient.
  for (const r of input.recipients) {
    const row = byEmail.get(r.email.trim().toLowerCase());
    if (!row) continue;
    const f = recipientFields(r);
    if (f.recipient_name !== row.recipient_name || f.child_id !== row.child_id || f.bill_payer_id !== row.bill_payer_id || f.staff_id !== row.staff_id || f.family_enquiry_id !== row.family_enquiry_id) {
      const { error } = await (supabase.from("email_messages") as any).update(f).eq("id", row.id).in("status", ["draft", "failed"]);
      if (error) return { success: false, error: `Couldn't save a recipient: ${error.message}` };
    }
  }
  // New recipients.
  const toInsert = input.recipients.filter((r) => !byEmail.has(r.email.trim().toLowerCase()));
  let inserted: Array<{ id: string; recipient_email: string }> = [];
  if (toInsert.length) {
    const { data, error } = await (supabase.from("email_messages") as any)
      .insert(toInsert.map((r) => ({ ...recipientFields(r), ...shared, status: "draft", attachments: [], created_at: createdAt, created_by: createdBy })))
      .select("id, recipient_email");
    if (error) return { success: false, error: friendly(`Couldn't save the draft: ${error.message}`) };
    inserted = data ?? [];
  }

  const ids = [...keptIds, ...inserted.map((r) => r.id)];
  const rowsOut = [
    ...existing.filter((r) => keptIds.includes(r.id)).map((r) => ({ id: r.id as string, email: r.recipient_email as string })),
    ...inserted.map((r) => ({ id: r.id, email: r.recipient_email })),
  ];

  // Approval stands only if nothing approved has changed.
  const lead = existing.find((r) => keptIds.includes(r.id));
  const fp = contentFingerprint({ subject, previewText, design, recipients: input.recipients.map((r) => r.email) });
  let approval: Approval = null;
  if (lead?.approved_at && lead.approved_hash === fp && inserted.length === 0 && removeIds.length === 0) {
    approval = { at: lead.approved_at, byName: await profileName(lead.approved_by), hash: fp };
  } else if (existing.some((r) => r.approved_at)) {
    await (supabase.from("email_messages") as any).update({ approved_at: null, approved_by: null, approved_hash: null }).in("id", ids).in("status", ["draft", "failed"]);
  }

  revalidate();
  return { success: true, rows: rowsOut, savedAt: new Date().toISOString(), approval };
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

export type UploadImageResult = { success: true; src: string; path: string } | { success: false; error: string };

/** Stores a photo for a design email in the public email-images bucket so
 * it shows for families without logging in. Each upload is a new file with
 * a random name; files are never replaced, so editing a draft never
 * changes a template or an email that's already gone. */
export async function uploadEmailImage(formData: FormData): Promise<UploadImageResult> {
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return { success: false, error: "Choose a photo to upload." };
  const type = (file.type || "").toLowerCase();
  const ext = type === "image/png" ? "png" : type === "image/gif" ? "gif" : type === "image/webp" ? "webp" : type === "image/jpeg" ? "jpg" : null;
  if (!ext) return { success: false, error: "That file isn't a photo Earlydesk can use. Choose a JPEG, PNG, GIF or WebP image." };
  if (file.size > 8 * 1024 * 1024) return { success: false, error: "That photo is too large (over 8 MB). Try a smaller one." };

  const supabase = createClient();
  const now = new Date();
  const path = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(IMAGES_BUCKET).upload(path, await file.arrayBuffer(), { contentType: type, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) return { success: false, error: "Photo storage needs the latest database update (migration 0094) to be run in Supabase first." };
    return { success: false, error: `The photo didn't upload: ${error.message}` };
  }
  const { data } = supabase.storage.from(IMAGES_BUCKET).getPublicUrl(path);
  return { success: true, src: data.publicUrl, path };
}

export type PhotoChild = { id: string; name: string; room: string | null; newsletter: boolean };

/** Newsletter image permission for each child (from Child records →
 * Permissions, the latest decision for "Images in whānau newsletters"). */
export async function photoPermissions(childIds: string[]): Promise<PhotoChild[]> {
  const ids = Array.from(new Set(childIds)).slice(0, 60);
  if (ids.length === 0) return [];
  const supabase = createClient();
  const [{ data: kids }, { data: perms }] = await Promise.all([
    supabase.from("children").select("id, full_name, preferred_name, room_id").in("id", ids),
    (supabase.from("child_permissions_current") as any).select("child_id, decision").eq("purpose", NEWSLETTER_PERMISSION).in("child_id", ids),
  ]);
  const roomIds = Array.from(new Set(((kids ?? []) as any[]).map((k) => k.room_id).filter(Boolean)));
  const { data: rooms } = roomIds.length ? await supabase.from("roster_rooms").select("id, name").in("id", roomIds) : { data: [] as any[] };
  const roomName = new Map(((rooms ?? []) as any[]).map((r) => [r.id, r.name]));
  const granted = new Set(((perms ?? []) as any[]).filter((p) => p.decision === "granted").map((p) => p.child_id));
  return ids.map((id) => {
    const k = ((kids ?? []) as any[]).find((x) => x.id === id);
    return { id, name: k ? k.preferred_name || k.full_name : "Child not found", room: k?.room_id ? roomName.get(k.room_id) ?? null : null, newsletter: granted.has(id) };
  });
}

export async function searchChildrenForPhoto(query: string): Promise<Array<{ id: string; name: string; room: string | null }>> {
  const list = await searchChildrenForEmail(query);
  return list.filter((c) => c.status === "active").slice(0, 12).map((c) => ({ id: c.id, name: c.full_name, room: c.room_name ?? null }));
}

type PhotoCheck = { unknown: number[]; blocked: Array<{ photo: number; child: string }> };

async function checkPhotos(design: Design): Promise<PhotoCheck> {
  const photos = photosIn(design).filter((p) => p.photo.src);
  const unknown = photos.filter((p) => p.photo.people.status === "unknown").map((p) => p.index);
  const tagged = photos.flatMap((p) => (p.photo.people.status === "tagged" ? p.photo.people.childIds.map((id) => ({ photo: p.index, id })) : []));
  const perms = await photoPermissions(tagged.map((t) => t.id));
  const blocked = tagged.filter((t) => !perms.find((p) => p.id === t.id)?.newsletter).map((t) => ({ photo: t.photo, child: perms.find((p) => p.id === t.id)?.name ?? "A child" }));
  return { unknown, blocked };
}

// ---------------------------------------------------------------------------
// Test email (sample names, test address only, writes nothing)
// ---------------------------------------------------------------------------

export type DesignTestResult = { success: true; to: string } | { success: false; error: string };

/** Sends the design as it is on screen to ONE authorised test address,
 * with sample names for the personalisation fields. Nothing is saved: the
 * draft, its recipients, approval and status stay exactly as they were. */
export async function sendDesignTest(input: { to: string; subject: string; previewText: string; design: unknown }): Promise<DesignTestResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const to = normaliseAddress(input.to);
  const allowed = await getAuthorisedTestAddresses();
  if (!allowed.includes(to)) return { success: false, error: `${input.to || "That address"} isn't an authorised test address. Choose one from the list.` };
  if (!input.subject.trim()) return { success: false, error: "Add a subject before sending a test." };

  const filled = fillDesign(normalizeDesign(input.design), input.subject, input.previewText, SAMPLE_VALUES);
  let message;
  try {
    message = await buildFamilyEmail({
      subject: `[Test] ${filled.subject}`,
      body: designToText(filled.design),
      attachments: [],
      design: filled.design,
      previewText: filled.previewText,
    });
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Couldn't prepare the test email." };
  }
  try {
    // Only the test address: no cc, no bcc, nothing from the draft's recipients.
    const { data, error } = await getResendClient().emails.send({ ...message, to: [to], tags: [{ name: "earlydesk_test", value: "true" }] });
    if (error) return { success: false, error: explainTestSendError(error.message ?? String(error), message.from, to) };
    if (!data?.id) return { success: false, error: `The sending service didn't confirm the test to ${to}. Nothing was sent to families. Try again in a minute.` };
    return { success: true, to };
  } catch (err) {
    return { success: false, error: explainTestSendError(err instanceof Error ? err.message : String(err), message.from, to) };
  }
}

// ---------------------------------------------------------------------------
// Review, approval and sending
// ---------------------------------------------------------------------------

export type DesignReview = {
  recipients: Array<{ id: string; email: string; name: string | null; missing: string[] }>;
  problems: string[];
  photos: PhotoCheck;
  approval: Approval;
  fingerprint: string | null;
};

async function personalised(row: MessageRow, design: Design, subject: string, previewText: string) {
  const values = await tokenValuesFor({ childId: row.childId, enquiryId: row.enquiryId, staffName: row.staffName, recipientName: row.recipientName });
  return fillDesign(design, subject, previewText, values);
}

export async function reviewDesignDraft(leadId: string): Promise<{ success: true; review: DesignReview } | { success: false; error: string }> {
  const rows = (await getDraftBatch(leadId)).filter((r) => r.status === "draft" || r.status === "failed");
  if (rows.length === 0 || !rows[0].design) return { success: false, error: "This draft couldn't be found. It may have been sent or deleted." };
  const lead = rows[0];
  const design = normalizeDesign(lead.design);
  const recipients = [];
  for (const r of rows) {
    const p = await personalised(r, design, r.subject, r.previewText ?? "");
    recipients.push({ id: r.id, email: r.recipientEmail, name: r.recipientName, missing: p.missing });
  }
  const all = await wholeBatch(leadId);
  const fp = fingerprintOf(all);
  const approved = lead.approvedAt && lead.approvedHash && lead.approvedHash === fp;
  return {
    success: true,
    review: {
      recipients,
      problems: designProblems(design),
      photos: await checkPhotos(design),
      approval: approved ? { at: lead.approvedAt!, byName: await profileName(lead.approvedBy), hash: lead.approvedHash! } : null,
      fingerprint: fp,
    },
  };
}

export type ApproveResult = { success: true; approval: NonNullable<Approval> } | { success: false; error: string };

/** Approves the draft exactly as saved. `expectedHash` is what the person
 * is looking at; if the saved draft differs, nothing is approved. */
export async function approveDesignDraft(leadId: string, expectedHash: string): Promise<ApproveResult> {
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const all = await wholeBatch(leadId);
  const unsent = all.filter((r) => r.status === "draft" || r.status === "failed");
  if (unsent.length === 0 || !unsent[0].design) return { success: false, error: "This draft couldn't be found. It may have been sent or deleted." };
  const fp = fingerprintOf(all);
  if (!fp || fp !== expectedHash) return { success: false, error: "The saved draft is different from what's on screen. Wait for it to save, then approve again." };
  const problems = designProblems(normalizeDesign(unsent[0].design));
  if (problems.length) return { success: false, error: problems[0] };
  const at = new Date().toISOString();
  const { error } = await (createClient().from("email_messages") as any)
    .update({ approved_at: at, approved_by: me.id, approved_hash: fp })
    .in("id", unsent.map((r) => r.id))
    .in("status", ["draft", "failed"]);
  if (error) return { success: false, error: friendly(`Couldn't approve: ${error.message}`) };
  revalidate();
  return { success: true, approval: { at, byName: me.name, hash: fp } };
}

export type DesignSendResult =
  | { success: true; sent: string[]; failed: Array<{ id: string; email: string; error: string }> }
  | { success: false; error: string };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The real send, for some of the draft's recipients (the page sends a long
 * list in small groups). Refuses unless the draft is approved exactly as it
 * is now, every photo is ready and allowed, and nobody is missing a detail.
 * Each family gets their own personalised copy addressed only to them. */
export async function sendDesignDraft(input: { leadId: string; ids: string[]; approvedHash: string; photosConfirmed: boolean }): Promise<DesignSendResult> {
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const all = await wholeBatch(input.leadId);
  const fp = fingerprintOf(all);
  const unsent = all.filter((r) => r.status === "draft" || r.status === "failed");
  if (!fp || unsent.length === 0) return { success: false, error: "This draft couldn't be found. It may have been sent or deleted." };
  if (!unsent.every((r) => r.approved_at && r.approved_hash === fp) || input.approvedHash !== fp) {
    return { success: false, error: "The email or its recipients changed since it was approved. Approve it again before sending." };
  }
  const design = normalizeDesign(unsent[0].design);
  const problems = designProblems(design);
  if (problems.length) return { success: false, error: problems[0] };
  const photos = await checkPhotos(design);
  if (photos.blocked.length) {
    return { success: false, error: `${photos.blocked[0].child} doesn't have newsletter photo permission (photo ${photos.blocked[0].photo}). Replace or remove that photo.` };
  }
  if (photos.unknown.length && !input.photosConfirmed) return { success: false, error: "Confirm you've checked permission for everyone in the photos first." };

  // Loaded through an unsent row: the lead may already have gone in an earlier group.
  const rows = (await getDraftBatch(unsent[0].id)).filter((r) => (r.status === "draft" || r.status === "failed") && input.ids.includes(r.id));
  if (rows.length !== Array.from(new Set(input.ids)).length) return { success: false, error: "Some of these emails were already sent or removed. Review the email again." };

  const supabase = createClient();
  const sent: string[] = [];
  const failed: Array<{ id: string; email: string; error: string }> = [];
  for (const [i, r] of rows.entries()) {
    const p = await personalised(r, design, r.subject, r.previewText ?? "");
    if (p.missing.length) {
      failed.push({ id: r.id, email: r.recipientEmail, error: `Missing ${p.missing.join(", ").replace(/_/g, " ")}.` });
      continue;
    }
    const original = { subject: r.subject, preview_text: r.previewText, design: r.design, body: r.body };
    const { error: writeError } = await (supabase.from("email_messages") as any)
      .update({ subject: p.subject, preview_text: p.previewText, design: p.design, body: designToText(p.design) })
      .eq("id", r.id)
      .in("status", ["draft", "failed"]);
    if (writeError) {
      failed.push({ id: r.id, email: r.recipientEmail, error: `Couldn't prepare this email: ${writeError.message}` });
      continue;
    }
    const result = await sendEmail(r.id);
    if (result.success) sent.push(r.id);
    else {
      failed.push({ id: r.id, email: r.recipientEmail, error: result.error });
      // Back to the draft as written, so it can be fixed and sent again.
      await (supabase.from("email_messages") as any).update(original).eq("id", r.id).in("status", ["draft", "failed"]);
    }
    if (i < rows.length - 1) await pause(600);
  }
  revalidate();
  return { success: true, sent, failed };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const CATEGORIES: EmailTemplateCategory[] = ["enrolment", "everyday", "fees", "events"];

/** Saves the design as a new template. The template is a separate copy:
 * no recipients, approval or send date, and later changes to the draft
 * don't change it. */
export async function saveDesignAsTemplate(input: {
  label: string;
  category: EmailTemplateCategory;
  subject: string;
  previewText: string;
  design: unknown;
}): Promise<{ success: true; key: string } | { success: false; error: string }> {
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const label = input.label.trim().slice(0, 80);
  if (!label) return { success: false, error: "Give the template a name." };
  if (!CATEGORIES.includes(input.category)) return { success: false, error: "Choose a group for the template." };
  const design = normalizeDesign(input.design);
  if (design.blocks.length === 0) return { success: false, error: "The design is empty." };
  const supabase = createClient();
  const { data: existing } = await supabase.from("email_templates").select("label, sort_order, is_active");
  const rows = (existing ?? []) as Array<{ label: string; sort_order: number; is_active: boolean }>;
  if (rows.some((t) => t.is_active && t.label.trim().toLowerCase() === label.toLowerCase())) {
    return { success: false, error: `There's already a template called "${label}". Choose another name.` };
  }
  const key = `custom_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const { error } = await (supabase.from("email_templates") as any).insert({
    key,
    label,
    category: input.category,
    icon: "mail",
    subject: input.subject.trim().slice(0, 250) || label,
    body: designToText(design) || label,
    design,
    preview_text: input.previewText.slice(0, 200),
    is_active: true,
    sort_order: rows.reduce((m, t) => Math.max(m, t.sort_order ?? 0), 0) + 1,
    updated_by: me.id,
  });
  if (error) return { success: false, error: friendly(`Couldn't save the template: ${error.message}`) };
  revalidatePath("/email/templates");
  revalidatePath("/email");
  return { success: true, key };
}
