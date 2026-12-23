"use server";

import { isScheduledRow, NOT_SCHEDULED, SCHEDULED_LOCKED } from "@/lib/email/schedule-lock";
import { randomUUID } from "crypto";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { renewalProblem, certificateAdmin } from "@/lib/data/certificate-renewals";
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
import { contentFingerprint, isFirstVisit, normalizeDesign, templateSafe, type Design, type DesignPhotoUse } from "@/lib/email-design/model";
import { checkDesignPhotos, type PhotoCheck as SharedPhotoCheck } from "@/lib/email-design/photo-check";
import { blockedText, PURPOSE_OF } from "@/lib/email-design/photo-words";
import { hasGalleryPhotos, syncEmailPhotoUses } from "@/lib/photos/usage";
import { designProblems, designToText, fillDesign, SAMPLE_VALUES } from "@/lib/email-design/render";
import { enquiryProblem, firstVisitProblem } from "@/lib/data/first-visit";
import type { EmailReminderKind, EmailTemplateCategory } from "@/lib/types";
import { getCurrentProfile, managementOnly } from "@/lib/data/profiles";
import { isPayParityKind, PAY_PARITY_SAMPLE_VALUES, type PayParityEmailKind } from "@/lib/pay-parity/email-values";
import { PAY_PARITY_ADMIN_ONLY, PAY_PARITY_NOT_READY, payParityCheck, payParityEmailContext, payrollAdmin, teacherAddressProblem } from "@/lib/data/pay-parity-email";
import { ensureStepLetter, letterAttachmentPath, remakeStepLetter } from "@/lib/data/pay-parity-letter";

// Design emails: saving, photos, approval, tests and sending. They're
// stored exactly like quick emails (one email_messages row per recipient,
// saved together), with the layout in `design`. Sending goes through the
// same sendEmail() as every other family email.

const IMAGES_BUCKET = "email-images";

export type DesignRecipientInput = {
  email: string;
  name: string | null;
  childId: string | null;
  billPayerId: string | null;
  staffId: string | null;
  enquiryId: string | null;
};

export type Approval = { at: string; byName: string | null; hash: string } | null;

/** The occasion an email is for: a child's (childId) or, for birthdays, a
 * staff member's (staffId, childId null). */
export type DesignReminder = { kind: EmailReminderKind | PayParityEmailKind; date: string; childId: string | null; staffId?: string | null; stepChangeId?: string | null };

/** The one recipient a reminder belongs to. */
const reminderMatches = (r: { childId: string | null; staffId: string | null }, m: DesignReminder) =>
  m.childId ? r.childId === m.childId : Boolean(m.staffId) && (m.kind === "birthday" || isPayParityKind(m.kind)) && !r.childId && r.staffId === m.staffId;
const REMINDER_KINDS: Array<EmailReminderKind | PayParityEmailKind> = ["birthday", "welcome", "farewell", "pay_parity_progress", "pay_parity_step"];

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
  /** A birthday (welcome, farewell) reminder this email is for. Kept only
   * while the email goes to that one child's family (one recipient). */
  reminder?: DesignReminder | null;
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
  // An invitation's saved wording is the finished one, so lists and history never show its raw fields.
  const body = designToText(isFirstVisit(design) && design.firstVisit ? fillDesign(design, subject, previewText, {}).design : design) || subject || "(design email)";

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
    if (existing.some(isScheduledRow)) return { success: false, error: SCHEDULED_LOCKED };
  }

  // Renewal drafts are created by prepareRenewal, with the teacher and
  // expiry already fixed. A recipient change must never detach that link.
  const renewal = existing.find(r => r.template_key === CERTIFICATE_KEY);
  if (renewal || input.templateKey === CERTIFICATE_KEY) {
    const to = input.recipients[0];
    if (!renewal || input.templateKey !== CERTIFICATE_KEY || existing.length !== 1 || input.recipients.length !== 1 ||
        input.reminder || to.staffId !== renewal.staff_id || normaliseAddress(to.email) !== normaliseAddress(renewal.recipient_email) ||
        to.childId || to.enquiryId || to.billPayerId || !(await certificateAdmin())) {
      return { success: false, error: "Prepare the reminder from the teacher’s own practising certificate." };
    }
  }
  // First visit invitation: one family, and never an enrolled one, a staff
  // member or an account. An enquiry it's linked to must be that person's
  // own, and still open when it's first linked.
  if (isFirstVisit(design)) {
    const refused = await managementOnly();
    if (refused) return { success: false, error: refused };
    const to = input.recipients[0];
    if (input.recipients.length !== 1 || to.childId || to.billPayerId || to.staffId || input.reminder) return { success: false, error: "A first visit invitation goes to one family at a time: an open enquiry, or an email address you type." };
    const already = existing.length === 1 && existing[0].family_enquiry_id === to.enquiryId && normaliseAddress(existing[0].recipient_email) === normaliseAddress(to.email);
    if (to.enquiryId && !already) {
      const problem = await enquiryProblem(to.enquiryId, to.email);
      if (problem) return { success: false, error: problem };
    }
  }
  const shared = { subject, body, design, preview_text: previewText, template_key: input.templateKey };
  const createdAt: string = existing[0]?.created_at ?? new Date().toISOString();
  const createdBy: string | null = existing[0]?.created_by ?? me.id;
  const byEmail = new Map(existing.map((r) => [String(r.recipient_email).toLowerCase(), r]));
  // An occasion linked when it was scheduled stays linked while the email
  // still goes to just that person.
  const kept: DesignReminder | null = (() => {
    const only = existing.length === 1 && input.recipients.length === 1 ? existing[0] : null;
    if (!only?.reminder_kind || !only.reminder_event_date) return null;
    if (String(only.recipient_email).toLowerCase() !== input.recipients[0].email.trim().toLowerCase()) return null;
    return { kind: only.reminder_kind, date: only.reminder_event_date, childId: only.child_id ?? null, staffId: only.child_id ? null : only.staff_id ?? null };
  })();
  const asked = input.reminder ?? kept;
  // Pay parity (0122): admin only, one teacher, their own address, never changed to anyone else.
  const payParity = (asked && isPayParityKind(asked.kind)) || existing.some((r) => isPayParityKind(r.reminder_kind));
  let ppContext: Awaited<ReturnType<typeof payParityEmailContext>> | null = null;
  if (payParity) {
    if (!(await payrollAdmin())) return { success: false, error: PAY_PARITY_ADMIN_ONLY };
    const ppKind = (asked?.kind ?? existing[0]?.reminder_kind) as PayParityEmailKind;
    const ppStaff = asked?.staffId ?? existing[0]?.staff_id ?? null;
    if (!ppStaff || input.recipients.length !== 1 || input.recipients[0].staffId !== ppStaff || input.recipients[0].childId) return { success: false, error: "A pay parity email can only go to that teacher." };
    const problem = await teacherAddressProblem(ppStaff, input.recipients[0].email);
    if (problem) return { success: false, error: problem };
    if (existing.length === 0) {
      ppContext = await payParityEmailContext(ppStaff, ppKind, { stepChangeId: asked?.stepChangeId ?? null });
      if (!ppContext.ok || !ppContext.figures || ppContext.toStep === null) return { success: false, error: `Check their pay parity records first: ${ppContext.reason ?? "the figures couldn't be worked out."}` };
      const { data: dup, error: dupError } = await (supabase.from("pay_parity_emails") as any).select("email_id").eq("staff_id", ppStaff).eq("kind", ppKind).eq("to_step", ppContext.toStep).limit(1);
      if (dupError) return { success: false, error: PAY_PARITY_NOT_READY };
      if ((dup ?? []).length) return { success: false, error: "There's already an email for this teacher and step. Open it from Home or Email history." };
    }
  }
  const reminder =
    asked && REMINDER_KINDS.includes(asked.kind) && /^\d{4}-\d{2}-\d{2}$/.test(asked.date) && input.recipients.length === 1 && reminderMatches(input.recipients[0], asked) ? asked : null;
  if (payParity && !reminder) return { success: false, error: "A pay parity email can only go to that teacher." };
  if (!payParity && input.templateKey?.startsWith("pay_parity_")) return { success: false, error: "Pay parity emails are prepared for one teacher at a time, from Home or Staff → Pay parity." };
  const recipientFields = (r: DesignRecipientInput) => ({
    recipient_email: r.email.trim(),
    recipient_name: r.name?.trim() || null,
    child_id: r.childId,
    bill_payer_id: r.billPayerId,
    staff_id: r.staffId,
    family_enquiry_id: r.enquiryId,
    reminder_kind: reminder && reminderMatches(r, reminder) ? reminder.kind : null,
    reminder_event_date: renewal ? renewal.reminder_event_date : reminder && reminderMatches(r, reminder) ? reminder.date : null,
  });

  // Recipients taken off.
  const removeIds = existing.filter((r) => !seen.has(String(r.recipient_email).toLowerCase())).map((r) => r.id);
  if (removeIds.length) {
    const { error } = await supabase.from("email_messages").delete().in("id", removeIds).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
    if (error) return { success: false, error: `Couldn't remove a recipient: ${error.message}` };
  }
  const keptIds = existing.filter((r) => seen.has(String(r.recipient_email).toLowerCase())).map((r) => r.id);

  // Content for everyone already on the draft, in one go.
  if (keptIds.length) {
    const { error } = await (supabase.from("email_messages") as any).update(shared).in("id", keptIds).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
    if (error) return { success: false, error: friendly(`Couldn't save the draft: ${error.message}`) };
  }
  // Names or linked records that changed for a kept recipient.
  for (const r of input.recipients) {
    const row = byEmail.get(r.email.trim().toLowerCase());
    if (!row) continue;
    const f = recipientFields(r);
    if (
      f.recipient_name !== row.recipient_name ||
      f.child_id !== row.child_id ||
      f.bill_payer_id !== row.bill_payer_id ||
      f.staff_id !== row.staff_id ||
      f.family_enquiry_id !== row.family_enquiry_id ||
      f.reminder_kind !== (row.reminder_kind ?? null) ||
      f.reminder_event_date !== (row.reminder_event_date ?? null)
    ) {
      const { error } = await (supabase.from("email_messages") as any).update(f).eq("id", row.id).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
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
    if (error) {
      if (error.code === "23505" && reminder) {
        const { data: other } = await supabase
          .from("email_messages")
          .select("id, status")
          .eq(reminder.childId ? "child_id" : "staff_id", reminder.childId ?? reminder.staffId)
          .eq("reminder_kind", reminder.kind)
          .eq("reminder_event_date", reminder.date)
          .neq("status", "failed")
          .maybeSingle();
        return { success: false, error: other?.status === "sent" ? "This email has already been sent for this occasion." : "There's already a draft for this occasion. Open it from Email history." };
      }
      if (payParity && /reminder_kind|row-level security/i.test(error.message ?? "")) return { success: false, error: PAY_PARITY_NOT_READY };
      return { success: false, error: friendly(`Couldn't save the draft: ${error.message}`) };
    }
    inserted = data ?? [];
    // Pay parity: link the new email to the teacher, kind and step, with the
    // figures it was prepared with, and attach the step letter.
    if (ppContext && reminder && inserted.length === 1) {
      const undo = async (msg: string) => {
        await supabase.from("email_messages").delete().eq("id", inserted[0].id).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
        return { success: false as const, error: msg };
      };
      let letterId: string | null = null;
      if (reminder.kind === "pay_parity_step" && ppContext.stepChangeId) {
        const letter = await ensureStepLetter(reminder.staffId!, ppContext.stepChangeId);
        if (!letter.ok) return undo(letter.error);
        letterId = letter.letter.id;
        const { error: attachError } = await (supabase.from("email_messages") as any)
          .update({ attachments: [{ name: letter.letter.fileName, storage_path: letterAttachmentPath(letter.letter.id), size: letter.letter.size }] })
          .eq("id", inserted[0].id);
        if (attachError) return undo(`Couldn't attach the letter: ${attachError.message}`);
      }
      const { error: linkError } = await (supabase.from("pay_parity_emails") as any).insert({
        email_id: inserted[0].id,
        staff_id: reminder.staffId,
        kind: reminder.kind,
        to_step: ppContext.toStep,
        step_change_id: ppContext.stepChangeId,
        figures: ppContext.figures,
        letter_id: letterId,
        created_by: me.id,
      });
      if (linkError) return undo(linkError.code === "23505" ? "There's already an email for this teacher and step. Open it from Home or Email history." : PAY_PARITY_NOT_READY);
    }
  }

  const ids = [...keptIds, ...inserted.map((r) => r.id)];
  const rowsOut = [
    ...existing.filter((r) => keptIds.includes(r.id)).map((r) => ({ id: r.id as string, email: r.recipient_email as string })),
    ...inserted.map((r) => ({ id: r.id, email: r.recipient_email })),
  ];

  // Recipients added or taken off a scheduled email: off the schedule (0110).
  if (existing.some((r) => r.scheduled_for) && (inserted.length > 0 || removeIds.length > 0)) {
    await (supabase.from("email_messages") as any)
      .update({ scheduled_for: null, scheduled_by: null, scheduled_content: null })
      .in("id", ids)
      .in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
  }

  // Approval stands only if nothing approved has changed.
  const lead = existing.find((r) => keptIds.includes(r.id));
  const fp = contentFingerprint({ subject, previewText, design, recipients: input.recipients.map((r) => r.email) });
  let approval: Approval = null;
  if (lead?.approved_at && lead.approved_hash === fp && inserted.length === 0 && removeIds.length === 0) {
    approval = { at: lead.approved_at, byName: await profileName(lead.approved_by), hash: fp };
  } else if (existing.some((r) => r.approved_at)) {
    await (supabase.from("email_messages") as any).update({ approved_at: null, approved_by: null, approved_hash: null }).in("id", ids).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
  }

  // Photos (stage 4): where gallery photos are used.
  await syncEmailPhotoUses(supabase, { created_at: createdAt, created_by: createdBy }, { hadGallery: existing.some((r) => hasGalleryPhotos(r.design)) });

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
export async function photoPermissions(childIds: string[], use: DesignPhotoUse = "newsletter"): Promise<PhotoChild[]> {
  const ids = Array.from(new Set(childIds)).slice(0, 60);
  if (ids.length === 0) return [];
  const supabase = createClient();
  const [{ data: kids }, { data: perms }] = await Promise.all([
    supabase.from("children").select("id, full_name, preferred_name, room_id").in("id", ids),
    (supabase.from("child_permissions_current") as any).select("child_id, decision").eq("purpose", PURPOSE_OF[use === "notices" ? "notices" : "newsletter"]).in("child_id", ids),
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

type PhotoCheck = SharedPhotoCheck;

/** Photos of children need the email's photo permission (newsletters or
 * centre notices), except a child's photos going only to that child's own
 * family (a birthday email). Gallery photos are checked against what's
 * tagged in Photos now (photo-check.ts). */
async function checkPhotos(design: Design, recipientChildIds: Array<string | null> = []): Promise<PhotoCheck> {
  return checkDesignPhotos(createClient(), design, recipientChildIds);
}

// ---------------------------------------------------------------------------
// Test email (sample names, test address only, writes nothing)
// ---------------------------------------------------------------------------

export type DesignTestResult = { success: true; to: string; figures?: "real" | "sample"; letter?: string | null } | { success: false; error: string };

/** The signed-in person's own email addresses (login and profile). */
async function ownAddresses(): Promise<string[]> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase.from("profiles").select("email").eq("id", user.id).maybeSingle();
  return [user.email, (data as { email?: string | null } | null)?.email].map((a) => normaliseAddress(a ?? "")).filter(Boolean);
}

/** Sends the design as it is on screen to ONE authorised test address,
 * with sample names for the personalisation fields. Nothing is saved: the
 * draft, its recipients, approval and status stay exactly as they were. */
export async function sendDesignTest(input: { to: string; subject: string; previewText: string; design: unknown; as?: PreviewTarget | null }): Promise<DesignTestResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const to = normaliseAddress(input.to);
  const allowed = await getAuthorisedTestAddresses();
  if (!allowed.includes(to)) return { success: false, error: `${input.to || "That address"} isn't an authorised test address. Choose one from the list.` };
  if (!input.subject.trim()) return { success: false, error: "Add a subject before sending a test." };

  // Sample names, or (when chosen) one recipient's own details: either
  // way it only goes to the authorised test address.
  // Pay parity: the teacher's real figures only when the test goes to the
  // sender's OWN inbox and they have payroll access. Any other test address
  // (another manager, an extra test inbox) gets fictional sample figures,
  // so no one's hours or steps reach someone without payroll access.
  let values: Record<string, string | null>;
  let figures: "real" | "sample" | undefined;
  let testAttachments: Array<{ name: string; storage_path: string; size: number }> = [];
  if (input.as?.reminderKind === "certificate_renewal") {
    const admin = await certificateAdmin();
    if (!admin || !input.as.staffId || normaliseAddress(admin.email) !== to)
      return { success: false, error: "Only send a certificate test to your own admin email address." };
    const { data: staff } = await createClient().from("staff").select("email").eq("id", input.as.staffId).maybeSingle();
    if (!staff || normaliseAddress(staff.email) === to) return { success: false, error: "A test must not go to the teacher." };
  }
  if (input.as && isPayParityKind(input.as.reminderKind)) {
    const own = input.as.staffId && (await ownAddresses()).includes(to) && (await payrollAdmin());
    if (own) {
      values = await valuesFor(input.as);
      const key = input.as.reminderKind === "pay_parity_step" ? "new_step" : "hours_remaining";
      if (!values[key]) return { success: false, error: "Their figures can't be worked out right now, so no test was sent. Open Preview to see why." };
      figures = "real";
      // A step confirmation: the letter she'll get goes with the test too.
      if (input.as.reminderKind === "pay_parity_step") {
        const { data: links } = await (createClient().from("pay_parity_emails") as any)
          .select("letter_id")
          .eq("staff_id", input.as.staffId)
          .eq("kind", "pay_parity_step")
          .not("letter_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(1);
        const letterId = ((links ?? []) as Array<{ letter_id: string | null }>)[0]?.letter_id ?? null;
        if (letterId) {
          const { data: letter } = await (createClient().from("pay_parity_letters") as any).select("file_name").eq("id", letterId).maybeSingle();
          if (letter) testAttachments = [{ name: letter.file_name, storage_path: letterAttachmentPath(letterId), size: 0 }];
        }
      }
    } else {
      values = { ...SAMPLE_VALUES, ...PAY_PARITY_SAMPLE_VALUES };
      figures = "sample";
    }
  } else values = input.as ? await valuesFor(input.as) : SAMPLE_VALUES;
  const filled = fillDesign(normalizeDesign(input.design), input.subject, input.previewText, values);
  let message;
  try {
    message = await buildFamilyEmail({
      subject: `[Test] ${filled.subject}`,
      body: designToText(filled.design),
      attachments: testAttachments,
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
    return { success: true, to, figures, letter: testAttachments[0]?.name ?? null };
  } catch (err) {
    return { success: false, error: explainTestSendError(err instanceof Error ? err.message : String(err), message.from, to) };
  }
}

// ---------------------------------------------------------------------------
// Remaking a pay parity step letter (unsent only)
// ---------------------------------------------------------------------------

export type RemakeLetterResult = { success: true; fileName: string; href: string; clearedApproval: boolean } | { success: false; error: string };

/** Makes the step letter on a pay parity draft again from the teacher's
 * record as it is now. The email's approval and any schedule are cleared,
 * because what it would attach has changed. Nothing is sent. */
export async function remakeDraftLetter(leadId: string): Promise<RemakeLetterResult> {
  if (!(await payrollAdmin())) return { success: false, error: PAY_PARITY_ADMIN_ONLY };
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const all = await wholeBatch(leadId);
  const unsent = all.filter((r) => r.status === "draft" || r.status === "failed");
  if (unsent.length !== 1) return { success: false, error: "This draft couldn't be found. It may have been sent or deleted." };
  const supabase = createClient();
  const { data: link } = await (supabase.from("pay_parity_emails") as any).select("id, letter_id").eq("email_id", unsent[0].id).maybeSingle();
  if (!link?.letter_id) return { success: false, error: "This email doesn't have a step letter." };
  const made = await remakeStepLetter(link.letter_id, supabase);
  if (!made.ok) return { success: false, error: made.error };
  const clearedApproval = Boolean(unsent[0].approved_at || unsent[0].scheduled_for);
  const { error } = await (supabase.from("email_messages") as any)
    .update({
      attachments: [{ name: made.letter.fileName, storage_path: letterAttachmentPath(made.letter.id), size: made.letter.size }],
      approved_at: null,
      approved_by: null,
      approved_hash: null,
      scheduled_for: null,
      scheduled_by: null,
      scheduled_content: null,
    })
    .eq("id", unsent[0].id)
    .in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
  if (error) return { success: false, error: friendly(`The letter was remade, but the email couldn't be updated: ${error.message}`) };
  await (supabase.from("pay_parity_emails") as any).update({ approved_figures: null }).eq("id", link.id);
  revalidate();
  return { success: true, fileName: made.letter.fileName, href: `/staff/pay-parity/letter/${made.letter.id}`, clearedApproval };
}

// ---------------------------------------------------------------------------
// Preview as one recipient
// ---------------------------------------------------------------------------

export type PreviewTarget = { childId: string | null; enquiryId: string | null; staffName: string | null; recipientName: string | null; birthdayOn: string | null; staffId?: string | null; reminderKind?: string | null };

async function valuesFor(t: PreviewTarget): Promise<Record<string, string | null>> {
  if (isPayParityKind(t.reminderKind) && !(await payrollAdmin())) return {};
  return tokenValuesFor({ childId: t.childId, enquiryId: t.enquiryId, staffName: t.staffName, recipientName: t.recipientName, birthdayOn: t.birthdayOn, staffId: t.staffId ?? null, reminderKind: t.reminderKind ?? null });
}

/** The details one recipient's copy is filled in with, for Preview. Read
 * only: nothing is saved or sent. */
export async function designPreviewValues(target: PreviewTarget): Promise<{ success: true; values: Record<string, string | null> } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  return { success: true, values: await valuesFor(target) };
}

// ---------------------------------------------------------------------------
// A child's own photos (for that child's birthday email)
// ---------------------------------------------------------------------------

const CHILD_PHOTOS_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STORY_MEDIA_BUCKET = process.env.NEXT_PUBLIC_LEARNING_STORY_MEDIA_BUCKET || "learning-story-media";

export type ChildPhotoChoice = { id: string; source: "profile" | "story"; label: string; url: string; date: string | null };

/** Photos on ONE child's record: their profile photo and photos in their
 * learning stories. Loaded only when asked for, for the child the email is
 * about, as short-lived private links. Choosing one copies it into the
 * email (cropped) like any upload. */
export async function childPhotoChoices(childId: string): Promise<{ success: true; childName: string; photos: ChildPhotoChoice[] } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  if (!/^[0-9a-f-]{36}$/i.test(childId)) return { success: false, error: "That child couldn't be found." };
  const supabase = createClient();
  const { data: child } = await supabase.from("children").select("id, full_name, preferred_name, photo_storage_path").eq("id", childId).maybeSingle();
  if (!child) return { success: false, error: "That child couldn't be found." };
  const name = ((child as any).preferred_name || (child as any).full_name || "").trim().split(/\s+/)[0] || "This child";
  const photos: ChildPhotoChoice[] = [];
  if ((child as any).photo_storage_path) {
    const { data } = await supabase.storage.from(CHILD_PHOTOS_BUCKET).createSignedUrl((child as any).photo_storage_path, 60 * 30);
    if (data?.signedUrl) photos.push({ id: "profile", source: "profile", label: "Profile photo", url: data.signedUrl, date: null });
  }
  const { data: links } = await supabase.from("learning_story_children").select("story_id").eq("child_id", childId);
  const storyIds = Array.from(new Set(((links ?? []) as any[]).map((l) => l.story_id))).slice(0, 200);
  if (storyIds.length) {
    const [{ data: stories }, { data: media }] = await Promise.all([
      supabase.from("learning_stories").select("id, title, story_date").in("id", storyIds),
      supabase.from("learning_story_media").select("id, story_id, storage_path, kind, mime_type, caption").in("story_id", storyIds).eq("kind", "image"),
    ]);
    const storyBy = new Map(((stories ?? []) as any[]).map((st) => [st.id, st]));
    const list = ((media ?? []) as any[])
      .filter((m) => !m.mime_type || /^image\/(jpeg|png|webp|gif)$/i.test(m.mime_type))
      .sort((a, b) => String(storyBy.get(b.story_id)?.story_date ?? "").localeCompare(String(storyBy.get(a.story_id)?.story_date ?? "")))
      .slice(0, 60);
    if (list.length) {
      const { data: signed } = await supabase.storage.from(STORY_MEDIA_BUCKET).createSignedUrls(list.map((m) => m.storage_path), 60 * 30);
      list.forEach((m, i) => {
        const url = (signed ?? [])[i]?.signedUrl;
        const st = storyBy.get(m.story_id);
        if (url) photos.push({ id: m.id, source: "story", label: m.caption || st?.title || "Learning story photo", url, date: st?.story_date ?? null });
      });
    }
  }
  return { success: true, childName: name, photos };
}

// ---------------------------------------------------------------------------
// Review, approval and sending
// ---------------------------------------------------------------------------

export type DesignReview = {
  recipients: Array<{ id: string; email: string; name: string | null; missing: string[]; subject: string }>;
  problems: string[];
  photos: PhotoCheck;
  approval: Approval;
  fingerprint: string | null;
};

async function personalised(row: MessageRow, design: Design, subject: string, previewText: string) {
  const values = await tokenValuesFor({ childId: row.childId, enquiryId: row.enquiryId, staffName: row.staffName, recipientName: row.recipientName, birthdayOn: row.reminderKind === "birthday" ? row.reminderDate : null, staffId: row.staffId, reminderKind: row.reminderKind });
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
    recipients.push({ id: r.id, email: r.recipientEmail, name: r.recipientName, missing: p.missing, subject: p.subject });
  }
  const all = await wholeBatch(leadId);
  const fp = fingerprintOf(all);
  const approved = lead.approvedAt && lead.approvedHash && lead.approvedHash === fp;
  return {
    success: true,
    review: {
      recipients,
      problems: [...designProblems(design), ...[await firstVisitProblem(all.filter((r) => r.status === "draft" || r.status === "failed"))].filter((x): x is string => Boolean(x))],
      photos: await checkPhotos(design, rows.map((r) => r.childId)),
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
  const problem = (await renewalProblem(unsent)) ?? (await firstVisitProblem(unsent));
  if (problem) return { success: false, error: problem };
  const pp = await payParityCheck(unsent, "approve");
  if (!pp.ok) return { success: false, error: pp.error };
  const at = new Date().toISOString();
  const { error } = await (createClient().from("email_messages") as any)
    .update({ approved_at: at, approved_by: me.id, approved_hash: fp })
    .in("id", unsent.map((r) => r.id))
    .in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
  if (error) return { success: false, error: friendly(`Couldn't approve: ${error.message}`) };
  // Pay parity: the figures it was approved with, and the letter approved with it.
  if (pp.link) {
    await (createClient().from("pay_parity_emails") as any).update({ approved_figures: pp.figures }).eq("id", pp.link.id);
    if (pp.link.letter_id) await (createClient().from("pay_parity_letters") as any).update({ approved_at: at, approved_by: me.id }).eq("id", pp.link.letter_id).is("sent_at", null);
  }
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
  if (unsent.some(isScheduledRow)) return { success: false, error: SCHEDULED_LOCKED };
  if (!unsent.every((r) => r.approved_at && r.approved_hash === fp) || input.approvedHash !== fp) {
    // Which check failed (hashes only, never content), to find the cause if it happens again.
    console.warn("[email-design] send refused: approval mismatch", JSON.stringify({ lead: input.leadId, rows: all.length, unsent: unsent.length, now: fp, stored: unsent.map((r) => r.approved_hash ?? null), screen: input.approvedHash }));
    return { success: false, error: "The email or its recipients changed since it was approved. Approve it again before sending." };
  }
  const design = normalizeDesign(unsent[0].design);
  const problems = designProblems(design);
  if (problems.length) return { success: false, error: problems[0] };
  const photos = await checkPhotos(design, unsent.map((r) => r.child_id ?? null));
  if (photos.blocked.length) return { success: false, error: blockedText(photos.blocked[0], photos.use) };
  if (photos.unknown.length && !input.photosConfirmed) return { success: false, error: "Confirm you've checked permission for everyone in the photos first." };
  // Pay parity: refreshed figures and the teacher's own address, right now.
  const problem = (await renewalProblem(unsent)) ?? (await firstVisitProblem(unsent));
  if (problem) return { success: false, error: problem };
  const pp = await payParityCheck(unsent, "send");
  if (!pp.ok) {
    if (pp.changed) {
      await (createClient().from("email_messages") as any).update({ approved_at: null, approved_by: null, approved_hash: null, scheduled_for: null, scheduled_by: null, scheduled_content: null }).in("id", unsent.map((r) => r.id)).in("status", ["draft", "failed"]);
      revalidate();
    }
    return { success: false, error: pp.error };
  }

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
      .in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
    if (writeError) {
      failed.push({ id: r.id, email: r.recipientEmail, error: `Couldn't prepare this email: ${writeError.message}` });
      continue;
    }
    const result = await sendEmail(r.id);
    if (result.success) {
      sent.push(r.id);
      if (pp.link?.letter_id) await (supabase.from("pay_parity_letters") as any).update({ email_id: r.id, sent_to: r.recipientEmail, sent_at: new Date().toISOString() }).eq("id", pp.link.letter_id);
    }
    else {
      failed.push({ id: r.id, email: r.recipientEmail, error: result.error });
      // Back to the draft as written, so it can be fixed and sent again.
      await (supabase.from("email_messages") as any).update(original).eq("id", r.id).in("status", ["draft", "failed"]).or(NOT_SCHEDULED);
    }
    if (i < rows.length - 1) await pause(600);
  }
  // Photos (stage 4): the gallery photos in it are now sent (date, sender, audience).
  if (sent.length && hasGalleryPhotos(unsent[0].design)) await syncEmailPhotoUses(supabase, { created_at: unsent[0].created_at, created_by: unsent[0].created_by ?? null }, { hadGallery: true });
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
}): Promise<{ success: true; key: string; photosRemoved: number } | { success: false; error: string }> {
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const label = input.label.trim().slice(0, 80);
  if (!label) return { success: false, error: "Give the template a name." };
  if (!CATEGORIES.includes(input.category)) return { success: false, error: "Choose a group for the template." };
  // Templates keep the layout and empty photo spots, never a child's photos.
  const { design, removed } = templateSafe(normalizeDesign(input.design));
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
  return { success: true, key, photosRemoved: removed };
}

/** Saves changes to a design template itself (Email → Templates → Edit
 * design): its subject, preview text, sections and banner artwork. Only
 * that template changes. Drafts already started from it are separate
 * copies and stay as they are. */
export async function updateDesignTemplate(input: { key: string; subject: string; previewText: string; design: unknown }): Promise<{ success: true; savedAt: string; photosRemoved: number } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const me = await userAndName();
  if (!me) return { success: false, error: "Please sign in again." };
  const supabase = createClient();
  const { data: t } = await supabase.from("email_templates").select("key, design, is_active").eq("key", input.key).maybeSingle();
  if (!t || !(t as any).is_active) return { success: false, error: "This template couldn't be found. It may have been removed." };
  if (!(t as any).design) return { success: false, error: "Only design templates can be changed here." };
  const { design, removed } = templateSafe(normalizeDesign(input.design));
  if (design.blocks.length === 0) return { success: false, error: "The design is empty." };
  const subject = input.subject.trim().slice(0, 250);
  if (!subject) return { success: false, error: "Add a subject." };
  const savedAt = new Date().toISOString();
  const { error } = await (supabase.from("email_templates") as any)
    .update({ subject, preview_text: input.previewText.slice(0, 200), design, body: designToText(design) || subject, updated_by: me.id, updated_at: savedAt })
    .eq("key", input.key);
  if (error) return { success: false, error: `Couldn't save the template: ${error.message}` };
  revalidatePath("/email/templates");
  return { success: true, savedAt, photosRemoved: removed };
}

/** Makes a design template the one birthday (welcome, farewell)
 * reminders open, or stops it being. One per kind: choosing a new one
 * replaces the old. Needs migration 0109. */
export async function setReminderDefault(key: string, kind: EmailReminderKind, on: boolean): Promise<{ success: true } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  if (!REMINDER_KINDS.includes(kind)) return { success: false, error: "Unknown reminder." };
  const supabase = createClient();
  const { data: t } = await supabase.from("email_templates").select("key, design, is_active").eq("key", key).maybeSingle();
  if (!t || !(t as any).is_active || !(t as any).design) return { success: false, error: "Only an active design template can be used for reminders." };
  const missing = (m: string) => /reminder_default/.test(m);
  const { error: clearError } = await (supabase.from("email_templates") as any).update({ reminder_default: null }).eq("reminder_default", kind);
  if (clearError) return { success: false, error: missing(clearError.message) ? "This needs the latest database update (migration 0109) to be run in Supabase first." : clearError.message };
  if (on) {
    const { error } = await (supabase.from("email_templates") as any).update({ reminder_default: kind }).eq("key", key);
    if (error) return { success: false, error: error.message };
  }
  revalidatePath("/email/templates");
  revalidatePath("/email");
  revalidatePath("/dashboard");
  return { success: true };
}
