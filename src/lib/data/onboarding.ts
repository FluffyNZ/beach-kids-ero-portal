import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { loadFeeInputs, type FeeChildInfo } from "@/lib/data/fee-agreements";
import { calculateFee, inEffect } from "@/lib/fees/agreement";
import { normalizeDesign, type Design } from "@/lib/email-design/model";
import { WELCOME_PREVIEW, WELCOME_SUBJECT, WELCOME_TEMPLATE_KEY, welcomeDesign } from "@/lib/email-design/presets";
import { emailLogoUrl } from "@/lib/email/template-email";
import { CENTRE_NAME } from "@/lib/stock/format";
import { nzTodayDateString } from "@/lib/utils";
import {
  addDays,
  childFeeFrom,
  firstName,
  mondayOf,
  type ChildDetails,
  type ContactIn,
  type FamilyChild,
  type OnboardingStep,
  type Room,
  type Teacher,
} from "@/lib/onboarding/welcome";

// Family onboarding emails (0141): everything the welcome email's prepare
// screen needs for one family account. Management logins only. Photos are
// short-lived links for the preview; nothing is sent from here.

const CHILD_PHOTOS = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STAFF_PHOTOS = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const PREVIEW_SECONDS = 60 * 60;

export const onboardingNotReady = (m: string | undefined) => /family_onboarding|show_in_family_emails|onboarding_email_id/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export type OnboardingEmailRow = { id: string; step: OnboardingStep; status: string; childIds: string[]; recipients: Array<{ key: string; name: string; email: string; childIds: string[]; billing: boolean }>; sectionsOff: string[]; settling: Record<string, string[]>; includeFees: boolean; version: number; updatedAt: string };

export type WelcomePrepareData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "no_family"; childName: string | null }
  | { state: "error"; message: string }
  | {
      state: "ready";
      today: string;
      family: { id: string; name: string; email: string | null; reference: string | null; arrangement: string | null };
      children: FamilyChild[];
      details: Record<string, ChildDetails>;
      contacts: ContactIn[];
      teachers: Teacher[];
      template: Design;
      subject: string;
      previewText: string;
      logoUrl: string;
      centreName: string;
      meName: string;
      emails: OnboardingEmailRow[];
      editing: OnboardingEmailRow | null;
      /** Ticked children when a child profile opened this. */
      fromChildId: string | null;
    };

function arrangementText(p: { payment_method?: string | null; payment_frequency?: string | null } | null): string | null {
  if (!p) return null;
  const method = p.payment_method === "automatic_payment" ? "Automatic payment" : p.payment_method === "card" ? "Card" : p.payment_method === "bank_transfer" ? "Bank transfer" : null;
  const freq = p.payment_frequency === "weekly" ? "weekly" : p.payment_frequency === "fortnightly" ? "fortnightly" : p.payment_frequency === "monthly" ? "monthly" : null;
  return method ? `${method}${freq ? `, ${freq}` : ""}` : null;
}

const toRow = (e: any, kids: Array<{ onboarding_email_id: string; child_id: string; active: boolean }>): OnboardingEmailRow => ({
  id: e.id, step: e.step, status: e.status, childIds: kids.filter((k) => k.onboarding_email_id === e.id && (k.active || e.status === "sent")).map((k) => k.child_id),
  recipients: Array.isArray(e.recipients) ? e.recipients : [], sectionsOff: Array.isArray(e.sections_off) ? e.sections_off : [], settling: e.settling && typeof e.settling === "object" ? e.settling : {},
  includeFees: e.include_fees !== false, version: e.version, updatedAt: e.updated_at,
});

export async function getWelcomePrepare(input: { familyId?: string | null; childId?: string | null; emailId?: string | null }): Promise<WelcomePrepareData> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const db = createClient() as any;
  const today = nzTodayDateString();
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

  const [family, prefs, kidsRes, emailsRes, roomsRes, me] = await Promise.all([
    db.from("bill_payers").select("id, full_name, email, payment_reference").eq("id", familyId).maybeSingle(),
    db.from("family_billing_preferences").select("payment_method, payment_frequency").eq("bill_payer_id", familyId).maybeSingle(),
    db.from("children").select("id, full_name, preferred_name, status, start_date, room_id, photo_storage_path, date_of_birth, age_years, age_months, age_as_of, hourly_rate, special_weekly_override").eq("bill_payer_id", familyId).is("archived_at", null).order("start_date", { ascending: true }),
    db.from("family_onboarding_emails").select("id, step, status, recipients, sections_off, settling, include_fees, version, updated_at").eq("bill_payer_id", familyId).neq("status", "cancelled").order("created_at", { ascending: false }),
    db.from("roster_rooms").select("id, name, color"),
    getCurrentProfile(),
  ]);
  if (emailsRes.error) return onboardingNotReady(emailsRes.error.message) ? { state: "needs_update" } : { state: "error", message: emailsRes.error.message };
  if (!family.data) return { state: "no_family", childName: null };
  const kids = (kidsRes.data ?? []) as any[];
  const ids = kids.map((k) => k.id);
  const emailIds = ((emailsRes.data ?? []) as any[]).map((e) => e.id);
  const [linkRes, contactsRes, restrictionsRes, staffRes, permRes, waiverRes] = await Promise.all([
    emailIds.length ? db.from("family_onboarding_email_children").select("onboarding_email_id, child_id, active").in("onboarding_email_id", emailIds) : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_contacts").select("id, child_id, full_name, email, is_parent_guardian, forbidden_access").in("child_id", ids) : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_access_restrictions").select("child_id, contact_id, covers_information, archived_at, ends_on").in("child_id", ids).is("archived_at", null) : Promise.resolve({ data: [] }),
    db.from("staff").select("id, full_name, role, room_id, photo_storage_path, status, show_in_family_emails").eq("status", "active").eq("show_in_family_emails", true),
    ids.length ? db.from("child_permissions_current").select("child_id, purpose, decision").in("child_id", ids).eq("purpose", "image_family_app") : Promise.resolve({ data: [] }),
    ids.length ? db.from("child_fee_waivers").select("child_id, week_start, kind, revoked_at").in("child_id", ids).is("revoked_at", null).eq("kind", "full") : Promise.resolve({ data: [] }),
  ]);
  if (staffRes.error && onboardingNotReady(staffRes.error.message)) return { state: "needs_update" };
  const links = (linkRes.data ?? []) as Array<{ onboarding_email_id: string; child_id: string; active: boolean }>;
  const emails = ((emailsRes.data ?? []) as any[]).map((e) => toRow(e, links));
  const welcomeOf = (childId: string) => {
    const e = emails.find((x) => x.step === "enrolment_confirmed" && x.childIds.includes(childId));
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
    if (!path) return null;
    const { data } = await db.storage.from(bucket).createSignedUrl(path, PREVIEW_SECONDS);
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
      photo: granted.has(k.id) ? await sign(CHILD_PHOTOS, k.photo_storage_path) : null,
      fee: childFeeFrom({
        calc: fee?.calc ?? null,
        agreementRecorded: fee?.recorded ?? false,
        startDate: k.start_date,
        fullWaiverWeeks: waivers.filter((w) => w.child_id === k.id && k.start_date && w.week_start >= mondayOf(k.start_date) && w.week_start <= addDays(mondayOf(k.start_date), 84)).map((w) => w.week_start),
      }),
    };
  }

  const restricted = new Set(
    ((restrictionsRes.data ?? []) as any[]).filter((r) => r.covers_information && r.contact_id && (!r.ends_on || r.ends_on >= today)).map((r) => `${r.child_id}:${r.contact_id}`)
  );
  const contacts: ContactIn[] = ((contactsRes.data ?? []) as any[]).map((c) => ({
    childId: c.child_id, fullName: c.full_name, email: c.email, isParentGuardian: Boolean(c.is_parent_guardian), forbiddenAccess: Boolean(c.forbidden_access), restricted: restricted.has(`${c.child_id}:${c.id}`),
  }));

  const teachers: Teacher[] = [];
  for (const s of ((staffRes.data ?? []) as any[]).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)))) {
    if (!s.room_id) continue;
    teachers.push({ roomId: s.room_id, name: String(s.full_name).replace(/\s*\(.*?\)\s*/g, " ").trim(), role: s.role ?? "", photo: await sign(STAFF_PHOTOS, s.photo_storage_path) });
  }

  const { data: tpl } = await db.from("email_templates").select("subject, preview_text, design").eq("key", WELCOME_TEMPLATE_KEY).maybeSingle();
  const template = normalizeDesign(tpl?.design ?? welcomeDesign());

  return {
    state: "ready",
    today,
    family: { id: family.data.id, name: family.data.full_name ?? "Family", email: family.data.email ?? null, reference: family.data.payment_reference ?? null, arrangement: arrangementText(prefs.data ?? null) },
    children: kids.map((k) => ({ id: k.id, fullName: k.full_name, preferredName: k.preferred_name, status: k.status, startDate: k.start_date, roomId: k.room_id, welcome: welcomeOf(k.id) })),
    details,
    contacts,
    teachers,
    template,
    subject: tpl?.subject ?? WELCOME_SUBJECT,
    previewText: tpl?.preview_text ?? WELCOME_PREVIEW,
    logoUrl: emailLogoUrl(),
    centreName: CENTRE_NAME,
    meName: (me as { full_name?: string | null } | null)?.full_name ?? "",
    emails,
    editing: input.emailId ? emails.find((e) => e.id === input.emailId && e.status === "draft") ?? null : null,
    fromChildId: input.childId ?? null,
  };
}
