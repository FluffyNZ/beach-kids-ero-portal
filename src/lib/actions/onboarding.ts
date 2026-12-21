"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { getWelcomePrepare, onboarding0142Missing } from "@/lib/data/onboarding";
import { normalizeDesign } from "@/lib/email-design/model";
import { designToText } from "@/lib/email-design/render";
import { WELCOME_PREVIEW, WELCOME_SUBJECT, WELCOME_TEMPLATE_KEY, WELCOME_TEMPLATE_LABEL, WELCOME_LAYOUT, welcomeDesign } from "@/lib/email-design/presets";
import { normFirst, normVisits, normWelcomePhones, recipientOptions, sectionsOf, type FirstDay, type Visit, type WelcomePhone, type CardShow, UPDATE_CARD } from "@/lib/onboarding/welcome";
import { nzTodayDateString } from "@/lib/utils";

// Family onboarding emails (0141, 0142). Saving a draft never sends anything;
// approving and sending come in the next stage. A personal sign-in code is
// never passed to, or saved by, anything in this file.

export type OnboardingResult = { ok: true; id: string; version?: number; note?: string } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  onboarding_not_authorised: "This needs a manager or admin login.",
  onboarding_no_family: "That family account couldn't be found.",
  onboarding_no_children: "Choose at least one child.",
  onboarding_too_many_children: "A welcome email can cover up to 6 children.",
  onboarding_child_not_in_family: "Every child must be on this family account.",
  onboarding_no_recipients: "Choose at least one recipient.",
  onboarding_too_many_recipients: "Choose up to 10 recipients.",
  onboarding_bad_recipient: "A recipient isn't the bill payer or a contact of these children.",
  onboarding_recipient_restricted: "A recipient has an access restriction for one of the children.",
  onboarding_not_found: "That welcome email couldn't be found.",
  onboarding_not_draft: "Only a draft can be changed.",
  onboarding_changed_elsewhere: "Someone else changed this while you were editing. Reload the page and try again.",
  onboarding_child_already_included: "One of the children is already in another welcome email. Open that one instead.",
  onboarding_reason_required: "Give a reason.",
  onboarding_not_cancellable: "A sent email can't be cancelled.",
  onboarding_bad_step: "That email isn't available yet. Updated settling visits emails need the latest database update (0147).",
  onboarding_bad_options: "Those details couldn't be saved. Reload the page and try again.",
  onboarding_note_too_long: "Keep the personal line to 300 characters.",
  onboarding_no_room: "That room couldn't be found.",
  onboarding_team_too_many: "Choose up to 9 people for a room.",
  onboarding_team_not_eligible: "Someone chosen isn't active in that room or isn't ticked to appear in family emails.",
  onboarding_no_staff: "That staff member couldn't be found.",
  onboarding_bad_phones: "Check the phone numbers: digits, spaces, + ( ) and - only.",
};
const NEEDS_0142 = "This needs the latest database update (0142).";

function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (onboarding0142Missing(message)) return NEEDS_0142;
  if (/family_onboarding|schema cache|does not exist/i.test(message ?? "")) return "Welcome emails need the latest database update (0141).";
  return `Couldn't save: ${message ?? "unknown error"}`;
}

export type WelcomeDraftInput = {
  familyId: string;
  /** "settling_update" for an updated settling visits email (0147). A saved draft keeps its own. */
  step?: "enrolment_confirmed" | "settling_update";
  id: string | null;
  childIds: string[];
  recipientKeys: string[];
  sectionsOff: string[];
  visits: Record<string, Visit[]>;
  first: Record<string, FirstDay>;
  /** What each child's card shows (0146): settling visits, regular days, or both. */
  cards?: Record<string, CardShow>;
  note: string;
  bottles: boolean;
  /** false: leave out the "Come back for a play" line. */
  play?: boolean;
  includeFees: boolean;
  version: number | null;
};

/**
 * Saves the welcome email as a draft. Recipients are worked out again here
 * from the family's records, never taken from the page. There is nowhere in
 * this for a sign-in code to go: it's typed again when the email is approved.
 */
export async function saveWelcomeDraft(input: WelcomeDraftInput): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const data = await getWelcomePrepare({ familyId: input.familyId, emailId: input.id, step: input.step });
  if (data.state === "not_authorised") return { ok: false, error: MESSAGES.onboarding_not_authorised };
  if (data.state === "needs_update") return { ok: false, error: friendly("family_onboarding schema cache") };
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : MESSAGES.onboarding_no_family };
  const childIds = Array.from(new Set(input.childIds)).filter((id) => data.children.some((c) => c.id === id));
  if (childIds.length !== new Set(input.childIds).size) return { ok: false, error: MESSAGES.onboarding_child_not_in_family };
  const options = recipientOptions({ selected: childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } });
  const chosen = options.filter((o) => input.recipientKeys.includes(o.key) && !o.blocked);
  if (chosen.length !== new Set(input.recipientKeys).size) return { ok: false, error: MESSAGES.onboarding_bad_recipient };
  const note = String(input.note ?? "").replace(/\s+/g, " ").trim();
  if (note.length > 300) return { ok: false, error: MESSAGES.onboarding_note_too_long };
  const visits: Record<string, Visit[]> = {};
  const first: Record<string, FirstDay> = {};
  for (const id of childIds) {
    const v = normVisits(input.visits?.[id]);
    if (v.length) visits[id] = v;
    const f = normFirst(input.first?.[id]);
    // Kept only against the start date it was confirmed for.
    if (f && f.forStart === data.details[id]?.startDate) first[id] = f;
  }
  // Only a child in this email, and only the two switches; nothing else rides along in the options.
  const isUpdate = data.step === "settling_update";
  const cards: Record<string, CardShow> = {};
  // An updated visits email shows visits only, with no fees or first days (0147).
  if (isUpdate) for (const id of childIds) cards[id] = { ...UPDATE_CARD };
  else for (const id of childIds) {
    const c = input.cards?.[id];
    if (c && (c.visits === false || c.regular === false)) cards[id] = { visits: c.visits !== false, regular: c.regular !== false };
  }
  const sectionIds = new Set(sectionsOf(data.template).map((s) => s.id));
  const base = {
    p_id: input.id,
    p_bill_payer_id: input.familyId,
    p_step: data.step,
    p_child_ids: childIds,
    p_recipients: chosen.map((r) => ({ key: r.key, name: r.name, email: r.email, childIds: r.childIds, billing: r.billing })),
    p_sections_off: input.sectionsOff.filter((s) => sectionIds.has(s)),
    p_settling: visits,
    p_include_fees: isUpdate ? false : input.includeFees,
    p_expected_version: input.version,
  };
  const db = createClient() as any;
  let lost: string | undefined;
  let res = await db.rpc("family_onboarding_save", { ...base, p_personal_note: note, p_options: { layout: WELCOME_LAYOUT, bottles: !isUpdate && Boolean(input.bottles), ...(!isUpdate && input.play === false ? { play: false } : {}), ...(!isUpdate && Object.keys(first).length ? { first } : {}), ...(Object.keys(cards).length ? { cards } : {}) } });
  if (res.error && onboarding0142Missing(res.error.message)) {
    // Before 0142 the draft still saves; the newer details wait for the update.
    res = await db.rpc("family_onboarding_save", base);
    if (!res.error && (note || Object.keys(first).length || Object.keys(cards).length)) lost = "Saved, except the personal line and confirmed first days: those need the latest database update (0142).";
  }
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  // The version just saved: approving and sending names it, so only this exact draft can go.
  const { data: saved } = await db.from("family_onboarding_emails").select("version").eq("id", res.data).maybeSingle();
  revalidatePath("/children/welcome");
  for (const c of childIds) revalidatePath(`/children/${c}`);
  return { ok: true, id: String(res.data), ...(typeof saved?.version === "number" ? { version: saved.version } : {}), ...(lost ? { note: lost } : {}) };
}

export async function cancelWelcome(input: { id: string; reason: string }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  if (!input.reason?.trim()) return { ok: false, error: MESSAGES.onboarding_reason_required };
  const { error } = await (createClient() as any).rpc("family_onboarding_cancel", { p_id: input.id, p_reason: input.reason });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  return { ok: true, id: input.id };
}

/** Whether a staff member appears in "Meet your teachers" in family emails. */
export async function setStaffInFamilyEmails(input: { staffId: string; show: boolean }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const { error } = await (createClient() as any).rpc("staff_family_email_set", { p_staff_id: input.staffId, p_show: input.show });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath(`/staff/${input.staffId}`);
  revalidatePath("/children/welcome");
  return { ok: true, id: input.staffId };
}

/**
 * Who appears for a room in family emails, in order, by staff id. Everyone
 * chosen must be active in that room and ticked to appear (checked again in
 * the database). Never changes anyone's room, tick or photo.
 */
export async function saveRoomTeam(input: { roomId: string; staffIds: string[] }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const ids = Array.from(new Set((input.staffIds ?? []).map(String)));
  const { error } = await (createClient() as any).rpc("family_email_room_staff_set", { p_room_id: input.roomId, p_staff_ids: ids });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  return { ok: true, id: input.roomId };
}

/**
 * The phone numbers every welcome email shows (up to two, each with a short
 * label such as a name or "Centre"). Typed by a manager; the invoice contact
 * phone in Settings isn't changed. An empty list goes back to that one.
 */
export async function saveWelcomePhones(input: { phones: WelcomePhone[] }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const typed = (input.phones ?? []).filter((p) => String(p?.number ?? "").trim() || String(p?.label ?? "").trim());
  const phones = normWelcomePhones(typed);
  if (phones.length !== typed.length || typed.length > 2) return { ok: false, error: MESSAGES.onboarding_bad_phones };
  const { error } = await (createClient() as any).rpc("family_email_phones_set", { p_phones: phones });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  return { ok: true, id: "phones" };
}

/**
 * "Use updated wording": replaces an edited welcome template with the
 * built-in wording. The edited one is kept first as its own (switched-off)
 * template, so nothing anyone wrote is lost; drafts and sent emails aren't
 * touched.
 */
export async function applyUpdatedWelcomeWording(): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const db = createClient() as any;
  const { data: t, error } = await db.from("email_templates").select("*").eq("key", WELCOME_TEMPLATE_KEY).maybeSingle();
  if (error) return { ok: false, error: friendly(error.message) };
  const design = normalizeDesign(welcomeDesign());
  const body = designToText(design);
  if (!t) {
    const { error: e } = await db.from("email_templates").insert({ key: WELCOME_TEMPLATE_KEY, label: WELCOME_TEMPLATE_LABEL, category: "everyday", icon: "star", subject: WELCOME_SUBJECT, body, is_active: true, sort_order: 0, design, preview_text: WELCOME_PREVIEW });
    if (e) return { ok: false, error: friendly(e.message) };
  } else {
    const stamp = nzTodayDateString();
    const key = `${WELCOME_TEMPLATE_KEY}_kept_${stamp.replace(/-/g, "")}_${Date.now().toString(36)}`;
    const { error: keepError } = await db.from("email_templates").insert({
      key, label: `${t.label ?? WELCOME_TEMPLATE_LABEL} (kept ${stamp})`.slice(0, 120), category: t.category, icon: t.icon, subject: t.subject, body: t.body, is_active: false, sort_order: t.sort_order ?? 0, design: t.design, preview_text: t.preview_text,
    });
    if (keepError) return { ok: false, error: `Your edited wording couldn't be kept, so nothing was changed: ${keepError.message}` };
    const { error: e } = await db.from("email_templates").update({ subject: WELCOME_SUBJECT, preview_text: WELCOME_PREVIEW, body, design }).eq("key", WELCOME_TEMPLATE_KEY);
    if (e) return { ok: false, error: friendly(e.message) };
  }
  revalidatePath("/children/welcome");
  revalidatePath("/email/templates");
  return { ok: true, id: WELCOME_TEMPLATE_KEY };
}
