"use server";
// First aid bookings (0152): save, cancel, prepare each person's email, a
// test send and the real send. Management logins only (the database checks
// too). Recording a booking never touches certificates, expiry dates,
// shifts, ratios, leave or pay, and nothing here contacts the provider.

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { attendeeTokens, getFirstAidBooking, getFirstAidEmails, firstAidNotReady, type FirstAidBooking } from "@/lib/data/first-aid";
import { senderValues, teacherAddressProblem } from "@/lib/data/pay-parity-email";
import { firstAidSendProblem } from "@/lib/data/first-aid-send";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { sendEmail } from "@/lib/actions/email";
import { sendDesignTest } from "@/lib/actions/email-design";
import { firstAidBookingDesign } from "@/lib/email-design/presets";
import { normalizeDesign } from "@/lib/email-design/model";
import { designToText, fillDesign } from "@/lib/email-design/render";
import { FIRST_AID_TEMPLATE_KEY, bookingProblem, emailValues, previewFor, subjectFor, type FirstAidBookingInput } from "@/lib/first-aid/booking";

type Result<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  first_aid_not_authorised: "First aid bookings can only be changed by manager and admin logins.",
  first_aid_changed_elsewhere: "Someone else changed this booking while you were working on it. Reload to see their changes, then make yours again.",
  first_aid_cancelled: "This booking has been cancelled, so it can't be changed.",
  first_aid_duplicate: "One of these people already has a first aid booking that day. Open that booking instead of adding another.",
  first_aid_staff_not_active: "Choose current staff members only.",
  first_aid_same_person: "Choose a different colleague: they're already on this booking.",
  first_aid_need_staff: "Choose who's attending (one or two people).",
  first_aid_bad_times: "The finish time needs to be after the start time.",
  first_aid_need_venue: "Add the venue.",
  first_aid_need_provider: "Add the provider.",
  first_aid_need_date: "Choose the course date.",
  first_aid_need_course: "Choose the course type.",
  first_aid_note_too_long: "Keep the note under 1,000 characters.",
  first_aid_bad_booking: "This booking couldn't be found.",
};
const friendly = (m: string | undefined) => {
  if (firstAidNotReady(m) && !/first_aid_[a-z_]+/.test(m ?? "")) return "First aid bookings need the latest database update (0152).";
  const key = Object.keys(MESSAGES).find((k) => (m ?? "").includes(k));
  return key ? MESSAGES[key] : `Couldn't save: ${m ?? "unknown error"}`;
};

function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  return configured && /^https:\/\//i.test(configured) ? configured : "https://earlydesk.nz";
}
export async function calendarLinkFor(token: string): Promise<string> {
  return `${siteOrigin()}/first-aid/calendar/${token}.ics`;
}

function refresh(booking: { id: string; attendees?: Array<{ staffId: string }> }, extraStaff: string[] = []) {
  revalidatePath("/calendar");
  revalidatePath(`/staff/first-aid/${booking.id}`);
  revalidatePath(`/staff/first-aid/${booking.id}/emails`);
  for (const id of new Set([...(booking.attendees ?? []).map((a) => a.staffId), ...extraStaff])) revalidatePath(`/staff/${id}`);
}

/** Unsent drafts for people no longer on the booking (or for a cancelled one) are removed; sent emails stay in Email history. */
async function dropUnsentDrafts(bookingId: string, keepStaff: string[]) {
  const db = createClient() as any;
  const { data: links } = await db.from("first_aid_booking_emails").select("email_id, staff_id").eq("booking_id", bookingId);
  const gone = ((links ?? []) as any[]).filter((l) => !keepStaff.includes(l.staff_id)).map((l) => l.email_id);
  if (gone.length) await db.from("email_messages").delete().in("id", gone).in("status", ["draft", "failed"]);
}

// ---------------------------------------------------------------------------
// Save and cancel
// ---------------------------------------------------------------------------

/** Creates or updates a booking. `id` is made by the page before the first save, so a retry never makes a second booking. */
export async function saveFirstAidBooking(input: FirstAidBookingInput & { id: string; version: number | null }): Promise<Result<{ id: string; version: number }>> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  const problem = bookingProblem(input);
  if (problem) return { ok: false, error: problem };
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { ok: false, error: MESSAGES.first_aid_bad_booking };
  const before = input.version === null ? null : await getFirstAidBooking(input.id);
  const res = await (createClient() as any).rpc("first_aid_booking_save", {
    p_id: input.id, p_version: input.version, p_provider: input.provider.trim(), p_course: input.course, p_date: input.date,
    p_start: input.start, p_end: input.end, p_venue: input.venue.trim(), p_note: input.note.trim() || null, p_staff: input.staffIds.filter(Boolean),
  });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  const staff = input.staffIds.filter(Boolean);
  await dropUnsentDrafts(input.id, staff);
  refresh({ id: input.id, attendees: staff.map((s) => ({ staffId: s })) }, before?.attendees.map((a) => a.staffId) ?? []);
  return { ok: true, id: input.id, version: Number(res.data?.version ?? 1) };
}

/** Cancels a booking: it leaves the Calendar and profiles, calendar links stop working, unsent drafts are removed. History is kept. */
export async function cancelFirstAidBooking(input: { id: string; version: number }): Promise<Result<{ version: number }>> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  const booking = await getFirstAidBooking(input.id);
  if (!booking) return { ok: false, error: MESSAGES.first_aid_bad_booking };
  const res = await (createClient() as any).rpc("first_aid_booking_cancel", { p_id: input.id, p_version: input.version });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  await dropUnsentDrafts(input.id, []);
  refresh(booking);
  return { ok: true, version: Number(res.data) };
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

export type PreparedEmail = { staffId: string; name: string; emailId: string | null; status: "draft" | "sent" | "sending" | "failed" | "blocked"; problem: string | null };

/** One personalised draft per person, made from the booking as saved. A
 * draft already made from this version keeps any edits; one made from an
 * earlier version is rewritten; someone already sent this version is left
 * alone (never sent twice). Running it again makes no extra drafts. */
export async function prepareFirstAidEmails(input: { id: string; version: number }): Promise<Result<{ emails: PreparedEmail[] }>> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  const me = await getCurrentProfile();
  const booking = await getFirstAidBooking(input.id);
  if (!booking || booking.status !== "active") return { ok: false, error: booking ? MESSAGES.first_aid_cancelled : MESSAGES.first_aid_bad_booking };
  if (booking.version !== input.version) return { ok: false, error: MESSAGES.first_aid_changed_elsewhere };
  const db = createClient() as any;
  const [tokens, existing, sender] = await Promise.all([attendeeTokens(booking.id), getFirstAidEmails(booking.id), senderValues()]);
  const out: PreparedEmail[] = [];
  for (const person of booking.attendees) {
    const colleague = booking.attendees.find((a) => a.staffId !== person.staffId) ?? null;
    const mine = existing.filter((e) => e.staffId === person.staffId);
    const sentNow = mine.find((e) => e.bookingVersion === booking.version && (e.status === "sent" || e.status === "sending"));
    if (sentNow) { out.push({ staffId: person.staffId, name: person.name, emailId: sentNow.emailId, status: sentNow.status as "sent" | "sending", problem: null }); continue; }
    const addressProblem = await teacherAddressProblem(person.staffId, null);
    const token = tokens.get(person.staffId);
    if (addressProblem || !token) {
      out.push({ staffId: person.staffId, name: person.name, emailId: null, status: "blocked", problem: addressProblem ?? "Their calendar link is missing. Save the booking again." });
      continue;
    }
    const message = firstAidMessage(booking, person, colleague, await calendarLinkFor(token), sender);
    const draft = mine.find((e) => e.status === "draft" || e.status === "failed");
    if (draft && draft.bookingVersion === booking.version) {
      out.push({ staffId: person.staffId, name: person.name, emailId: draft.emailId, status: draft.status as "draft" | "failed", problem: null });
      continue;
    }
    if (draft) {
      const { error } = await db.from("email_messages")
        .update({ subject: message.subject, preview_text: message.previewText, design: message.design, body: designToText(message.design), recipient_email: person.email, recipient_name: person.name, reminder_event_date: booking.date, approved_at: null, approved_by: null, approved_hash: null })
        .eq("id", draft.emailId).in("status", ["draft", "failed"]);
      if (!error) await db.from("first_aid_booking_emails").update({ booking_version: booking.version }).eq("email_id", draft.emailId);
      out.push({ staffId: person.staffId, name: person.name, emailId: draft.emailId, status: error ? "blocked" : "draft", problem: error ? "This draft couldn't be updated. Please try again." : null });
      continue;
    }
    const id = randomUUID();
    const { error } = await db.from("email_messages").insert({
      id, created_by: me?.id ?? null, template_key: FIRST_AID_TEMPLATE_KEY, staff_id: person.staffId, reminder_event_date: booking.date,
      recipient_name: person.name, recipient_email: person.email, subject: message.subject, preview_text: message.previewText,
      body: designToText(message.design), design: message.design, status: "draft", attachments: [],
    });
    const link = error ? null : await db.from("first_aid_booking_emails").insert({ email_id: id, booking_id: booking.id, staff_id: person.staffId, booking_version: booking.version });
    if (error || link?.error) {
      if (!error) await db.from("email_messages").delete().eq("id", id).eq("status", "draft");
      out.push({ staffId: person.staffId, name: person.name, emailId: null, status: "blocked", problem: "This draft couldn't be saved. Please try again." });
      continue;
    }
    out.push({ staffId: person.staffId, name: person.name, emailId: id, status: "draft", problem: null });
  }
  revalidatePath(`/staff/first-aid/${booking.id}/emails`);
  revalidatePath("/email/history");
  return { ok: true, emails: out };
}

function firstAidMessage(booking: FirstAidBooking, person: { name: string }, colleague: { name: string } | null, calendarUrl: string, sender: Record<string, string | null>) {
  const values = { ...emailValues({ booking, person, colleague, calendarUrl, sender }), staff_note: booking.note.trim() };
  const filled = fillDesign(normalizeDesign(firstAidBookingDesign()), subjectFor(booking.provider, booking.course), previewFor(booking), values);
  return { subject: filled.subject, previewText: filled.previewText, design: normalizeDesign(filled.design) };
}

export async function updateFirstAidSubject(input: { emailId: string; subject: string }): Promise<Result> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  const subject = input.subject.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!subject) return { ok: false, error: "Add a subject." };
  const db = createClient() as any;
  const { data: link } = await db.from("first_aid_booking_emails").select("booking_id").eq("email_id", input.emailId).maybeSingle();
  if (!link) return { ok: false, error: "This draft couldn't be found." };
  const { error, data } = await db.from("email_messages").update({ subject, approved_at: null, approved_by: null, approved_hash: null }).eq("id", input.emailId).in("status", ["draft", "failed"]).select("id");
  if (error || !(data ?? []).length) return { ok: false, error: "This email has already been sent, so its subject can't change." };
  revalidatePath(`/staff/first-aid/${link.booking_id}/emails`);
  return { ok: true };
}

/** A test copy of one person's email, exactly as it is, to your own address. Nothing is saved or sent to them. */
export async function sendFirstAidTest(input: { emailId: string }): Promise<Result<{ to: string }>> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  const db = createClient() as any;
  const { data: link } = await db.from("first_aid_booking_emails").select("booking_id").eq("email_id", input.emailId).maybeSingle();
  if (!link) return { ok: false, error: "This draft couldn't be found." };
  const { data: row } = await db.from("email_messages").select("subject, preview_text, design").eq("id", input.emailId).maybeSingle();
  if (!row?.design) return { ok: false, error: "This draft couldn't be found." };
  const [to] = await getAuthorisedTestAddresses();
  if (!to) return { ok: false, error: "Your login has no email address for a test." };
  const res = await sendDesignTest({ to, subject: row.subject, previewText: row.preview_text ?? "", design: row.design });
  return res.success ? { ok: true, to: res.to } : { ok: false, error: res.error };
}

export type FirstAidSendResult = Result<{ sent: string[]; already: string[]; failed: Array<{ emailId: string; error: string }> }>;

/** The real send, after the person has confirmed. Each email goes only to
 * that staff member's own address. Pressing it again (or after a failure)
 * only sends what hasn't gone yet. */
export async function sendFirstAidEmails(input: { id: string; version: number; emailIds: string[]; confirmed: boolean }): Promise<FirstAidSendResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.first_aid_not_authorised };
  if (!input.confirmed) return { ok: false, error: "Confirm before sending." };
  const me = await getCurrentProfile();
  const booking = await getFirstAidBooking(input.id);
  if (!booking || booking.status !== "active") return { ok: false, error: booking ? MESSAGES.first_aid_cancelled : MESSAGES.first_aid_bad_booking };
  if (booking.version !== input.version) return { ok: false, error: MESSAGES.first_aid_changed_elsewhere };
  const emails = await getFirstAidEmails(booking.id);
  const sent: string[] = [];
  const already: string[] = [];
  const failed: Array<{ emailId: string; error: string }> = [];
  const db = createClient() as any;
  for (const id of Array.from(new Set(input.emailIds))) {
    const e = emails.find((x) => x.emailId === id);
    if (!e) { failed.push({ emailId: id, error: "This draft isn't part of this booking." }); continue; }
    if (e.status === "sent" || e.status === "sending") { already.push(id); continue; }
    const problem = await firstAidSendProblem(id);
    if (problem) { failed.push({ emailId: id, error: problem }); continue; }
    const { error } = await db.from("email_messages").update({ approved_at: new Date().toISOString(), approved_by: me?.id ?? null, approved_hash: `first-aid:${booking.id}:${booking.version}` }).eq("id", id).in("status", ["draft", "failed"]);
    if (error) { failed.push({ emailId: id, error: "This email couldn't be approved. Please try again." }); continue; }
    const res = await sendEmail(id);
    if (res.success) sent.push(id);
    else if (/already been sent/.test(res.error)) already.push(id);
    else failed.push({ emailId: id, error: res.error });
  }
  revalidatePath(`/staff/first-aid/${booking.id}/emails`);
  revalidatePath("/email/history");
  return { ok: true, sent, already, failed };
}
