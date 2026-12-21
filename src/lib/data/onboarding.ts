import "server-only";
import { canManageSignInCodes } from "@/lib/data/sign-in-codes";
import { getSettlingPlans } from "@/lib/data/settling";
import { familyVisits, type PlanContext, type SettlingPlan } from "@/lib/settling/plan";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { loadFeeInputs, type FeeChildInfo } from "@/lib/data/fee-agreements";
import { calculateFee, inEffect } from "@/lib/fees/agreement";
import { normalizeDesign, withHandbookSection, type Design } from "@/lib/email-design/model";
import { handbookUrlValue } from "@/lib/handbook/link";
import { SETTLING_UPDATE_PREVIEW, SETTLING_UPDATE_SUBJECT, WELCOME_PREVIEW, WELCOME_PREVIEW_V1, WELCOME_SUBJECT, WELCOME_TEMPLATE_KEY, settlingUpdateDesign, welcomeDesign, welcomeDesignBeforeHandbook, welcomeDesignV1 } from "@/lib/email-design/presets";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import { preferencesFromRow } from "@/lib/billing/preferences";
import { emailLogoUrl } from "@/lib/email/template-email";
import { CENTRE_NAME } from "@/lib/stock/format";
import { nzTodayDateString } from "@/lib/utils";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import {
  addDays,
  childFeeFrom,
  firstName,
  mondayOf,
  normOptions,
  normVisits,
  normWelcomePhones,
  type Centre,
  type ChildDetails,
  type ContactIn,
  type DraftOptions,
  type FamilyBilling,
  type FamilyChild,
  type OnboardingStep,
  type Room,
  type RoomTeam,
  type Teacher,
  type Visit,
  type ChildSettling,
  codePersonFor,
} from "@/lib/onboarding/welcome";

// Family onboarding emails (0141, 0142): everything the welcome email's
// prepare screen needs for one family account, read fresh from the child,
// family, booking, fee, staff and centre records each time. Management logins
// only. Photos are short-lived links for the preview; nothing is sent from
// here, and a sign-in code is never read or stored here. Sending (stage 2)
// loads the same records through loadWelcome, so a copy is always rebuilt from
// what's on file at that moment.

const CHILD_PHOTOS = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STAFF_PHOTOS = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const PREVIEW_SECONDS = 60 * 60;

export const onboardingNotReady = (m: string | undefined) => /family_onboarding|show_in_family_emails|onboarding_email_id/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");
/** The parts added by 0142 (room teams, the personal line) aren't there yet. */
export const onboarding0142Missing = (m: string | undefined) => /family_email_room_staff|family_email_settings|family_email_phones_set|personal_note|p_personal_note|p_options|family_email_room_staff_set/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

/** One person's copy of a welcome, as delivered (or tried). */
export type WelcomeCopyRecord = { id: string; email: string; name: string | null; status: "sending" | "sent" | "failed" | string; sentAt: string | null; error: string | null; claimedAt: string | null; createdAt: string };

export type OnboardingEmailRow = {
  id: string; step: OnboardingStep; status: string; childIds: string[];
  approvedAt: string | null; sentAt: string | null;
  /** Scheduled send (0154): when it goes and who approved it. Null when not scheduled. */
  scheduledFor: string | null; scheduledBy: string | null;
  /** Why a scheduled welcome was held back instead of sent (0154). Cleared when the draft is saved again. */
  holdReason: string | null; heldAt: string | null;
  /** The address whose copy carried a personal sign-in code (the code itself is never stored). */
  codeRecipient: string | null;
  /** Deliveries so far, newest first. A failed one can be tried again. */
  copies: WelcomeCopyRecord[];
  recipients: Array<{ key: string; name: string; email: string; childIds: string[]; billing: boolean }>;
  sectionsOff: string[]; visits: Record<string, Visit[]>; includeFees: boolean; version: number; updatedAt: string;
  note: string; options: DraftOptions;
};

/** Where the stored "Welcome to Beach Kids (design)" template stands against the built-in wording. */
export type WelcomeTemplateState =
  /** The built-in wording (or the first version, untouched): nothing to offer. */
  | "current"
  /** Someone has edited the stored template: theirs is used, and the updated wording is offered, never forced. */
  | "customised";

export type WelcomePrepareData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "no_family"; childName: string | null }
  | { state: "error"; message: string }
  | {
      state: "ready";
      /** Which email this is: the welcome, or an updated settling visits email (0147). */
      step: OnboardingStep;
      today: string;
      family: { id: string; name: string; email: string | null };
      billing: FamilyBilling;
      centre: Centre;
      /** Every active staff member with a room (only those ticked for family emails can be shown). */
      children: FamilyChild[];
      details: Record<string, ChildDetails>;
      contacts: ContactIn[];
      teachers: Teacher[];
      rooms: Room[];
      team: RoomTeam;
      /** False until 0142: room teams and the personal line can't be saved yet. */
      extrasReady: boolean;
      template: Design;
      templateState: WelcomeTemplateState;
      /** The built-in wording, for "Preview updated welcome" when the stored one has been edited. */
      updatedTemplate: { design: Design; subject: string; previewText: string } | null;
      subject: string;
      previewText: string;
      logoUrl: string;
      centreName: string;
      meName: string;
      emails: OnboardingEmailRow[];
      editing: OnboardingEmailRow | null;
      /** An approved or sent welcome being looked at (it can't be edited). */
      viewing: OnboardingEmailRow | null;
      /** The copies as stored for the welcome being looked at, by delivery id (a sign-in code shows as dots). */
      stored: Record<string, { subject: string; previewText: string; design: Design }>;
      /** Where a test may go: Earlydesk account addresses, yours first. */
      testAddresses: string[];
      /** False until 0143: approving and sending aren't available yet. */
      sendReady: boolean;
      /** Approve & schedule (0154). */
      scheduleReady: boolean;
      /** Recipient addresses (keys) whose person has a sign-in code on file (0145). Admin logins only; never the code. */
      codesOnFile: string[];
      /** Ticked children when a child profile opened this. */
      fromChildId: string | null;
      /** Settling-in Plans (0146) for this family's children: what the email shows, and what the editor works on. Null before 0146. */
      settling: Record<string, ChildSettling> | null;
      plans: Record<string, SettlingPlan>;
      planContext: Record<string, PlanContext>;
    };

const toRow = (e: any, kids: Array<{ onboarding_email_id: string; child_id: string; active: boolean }>, messages: any[] = []): OnboardingEmailRow => ({
  id: e.id, step: e.step, status: e.status, childIds: kids.filter((k) => k.onboarding_email_id === e.id && (k.active || e.status === "sent")).map((k) => k.child_id),
  approvedAt: e.approved_at ?? null, sentAt: e.sent_at ?? null, codeRecipient: typeof e.code_recipient === "string" ? e.code_recipient : null,
  scheduledFor: e.scheduled_for ?? null, scheduledBy: e.scheduled_by ?? null, holdReason: typeof e.hold_reason === "string" ? e.hold_reason : null, heldAt: e.held_at ?? null,
  copies: messages
    .filter((m) => m.onboarding_email_id === e.id)
    .map((m) => ({ id: m.id, email: m.recipient_email, name: m.recipient_name ?? null, status: m.status, sentAt: m.sent_at ?? null, error: m.error_message ?? null, claimedAt: m.send_claimed_at ?? null, createdAt: m.created_at }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
  recipients: Array.isArray(e.recipients) ? e.recipients : [], sectionsOff: Array.isArray(e.sections_off) ? e.sections_off : [],
  visits: Object.fromEntries(Object.entries(e.settling && typeof e.settling === "object" ? (e.settling as Record<string, unknown>) : {}).map(([k, v]) => [k, normVisits(v)])),
  includeFees: e.include_fees !== false, version: e.version, updatedAt: e.updated_at,
  note: typeof e.personal_note === "string" ? e.personal_note : "", options: normOptions(e.options),
});

const sameDesign = (a: Design, b: Design) => JSON.stringify(a) === JSON.stringify(b);

export type WelcomeLoadInput = { familyId?: string | null; childId?: string | null; emailId?: string | null; /** "settling_update" for an updated settling visits email (0147); the welcome otherwise. A saved email keeps its own. */ step?: OnboardingStep };
/** Where each photo is kept, for making email-ready copies when a welcome is sent. Server only: never passed to a page. */
export type WelcomePhotoPaths = { children: Record<string, string | null>; teachers: Record<string, string | null> };

export async function getWelcomePrepare(input: WelcomeLoadInput): Promise<WelcomePrepareData> {
  return (await loadWelcome(input)).data;
}

/**
 * Children's photos stay OUT of welcome emails for now. A picture in an email
 * has to sit at a web address anyone holding the link can open, which is a
 * different thing from the private storage children's photos live in. Staff
 * ticked "show in family emails" are the only photos copied. Turning this on
 * is the centre owner's decision, not a default.
 */
const CHILD_PHOTOS_IN_WELCOME: boolean = false;

/**
 * Everything for one family's welcome, fresh from the records. `photos`:
 * "links" (short-lived links for a preview or a test) or "none" (sending
 * makes its own email-ready copies from `photoPaths`).
 */
/** `today`: build the copies as they'll read on that New Zealand date (a scheduled welcome's delivery day).
 * `system`: the scheduler releasing an approved welcome, with nobody signed in (server only; its own client). */
export type WelcomeLoadOptions = { photos?: "links" | "none"; linkSeconds?: number; today?: string; system?: { db: any } };
export async function loadWelcome(input: WelcomeLoadInput, opts: WelcomeLoadOptions = {}): Promise<{ data: WelcomePrepareData; photoPaths: WelcomePhotoPaths }> {
  const photoPaths: WelcomePhotoPaths = { children: {}, teachers: {} };
  return { data: await load(input, opts, photoPaths), photoPaths };
}

async function load(input: WelcomeLoadInput, opts: WelcomeLoadOptions, photoPaths: WelcomePhotoPaths): Promise<WelcomePrepareData> {
  if (!opts.system && !(await isManagementLogin())) return { state: "not_authorised" };
  const db = opts.system?.db ?? (createClient() as any);
  const today = opts.today && /^\d{4}-\d{2}-\d{2}$/.test(opts.today) ? opts.today : nzTodayDateString();
  let familyId = input.familyId ?? null;
  if (input.emailId) {
    const { data, error } = await db.from("family_onboarding_emails").select("bill_payer_id").eq("id", input.emailId).maybeSingle();
    if (error) return onboardingNotReady(error.message) ? { state: "needs_update" } : { state: "error", message: error.message };
    familyId = data?.bill_payer_id ?? familyId;
  }
  if (!familyId && input.childId) {
    const { data } = await db.from("children").select("full_name, bill_payer_id").eq("id", input.childId).maybeSingle();
    if (!data?.bill_payer_id) return { state: "no_family", childName: data?.full_name ?? null };
    familyId = data.bill_payer_id;
  }
  if (!familyId) return { state: "no_family", childName: null };

  const [family, prefs, kidsRes, emailsRes, roomsRes, me, settings] = await Promise.all([
    db.from("bill_payers").select("*").eq("id", familyId).maybeSingle(),
    db.from("family_billing_preferences").select("*").eq("bill_payer_id", familyId).maybeSingle(),
    db.from("children").select("id, full_name, preferred_name, status, start_date, room_id, photo_storage_path, date_of_birth, age_years, age_months, age_as_of, hourly_rate, special_weekly_override").eq("bill_payer_id", familyId).is("archived_at", null).order("start_date", { ascending: true }),
    // Every column, so the page works before and after 0142 adds the personal line and options.
    db.from("family_onboarding_emails").select("*").eq("bill_payer_id", familyId).neq("status", "cancelled").order("created_at", { ascending: false }),
    db.from("roster_rooms").select("id, name, color"),
    opts.system ? Promise.resolve(null) : getCurrentProfile(),
    getBillingSettings(db),
  ]);
  if (emailsRes.error) return onboardingNotReady(emailsRes.error.message) ? { state: "needs_update" } : { state: "error", message: emailsRes.error.message };
  if (!family.data) return { state: "no_family", childName: null };
  const kids = (kidsRes.data ?? []) as any[];
  const ids = kids.map((k) => k.id);
  const emailIds = ((emailsRes.data ?? []) as any[]).map((e) => e.id);
  const [linkRes, contactsRes, restrictionsRes, staffRes, permRes, waiverRes, teamRes, phonesRes, copiesRes] = await Promise.all([
    emailIds.length ? db.from("family_onboarding_email_children").select("onboarding_email_id, child_id, active").in("onboarding_email_id", emailIds) : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_contacts").select("id, child_id, person_id, full_name, email, is_parent_guardian, forbidden_access, can_pick_up, conditional_access, is_primary_caregiver").in("child_id", ids) : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_access_restrictions").select("child_id, contact_id, covers_information, archived_at, ends_on").in("child_id", ids).is("archived_at", null) : Promise.resolve({ data: [] }),
    db.from("staff").select("id, full_name, room_id, photo_storage_path, status, show_in_family_emails").eq("status", "active").not("room_id", "is", null),
    ids.length ? db.from("child_permissions_current").select("child_id, purpose, decision").in("child_id", ids).eq("purpose", "image_family_app") : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_fee_waivers").select("child_id, week_start, kind, revoked_at").in("child_id", ids).is("revoked_at", null).eq("kind", "full") : Promise.resolve({ data: [] }),
    db.from("family_email_room_staff").select("room_id, staff_id, position").order("position", { ascending: true }),
    db.from("family_email_settings").select("phones").maybeSingle(),
    emailIds.length ? db.from("email_messages").select("id, onboarding_email_id, recipient_email, recipient_name, status, sent_at, error_message, send_claimed_at, created_at").in("onboarding_email_id", emailIds) : Promise.resolve({ data: [] }),
  ]);
  if (staffRes.error && onboardingNotReady(staffRes.error.message)) return { state: "needs_update" };
  const links = (linkRes.data ?? []) as Array<{ onboarding_email_id: string; child_id: string; active: boolean }>;
  const emails = ((emailsRes.data ?? []) as any[]).map((e) => toRow(e, links, (copiesRes.data ?? []) as any[]));
  // A saved email is always opened as what it is.
  const step: OnboardingStep = (input.emailId ? emails.find((x) => x.id === input.emailId)?.step : null) ?? (input.step === "settling_update" ? "settling_update" : "enrolment_confirmed");
  const isUpdate = step === "settling_update";
  // The welcome a child is in; for an update, the unsent update they're in (a sent one frees them for the next).
  const welcomeOf = (childId: string) => {
    const e = emails.find((x) => x.step === step && x.childIds.includes(childId) && (!isUpdate || (x.status !== "sent" && x.status !== "cancelled")));
    return e ? { id: e.id, status: e.status } : null;
  };
  const rooms = new Map<string, Room>(((roomsRes.data ?? []) as any[]).map((r) => [r.id, { id: r.id, name: r.name, color: r.color }]));

  // Fees: the shared calculation, for a usual week from each child's start date.
  const activeCount = kids.filter((k) => k.status === "active").length;
  const feeKids = kids.filter((k) => k.status === "active" && k.start_date);
  const weeks = Array.from(new Set(feeKids.map((k) => mondayOf(k.start_date))));
  const feeByChild = new Map<string, { calc: ReturnType<typeof calculateFee> | null; recorded: boolean; booking: any }>();
  for (const week of weeks) {
    const infos: FeeChildInfo[] = feeKids.filter((k) => mondayOf(k.start_date) === week).map((k) => ({
      id: k.id, start_date: k.start_date, date_of_birth: k.date_of_birth, age_years: k.age_years, age_months: k.age_months, age_as_of: k.age_as_of,
      sibling_discount_eligible: activeCount > 1, special_weekly_override: k.special_weekly_override, hourly_rate: k.hourly_rate,
    }));
    const inputs = await loadFeeInputs(infos, week, db);
    for (const info of infos) {
      const ci = inputs.byChild.get(info.id);
      if (!ci) continue;
      // The booking in effect on the start date itself (it may begin mid-week).
      const booking = inEffect(ci.bookings, info.start_date!) ?? ci.booking;
      feeByChild.set(info.id, { calc: booking ? calculateFee(ci.agreement, booking, ci.ctx, "usual") : null, recorded: ci.agreements.some((a) => a.id !== null), booking });
    }
  }
  const waivers = (waiverRes.data ?? []) as Array<{ child_id: string; week_start: string }>;
  const granted = new Set(((permRes.data ?? []) as any[]).filter((p) => p.decision === "granted").map((p) => p.child_id));

  const sign = async (bucket: string, path: string | null) => {
    if (!path || opts.photos === "none") return null;
    const { data } = await db.storage.from(bucket).createSignedUrl(path, opts.linkSeconds ?? PREVIEW_SECONDS);
    return typeof data?.signedUrl === "string" && /^https:\/\//.test(data.signedUrl) ? data.signedUrl : null;
  };

  const details: Record<string, ChildDetails> = {};
  for (const k of kids) {
    const fee = feeByChild.get(k.id);
    const b = fee?.booking ?? null;
    details[k.id] = {
      id: k.id,
      name: firstName(k.full_name, k.preferred_name),
      startDate: k.start_date,
      room: k.room_id ? rooms.get(k.room_id) ?? null : null,
      booking: b ? { times: b.times, tbc: Boolean(b.tbc) } : null,
      photo: CHILD_PHOTOS_IN_WELCOME && granted.has(k.id) ? await sign(CHILD_PHOTOS, k.photo_storage_path) : null,
      fee: childFeeFrom({
        calc: fee?.calc ?? null,
        agreementRecorded: fee?.recorded ?? false,
        startDate: k.start_date,
        fullWaiverWeeks: waivers.filter((w) => w.child_id === k.id && k.start_date && w.week_start >= mondayOf(k.start_date) && w.week_start <= addDays(mondayOf(k.start_date), 84)).map((w) => w.week_start),
      }),
    };
  }

  // Only a child whose family has agreed to images being shared with whānau could have a photo path to copy, and not even then for now (see CHILD_PHOTOS_IN_WELCOME).
  for (const k of kids) photoPaths.children[k.id] = CHILD_PHOTOS_IN_WELCOME && granted.has(k.id) ? k.photo_storage_path ?? null : null;

  const restricted = new Set(
    ((restrictionsRes.data ?? []) as any[]).filter((r) => r.covers_information && r.contact_id && (!r.ends_on || r.ends_on >= today)).map((r) => `${r.child_id}:${r.contact_id}`)
  );
  const contacts: ContactIn[] = ((contactsRes.data ?? []) as any[]).map((c) => ({
    childId: c.child_id, personId: c.person_id ?? null, fullName: c.full_name, email: c.email, isParentGuardian: Boolean(c.is_parent_guardian), forbiddenAccess: Boolean(c.forbidden_access), restricted: restricted.has(`${c.child_id}:${c.id}`),
    canPickUp: Boolean(c.can_pick_up), conditionalAccess: Boolean(c.conditional_access), primaryCaregiver: Boolean(c.is_primary_caregiver),
  }));

  // Staff: active, with a room. Only the rooms of this family's children need photo links.
  const childRooms = new Set(kids.map((k) => k.room_id).filter(Boolean));
  const teachers: Teacher[] = [];
  for (const s of ((staffRes.data ?? []) as any[]).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)))) {
    if (!s.room_id) continue;
    const shown = s.show_in_family_emails === true;
    photoPaths.teachers[s.id] = shown ? s.photo_storage_path ?? null : null;
    teachers.push({
      id: s.id, roomId: s.room_id, name: String(s.full_name).replace(/\s*\(.*?\)\s*/g, " ").trim(), shown, hasPhoto: Boolean(s.photo_storage_path),
      photo: shown && childRooms.has(s.room_id) ? await sign(STAFF_PHOTOS, s.photo_storage_path) : null,
    });
  }
  // The people chosen for each room, in order (0142). Before that update: everyone ticked, by name.
  const team: RoomTeam = {};
  for (const r of ((teamRes.data ?? []) as Array<{ room_id: string; staff_id: string }>)) (team[r.room_id] ??= []).push(r.staff_id);
  const extrasReady = !teamRes.error;

  // The stored template wins over the built-in wording. One that's still
  // exactly the first version (0141) hasn't been touched, so the current
  // wording is used straight away; an edited one is kept and the update offered.
  const { data: tpl } = await db.from("email_templates").select("subject, preview_text, design").eq("key", WELCOME_TEMPLATE_KEY).maybeSingle();
  const builtin = normalizeDesign(isUpdate ? settlingUpdateDesign() : welcomeDesign());
  // The update email is built in (0147); only the welcome has an editable template.
  const stored = !isUpdate && tpl?.design ? normalizeDesign(tpl.design) : null;
  const untouched = !stored || sameDesign(stored, builtin) || sameDesign(stored, normalizeDesign(welcomeDesignV1())) || sameDesign(stored, normalizeDesign(welcomeDesignBeforeHandbook()));
  // An edited template from before the handbook section keeps its own handbook wording, as the section's fallback.
  const template = untouched ? builtin : withHandbookSection(stored!);
  const firstVersion = Boolean(stored && !sameDesign(stored, builtin) && untouched);
  // An approved or sent welcome is looked at, not edited: its copies as they were stored.
  const viewing = input.emailId ? emails.find((e) => e.id === input.emailId && e.status !== "draft") ?? null : null;
  const storedCopies: Record<string, { subject: string; previewText: string; design: Design }> = {};
  if (viewing?.copies.length) {
    const { data: rows } = await db.from("email_messages").select("id, subject, preview_text, design").in("id", viewing.copies.map((c) => c.id));
    for (const r of ((rows ?? []) as any[])) if (r.design) storedCopies[r.id] = { subject: r.subject ?? "", previewText: r.preview_text ?? "", design: normalizeDesign(r.design) };
  }
  // Sending needs database update 0143 (approval and delivery records).
  const probe = await db.from("family_onboarding_emails").select("approved_at").limit(1);
  const sendReady = !probe.error;
  // Scheduling a welcome needs 0154.
  const probe154 = await db.from("family_onboarding_emails").select("scheduled_for").limit(1);
  const scheduleReady = sendReady && !probe154.error;
  // Which recipients have a sign-in code on file (admins only, 0145). Only whether there is one: the code itself is read when sending.
  let codesOnFile: string[] = [];
  if (!opts.system && (await canManageSignInCodes().catch(() => false))) {
    const st = await db.rpc("sign_in_code_status");
    if (!st.error) {
      const withCode = new Set(((st.data ?? []) as any[]).map((r) => r.person_id));
      const keys = Array.from(new Set(contacts.map((c) => (c.email ?? "").trim().toLowerCase()).filter(Boolean)));
      codesOnFile = keys.filter((k) => { const p = codePersonFor(k, kids.map((x) => x.id), contacts); return Boolean(p && withCode.has(p)); });
    }
  }
  const testAddresses = opts.system ? [] : await getAuthorisedTestAddresses().catch(() => [] as string[]);
  // Settling-in Plans (0146): the visits the email shows come from here once a child has any.
  const plansRes = await getSettlingPlans(kids.map((k) => k.id), { system: opts.system, today }).catch(() => null);
  const plans = plansRes?.state === "ready" ? plansRes.plans : {};
  const settling: Record<string, ChildSettling> | null = plansRes?.state === "ready"
    ? Object.fromEntries(Object.entries(plans).map(([id, pl]) => [id, { free: pl.free, fromPlan: pl.visits.length > 0, visits: familyVisits(pl.visits, today).map((v) => ({ date: v.date, start: v.start, end: v.end, ...(v.parentNote.trim() ? { note: v.parentNote.trim() } : {}) })) }]))
    : null;
  const bp = family.data as any;
  const p = prefs.data ? preferencesFromRow(prefs.data) : null;
  const method = (p?.paymentMethod ?? (bp.pays_by_automatic_payment ? "automatic_payment" : "bank_transfer")) as FamilyBilling["method"];

  return {
    state: "ready",
    step,
    today,
    family: { id: bp.id, name: bp.full_name ?? "Family", email: bp.email ?? null },
    billing: { reference: bankReferenceOf(bp), method: ["bank_transfer", "automatic_payment", "card", "other"].includes(method) ? method : "other", invoiceEmails: (p?.invoiceEmails ?? "every_invoice") !== "none", frequency: (p?.paymentFrequency as FamilyBilling["frequency"]) ?? null },
    centre: { name: CENTRE_NAME, phone: settings.phone || null, email: settings.email, address: settings.address, phones: normWelcomePhones(phonesRes.data?.phones), handbookUrl: isUpdate ? "" : await handbookUrlValue() },
    children: kids.map((k) => ({ id: k.id, fullName: k.full_name, preferredName: k.preferred_name, status: k.status, startDate: k.start_date, roomId: k.room_id, welcome: welcomeOf(k.id) })),
    details,
    contacts,
    teachers,
    rooms: Array.from(rooms.values()),
    team,
    extrasReady,
    template,
    templateState: untouched ? "current" : "customised",
    updatedTemplate: untouched ? null : { design: builtin, subject: WELCOME_SUBJECT, previewText: WELCOME_PREVIEW },
    subject: isUpdate ? SETTLING_UPDATE_SUBJECT : tpl?.subject ?? WELCOME_SUBJECT,
    previewText: isUpdate ? SETTLING_UPDATE_PREVIEW : firstVersion && tpl?.preview_text === WELCOME_PREVIEW_V1 ? WELCOME_PREVIEW : tpl?.preview_text ?? WELCOME_PREVIEW,
    logoUrl: emailLogoUrl(),
    centreName: CENTRE_NAME,
    meName: (me as { full_name?: string | null } | null)?.full_name ?? "",
    emails,
    editing: input.emailId ? emails.find((e) => e.id === input.emailId && e.status === "draft") ?? null : null,
    viewing,
    stored: storedCopies,
    testAddresses,
    sendReady,
    scheduleReady,
    codesOnFile,
    fromChildId: input.childId ?? null,
    settling,
    plans,
    planContext: plansRes?.state === "ready" ? plansRes.context : {},
  };
}

/** A child's welcome email, if one has been started (for the child profile and family account). */
export async function welcomeStatusFor(input: { childId?: string; familyId?: string }): Promise<{ id: string; status: string; sentAt: string | null; scheduledFor?: string | null; held?: boolean } | null> {
  if (!(await isManagementLogin())) return null;
  const db = createClient() as any;
  let ids: string[] = [];
  if (input.childId) {
    const { data, error } = await db.from("family_onboarding_email_children").select("onboarding_email_id, active").eq("child_id", input.childId).eq("step", "enrolment_confirmed");
    if (error) return null;
    ids = ((data ?? []) as any[]).map((r) => r.onboarding_email_id);
  }
  let q = db.from("family_onboarding_emails").select("*").eq("step", "enrolment_confirmed").neq("status", "cancelled").order("created_at", { ascending: false }).limit(1);
  if (input.childId) { if (!ids.length) return null; q = q.in("id", ids); }
  else if (input.familyId) q = q.eq("bill_payer_id", input.familyId);
  else return null;
  const { data, error } = await q;
  const e = error ? null : ((data ?? []) as any[])[0];
  return e ? { id: e.id, status: e.status, sentAt: e.sent_at ?? null, scheduledFor: e.status === "scheduled" ? e.scheduled_for ?? null : null, held: e.status === "draft" && Boolean(e.hold_reason) } : null;
}
