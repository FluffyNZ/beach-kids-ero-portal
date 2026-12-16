"use server";

import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getContactFromAddress, getResendClient } from "@/lib/email/resend-client";

// Settings → Families (whānau access, stage B). Admin only. Every change
// goes through a 0132 function, which checks the login again, keeps the
// history and refuses anything the rules don't allow. Invitations only go
// to the email on the child's contact record, one at a time, when an admin
// presses the button: nothing is sent automatically. While the family app's
// switch is off, nobody can be invited.

export type FamilyResult<T = {}> = ({ ok: true; message: string } & T) | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  family_not_authorised: "Only an admin can manage family access.",
  family_child_not_current: "That child isn't enrolled (or their profile is archived), so they can't get new links.",
  family_child_still_enrolled: "Only the profile of a child who has left can be archived. End an enrolled child's links one by one instead.",
  family_contact_not_on_child: "That contact isn't on this child's record.",
  family_contact_no_email: "That contact has no email address on the child's record. Add it there first.",
  family_contact_no_access: "That contact is marked no access on the child's record.",
  family_not_guardian: "That contact isn't ticked parent/guardian on the child's record. Link them as a caregiver, or check the record.",
  family_caregiver_needs_guardian: "For a caregiver, choose the parent or guardian who asked for them to be linked.",
  family_note_required: "Say how the relationship was checked.",
  family_already_linked: "That contact is already linked to this child.",
  family_restriction_unanswered: "There's a restriction for this person that doesn't say whether it covers information. Answer that on the child's record first.",
  family_restricted: "A restriction covers information about this child for this person, so they can't be linked.",
  family_reason_required: "Add a short reason. It's kept in the history.",
  family_not_paused: "Only a paused link can be resumed.",
  family_link_ended: "That link has ended. Link the contact again if needed.",
  family_app_off: "The family app is switched off, so nobody can be invited. Switch it on first.",
  family_not_waiting: "This link isn't waiting for an invitation (it's already accepted, paused or ended).",
  family_not_family_login: "That isn't a family login.",
  family_missing: "That couldn't be found. Refresh the page.",
};

function friendly(message: string | undefined): string {
  const m = message ?? "";
  const resume = /family_cant_(resume|invite)_(\w+)/.exec(m);
  if (resume) return `It can't be ${resume[1] === "resume" ? "resumed" : "invited"} yet: ${problemWords(resume[2])}.`;
  for (const k of Object.keys(ERRORS).sort((a, b) => b.length - a.length)) if (m.includes(k)) return ERRORS[k];
  if (/family_|does not exist|schema cache/i.test(m)) return "Family access needs database updates 0131 and 0132 applied first.";
  return m || "Something went wrong.";
}

function problemWords(code: string): string {
  const w: Record<string, string> = {
    restricted: "a restriction covers information about the child",
    restriction_unanswered: "a restriction hasn't said whether it covers information",
    email_changed: "the contact's email has changed",
    not_guardian: "the contact isn't ticked parent/guardian",
    no_access: "the contact is marked no access",
    contact_removed: "the contact is no longer on the record",
    child_archived: "the child's profile is archived",
    account_off: "the family's login is paused",
    not_family_login: "the email belongs to a staff login",
  };
  return w[code] ?? code;
}

async function isAdmin(): Promise<boolean> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false;
}

function done() {
  revalidatePath("/settings/families");
}

function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function setFamilyApp(input: { on: boolean; note: string }): Promise<FamilyResult> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  const { error } = await (createClient() as any).rpc("family_set_app_enabled", { p_on: input.on, p_note: input.note.trim().slice(0, 500) || null });
  if (error) return { ok: false, error: friendly(error.message) };
  done();
  return { ok: true, message: input.on ? "The family app is on. Families can be invited, and linked families can sign in." : "The family app is off. No family can sign in to anything, and nobody can be invited." };
}

export async function linkFamilyContact(input: { childId: string; contactId: string; relationship: "guardian" | "caregiver"; verifiedHow: string; note: string; requestedBy: string | null; confirmed: boolean }): Promise<FamilyResult> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  if (!input.confirmed) return { ok: false, error: "Tick to confirm you've checked this person's relationship to the child." };
  const { error } = await (createClient() as any).rpc("family_link_create", {
    p_child_id: input.childId,
    p_contact_id: input.contactId,
    p_relationship: input.relationship,
    p_verified_how: input.verifiedHow,
    p_note: input.note.trim().slice(0, 500) || null,
    p_requested_by: input.relationship === "caregiver" ? input.requestedBy : null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done();
  return { ok: true, message: "Linked. Nothing has been sent: invite them when you're ready." };
}

export async function setFamilyLinkState(input: { linkId: string; state: "paused" | "active" | "ended"; reason: string }): Promise<FamilyResult> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  const { error } = await (createClient() as any).rpc("family_link_set_state", { p_link_id: input.linkId, p_state: input.state, p_reason: input.reason.trim().slice(0, 500) });
  if (error) return { ok: false, error: friendly(error.message) };
  done();
  return { ok: true, message: input.state === "paused" ? "Paused. They see nothing for this child until it's resumed." : input.state === "ended" ? "Link ended. It's kept in the history." : "Resumed." };
}

/** Makes a one-use invitation (7 days) for a link. "copy" returns the link
 * for the admin to pass on; "email" sends it to the contact's email on the
 * child's record. Only a hash of the secret is stored. */
export async function inviteFamily(input: { linkId: string; how: "email" | "copy" }): Promise<FamilyResult<{ link?: string }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  const supabase = createClient() as any;
  const { data: link } = await supabase.from("family_links").select("id, contact_email, child_id").eq("id", input.linkId).maybeSingle();
  if (!link) return { ok: false, error: ERRORS.family_missing };
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const { error } = await supabase.rpc("family_invitation_record", { p_link_id: input.linkId, p_token_hash: hash, p_sent_how: input.how === "email" ? "email" : "copied" });
  if (error) return { ok: false, error: friendly(error.message) };
  const url = `${siteOrigin()}/whanau/accept?token=${encodeURIComponent(token)}`;
  done();
  if (input.how === "copy") return { ok: true, message: "Invitation link made. It works once and lasts 7 days; any earlier link for this person no longer works.", link: url };

  const from = getContactFromAddress();
  const text = [
    "Kia ora,",
    "",
    "Beach Kids has invited you to the Earlydesk family app. Use this link to set up your login:",
    "",
    url,
    "",
    "The link works once and expires in 7 days. If you weren't expecting this, you can ignore it, or let the centre know.",
  ].join("\n");
  const html = `<p>Kia ora,</p><p>Beach Kids has invited you to the Earlydesk family app. Use this link to set up your login:</p><p><a href="${url}">Set up your family login</a></p><p>The link works once and expires in 7 days. If you weren't expecting this, you can ignore it, or let the centre know.</p>`;
  try {
    const { data, error: sendError } = await getResendClient().emails.send({ from, to: [link.contact_email], subject: "Your invitation to the Beach Kids family app", text, html });
    if (sendError || !data?.id) return { ok: true, message: "The invitation was made but the email didn't go. Use Copy link and send it yourself.", link: url };
  } catch {
    return { ok: true, message: "The invitation was made but the email didn't go. Use Copy link and send it yourself.", link: url };
  }
  return { ok: true, message: `Invitation emailed to ${link.contact_email}.` };
}

/** Pauses or resumes a family login: it signs them out and they see nothing
 * until resumed (the same switch as staff logins use). Recorded. */
export async function setFamilyAccount(input: { profileId: string; paused: boolean; reason: string }): Promise<FamilyResult> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  if (!input.reason.trim()) return { ok: false, error: ERRORS.family_reason_required };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Logins can't be paused yet: the server's service key (SUPABASE_SERVICE_ROLE_KEY) isn't set." };
  const supabase = createClient() as any;
  const { error: noteError } = await supabase.rpc("family_account_note", { p_profile_id: input.profileId, p_paused: input.paused, p_reason: input.reason.trim().slice(0, 500) });
  if (noteError) return { ok: false, error: friendly(noteError.message) };
  const admin = createAdminClient();
  const { data: saved, error } = await admin.from("profiles").update({ active: !input.paused }).eq("id", input.profileId).eq("role", "whanau").select("id");
  if (error || !saved?.length) return { ok: false, error: "The change couldn't be saved. Try again." };
  await admin.auth.admin.updateUserById(input.profileId, { ban_duration: input.paused ? "876000h" : "none" }).catch(() => undefined);
  done();
  return { ok: true, message: input.paused ? "Login paused. They're signed out and see nothing." : "Login resumed." };
}

export async function archiveChildProfile(input: { childId: string; reason: string }): Promise<FamilyResult<{ ended: number }>> {
  if (!(await isAdmin())) return { ok: false, error: ERRORS.family_not_authorised };
  const { data, error } = await (createClient() as any).rpc("family_child_archive", { p_child_id: input.childId, p_reason: input.reason.trim().slice(0, 500) });
  if (error) return { ok: false, error: friendly(error.message) };
  done();
  const ended = Number(data ?? 0);
  return { ok: true, message: `Profile archived. ${ended} family link${ended === 1 ? "" : "s"} ended; the child's records are kept.`, ended };
}
