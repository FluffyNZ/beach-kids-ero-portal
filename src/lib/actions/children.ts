"use server";

import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";
import { revalidatePath } from "next/cache";
import { matchFamilyAccount } from "@/lib/children/siblings";
import { validateBookingFields } from "@/lib/booking-times";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import type { ChildStatus } from "@/lib/supabase/database.types";
import { feeEffectOfDob } from "@/lib/children/records";
import { isEceEligible } from "@/lib/constants";

const PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const ALLOWED_PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

function safePhotoPath(childId: string, file: File) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${childId}/${randomUUID()}-${safeName}`;
}

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Finds a bill payer by exact name, or creates one — so typing an
 * existing name (e.g. because two children share a parent) links to the
 * same real person instead of creating a duplicate. Returns null for a
 * blank name so "no bill payer yet" stays possible. */
async function findOrCreateBillPayer(
  name: string | null | undefined,
  /** Picked from the child's contacts: their email and phone are carried across. */
  contact: { email: string | null; phone: string | null } | null = null
): Promise<string | null> {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return null;

  const supabase = createClient();
  const userId = await currentUserId();

  // The same account even if the capitals or spacing differ — a near-miss
  // used to create a second account and quietly split up siblings.
  const { data: accounts } = await supabase.from("bill_payers").select("id, full_name, email, phone");
  const existing = matchFamilyAccount(trimmed, (accounts ?? []) as Array<{ id: string; full_name: string; email: string | null; phone: string | null }>);
  if (existing) {
    // Fill in details the account is missing — never overwrite ones it has.
    const fill: Record<string, string> = {};
    if (contact?.email && !(existing as any).email) fill.email = contact.email;
    if (contact?.phone && !(existing as any).phone) fill.phone = contact.phone;
    if (Object.keys(fill).length) await (supabase.from("bill_payers") as any).update(fill).eq("id", existing.id);
    return existing.id;
  }

  const { data: created, error } = await supabase
    .from("bill_payers")
    .insert({ full_name: trimmed, created_by: userId, email: contact?.email ?? null, phone: contact?.phone ?? null } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !created) {
    throw new Error(`Could not save the bill payer: ${error?.message ?? "unknown error"}`);
  }
  return created.id;
}

export type CreateChildResult = { success: true; childId: string } | { success: false; error: string };

export async function createChild(formData: FormData): Promise<CreateChildResult> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  if (!fullName) {
    return { success: false, error: "Enter the child's name." };
  }

  const ageYearsRaw = String(formData.get("age_years") ?? "").trim();
  const ageMonthsRaw = String(formData.get("age_months") ?? "").trim();
  const roomId = (String(formData.get("room_id") ?? "").trim() || null) as string | null;
  const billPayerName = String(formData.get("bill_payer_name") ?? "").trim();
  const specialOverrideRaw = String(formData.get("special_weekly_override") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim() || null;

  const ageYears = ageYearsRaw !== "" ? Number(ageYearsRaw) : null;

  try {
    const billPayerId = await findOrCreateBillPayer(billPayerName);
    const supabase = createClient();
    const userId = await currentUserId();

    const { data: childRow, error } = await supabase
      .from("children")
      .insert({
        full_name: fullName,
        age_years: ageYears,
        age_months: ageMonthsRaw !== "" ? Number(ageMonthsRaw) : null,
        age_as_of: ageYearsRaw !== "" || ageMonthsRaw !== "" ? new Date().toISOString().slice(0, 10) : null,
        room_id: roomId,
        bill_payer_id: billPayerId,
        status: "active",
        // 20 Hours ECE is automatic from age 3, not a manual toggle.
        twenty_hours_ece: isEceEligible(ageYears),
        special_weekly_override: specialOverrideRaw !== "" ? Number(specialOverrideRaw) : null,
        notes,
        created_by: userId,
      } as any)
      .select("id")
      .single<{ id: string }>();

    if (error || !childRow) {
      return { success: false, error: `Could not add child: ${error?.message ?? "unknown error"}` };
    }

    revalidatePath("/children");
    return { success: true, childId: childRow.id };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Something went wrong adding this child.",
    };
  }
}

export type CreateMinimalChildResult = { success: true; childId: string } | { success: false; error: string };

/** A lightweight profile for a child named on an old paper form (e.g. via
 * Accident & Illness photo import) who turns out not to be in the system at
 * all. Status defaults to "left" — a form only just being digitised
 * usually means the child has already moved on — and `notes` records how
 * the profile came to exist, so it never looks like a normal enrolment
 * record. Finds an existing exact-name match first, the same way
 * findOrCreateBillPayer does, so calling this twice for the same name never
 * creates two profiles. */
export async function createMinimalChildProfile(fullName: string): Promise<CreateMinimalChildResult> {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { success: false, error: "Enter the child's name." };
  }

  const supabase = createClient();
  const userId = await currentUserId();

  const { data: existing } = await supabase
    .from("children")
    .select("id")
    .ilike("full_name", trimmed)
    .maybeSingle();
  if (existing) {
    return { success: true, childId: existing.id };
  }

  const { data: childRow, error } = await supabase
    .from("children")
    .insert({
      full_name: trimmed,
      status: "left",
      notes: "Profile created automatically from an Accident & Illness photo import — no other details were supplied.",
      created_by: userId,
    } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !childRow) {
    return { success: false, error: `Could not create a profile: ${error?.message ?? "unknown error"}` };
  }

  revalidatePath("/children");
  revalidatePath("/records/accidents-illness");
  return { success: true, childId: childRow.id };
}

export async function updateChildDetails(
  childId: string,
  fields: {
    full_name?: string;
    gender?: string | null;
    age_years?: number | null;
    age_months?: number | null;
    date_of_birth?: string | null;
    residential_address?: string | null;
    primary_contact_email?: string | null;
    room_id?: string | null;
    room_notes?: string | null;
    bill_payer_name?: string | null;
    /** The child's contact chosen as bill payer (their details are copied across). */
    bill_payer_contact_id?: string | null;
    bill_payer_unlisted_note?: string | null;
    notes?: string | null;
    start_date?: string | null;
    leaving_date?: string | null;
    /** p213: set only after the fee effect of a birth-date change has been shown and accepted. */
    confirm_fee_change?: boolean;
  }
): Promise<void | { feeChange: { message: string } }> {
  const { bill_payer_name, bill_payer_contact_id, confirm_fee_change, ...rest } = fields;
  const supabase = createClient();

  const updates: Record<string, unknown> = { ...rest };

  // p213: the same check as the enrolment record. A birth date that moves a
  // child across their third birthday changes 20 Hours ECE, so it is shown
  // and confirmed before it is saved, whichever screen it was typed on.
  if (fields.date_of_birth !== undefined) {
    const { data: current } = await (supabase.from("children") as any).select("id, date_of_birth, age_years").eq("id", childId).maybeSingle();
    if (current && (current.date_of_birth ?? null) !== (fields.date_of_birth ?? null)) {
      const effect = feeEffectOfDob(current, fields.date_of_birth ?? null, nzTodayDateString());
      if (effect.changes && !confirm_fee_change) {
        return {
          feeChange: {
            message: effect.after
              ? "With this date of birth the child is 3 or older. Their fee goes on hold until their signed 20 Hours ECE allocation is recorded on the Fees tab (no hours are assumed)."
              : "With this date of birth the child is under 3, so 20 Hours ECE no longer applies to their fees.",
          },
        };
      }
      if (effect.changes) updates.twenty_hours_ece = effect.after;
    }
  }

  // p213: a child is never moved to another family account, and no account
  // is ever created, as a side effect of saving their details. Changing the
  // account is its own reviewed action (lib/actions/family-link.ts). The
  // name is still accepted here only to link a child who has no account yet.
  let linkByName = bill_payer_name !== undefined;
  if (linkByName) {
    const { data: now } = await (supabase.from("children") as any).select("bill_payer_id").eq("id", childId).maybeSingle();
    if (now?.bill_payer_id) linkByName = false;
  }

  if (linkByName && bill_payer_name !== undefined) {
    let contact: { email: string | null; phone: string | null } | null = null;
    if (bill_payer_contact_id) {
      // Only this child's own contact, and only if the name still matches it.
      const { data: c } = await (supabase.from("child_contacts") as any)
        .select("full_name, email, phone")
        .eq("id", bill_payer_contact_id)
        .eq("child_id", childId)
        .maybeSingle();
      if (c && String(c.full_name).trim() === String(bill_payer_name ?? "").trim()) contact = { email: c.email ?? null, phone: c.phone ?? null };
    }
    updates.bill_payer_id = await findOrCreateBillPayer(bill_payer_name, contact);
    // Linking a real bill payer resolves the "not listed" flag.
    if (updates.bill_payer_id) updates.bill_payer_unlisted_note = null;
  }

  if (fields.age_years !== undefined || fields.age_months !== undefined) {
    updates.age_as_of = new Date().toISOString().slice(0, 10);
  }

  // 20 Hours ECE eligibility is derived from age, not set manually — keep
  // the stored column in sync whenever age changes so it never drifts.
  if (fields.age_years !== undefined && updates.twenty_hours_ece === undefined) {
    updates.twenty_hours_ece = isEceEligible(fields.age_years);
  }

  const { error } = await (supabase.from("children") as any).update(updates as any).eq("id", childId);
  if (error) {
    throw new Error(`Could not save: ${error.message}`);
  }
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  // start_date/leaving_date drive the Welcomes & Farewells reminders on the
  // Email page, so a change there needs to be reflected immediately.
  if (fields.start_date !== undefined || fields.leaving_date !== undefined) {
    revalidatePath("/email");
  }
}

export async function updateChildFeeSettings(
  childId: string,
  fields: {
    hourly_rate?: number | null;
    special_weekly_override?: number | null;
  }
) {
  const supabase = createClient();
  const { error } = await (supabase.from("children") as any).update(fields as any).eq("id", childId);
  if (error) {
    throw new Error(`Could not save fee settings: ${error.message}`);
  }
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/finances/fees");
}

/** Edited from two places -- the child's own profile (Health & permissions
 * tab) and the Sunblock Charts page (click a child's name) -- both calling
 * this same action against the same two columns, so neither can drift out
 * of sync with the other. */
export async function updateChildSunblockPreference(
  childId: string,
  fields: {
    uses_own_sunblock?: boolean;
    sunblock_instructions?: string | null;
  }
) {
  const supabase = createClient();
  const { error } = await (supabase.from("children") as any).update(fields as any).eq("id", childId);
  if (error) {
    throw new Error(`Could not save sunblock preference: ${error.message}`);
  }
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/children/sunblock");
}

/** Records whether this child's photo/likeness may be used in Beach Kids
 * marketing / social media posts (migration 0064) — see this child's
 * Health & permissions tab. `consent` should only ever be set after a
 * staff member has actually confirmed the position with the family; this
 * action never infers it from anything else (a photo upload, an existing
 * form, etc.). Passing `null` resets it back to "not yet confirmed". */
export async function setChildMarketingPhotoConsent(
  childId: string,
  consent: boolean | null,
  notes: string | null
) {
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("children") as any)
    .update({
      marketing_photo_consent: consent,
      marketing_photo_consent_notes: notes,
      marketing_photo_consent_updated_at: new Date().toISOString(),
      marketing_photo_consent_updated_by: userId,
    } as any)
    .eq("id", childId);
  if (error) {
    throw new Error(`Could not save marketing photo permission: ${error.message}`);
  }
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/marketing");
}

export type WinzResult = { ok: true; message: string } | { ok: false; error: string };

async function winzAllowed(): Promise<string | null> {
  const profile = await getCurrentProfile();
  if (!profile || !isManagementRole(profile.role) || ("active" in profile && (profile as any).active === false)) return "Only a manager or admin login can change a WINZ subsidy.";
  return null;
}

function winzRefresh(childId: string) {
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/finances/fees");
}

/**
 * Adds or edits a child's WINZ Childcare Subsidy. Success is only reported
 * once the database has confirmed the write and the saved row reads back
 * with the amount that was entered. Clearing every field no longer removes
 * the subsidy: that is its own reviewed action (removeChildWinzSubsidy).
 */
export async function updateChildWinzSubsidy(
  childId: string,
  fields: {
    caregiver_name?: string | null;
    weekly_cca_hours?: number | null;
    weekly_payment?: number | null;
    renewal_date?: string | null;
    notes?: string | null;
  }
): Promise<WinzResult> {
  const refused = await winzAllowed();
  if (refused) return { ok: false, error: refused };
  const pay = fields.weekly_payment;
  const hours = fields.weekly_cca_hours;
  if (pay === null || pay === undefined || !Number.isFinite(pay) || pay <= 0 || pay > 2000) return { ok: false, error: "Enter the weekly WINZ payment, more than $0. To stop a subsidy, use Remove." };
  if (hours !== null && hours !== undefined && (!Number.isFinite(hours) || hours < 0 || hours > 60)) return { ok: false, error: "Weekly hours must be between 0 and 60." };
  if (fields.renewal_date && !/^\d{4}-\d{2}-\d{2}$/.test(fields.renewal_date)) return { ok: false, error: "Check the renewal date." };
  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await (supabase.from("child_winz_subsidies") as any)
    .upsert({ child_id: childId, ...fields, weekly_payment: Math.round(pay * 100) / 100, updated_by: userId } as any, { onConflict: "child_id" })
    .select("child_id, weekly_payment");
  if (error) return { ok: false, error: "The WINZ subsidy couldn't be saved, so nothing was changed. Refresh and try again." };
  const saved = ((data ?? []) as any[])[0];
  if (!saved || Math.round(Number(saved.weekly_payment) * 100) !== Math.round(pay * 100)) return { ok: false, error: "The WINZ subsidy didn't save as entered. Refresh and check what's on file before trying again." };
  winzRefresh(childId);
  return { ok: true, message: "WINZ subsidy saved. Draft invoices aren't changed until they're reviewed in Weekly fees." };
}

/** Removes a child's WINZ subsidy. `expectedWeekly` must match what's on file, so a stale screen can't remove a newer amount. */
export async function removeChildWinzSubsidy(childId: string, expectedWeekly: number): Promise<WinzResult> {
  const refused = await winzAllowed();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: current, error: readError } = await (supabase.from("child_winz_subsidies") as any).select("child_id, weekly_payment").eq("child_id", childId).maybeSingle();
  if (readError) return { ok: false, error: "The WINZ subsidy couldn't be checked, so nothing was removed." };
  if (!current) return { ok: false, error: "There's no WINZ subsidy on file for this child." };
  if (Math.round(Number(current.weekly_payment ?? 0) * 100) !== Math.round(Number(expectedWeekly) * 100)) return { ok: false, error: "The subsidy on file has changed since you opened this. Refresh and check it before removing." };
  const { data, error } = await (supabase.from("child_winz_subsidies") as any).delete().eq("child_id", childId).select("child_id");
  if (error || ((data ?? []) as any[]).length !== 1) return { ok: false, error: "The WINZ subsidy couldn't be removed, so it's still on file. Refresh and try again." };
  winzRefresh(childId);
  return { ok: true, message: "WINZ subsidy removed. Draft invoices aren't changed until they're reviewed in Weekly fees." };
}


export async function updateChildEnrolledSchedule(
  childId: string,
  fields: {
    mon_start?: string | null;
    mon_end?: string | null;
    tue_start?: string | null;
    tue_end?: string | null;
    wed_start?: string | null;
    wed_end?: string | null;
    thu_start?: string | null;
    thu_end?: string | null;
    fri_start?: string | null;
    fri_end?: string | null;
  },
  /** Monday of the week the change applies from (fees). Defaults to this week. */
  effectiveFrom?: string | null
): Promise<{ error?: string }> {
  // Same rule as the booking form: a session needs both times and must
  // finish after it starts on the same day. Checked here too so nothing
  // else can save a session like 8:30am–2:30am.
  const problem = validateBookingFields(fields);
  if (problem) {
    return { error: problem };
  }

  const supabase = createClient();
  const userId = await currentUserId();

  const thisMonday = mondayOfDateString(nzTodayDateString());
  const from = effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) ? mondayOfDateString(effectiveFrom) : thisMonday;
  if (from > thisMonday) return { error: "Booking changes apply from this week or an earlier week, not a future one." };

  let { error } = await (supabase
    .from("child_enrolled_schedule") as any)
    .upsert({ child_id: childId, ...fields, updated_by: userId, effective_from: from } as any, { onConflict: "child_id" });
  // Before the 0089 update there's no effective_from column yet.
  if (error && /effective_from/.test(error.message)) {
    ({ error } = await (supabase.from("child_enrolled_schedule") as any).upsert({ child_id: childId, ...fields, updated_by: userId } as any, { onConflict: "child_id" }));
  }

  if (error) {
    if (/booking_effective_future/.test(error.message)) return { error: "Booking changes apply from this week or an earlier week, not a future one." };
    throw new Error(`Could not save this child's enrolled schedule: ${error.message}`);
  }

  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/children/hours");
  revalidatePath("/children/sunblock");
  revalidatePath("/roster", "layout");
  revalidatePath("/finances/fees");
  revalidatePath("/dashboard");
  return {};
}

/** Flags (or un-flags) a child's enrolled schedule as "to be confirmed" —
 * the Weekly Booked Sessions roll shows "TBC" instead of their times and
 * leaves them out of the daily booked totals while this is on, without
 * touching whatever times are already saved, so turning it back off needs
 * no re-entry. Upserts rather than requiring a schedule row to already
 * exist, since a brand-new child can be marked TBC before any hours are
 * set. */
export async function setChildScheduleTbc(childId: string, tbc: boolean) {
  const supabase = createClient();
  const userId = await currentUserId();

  const { error } = await (supabase
    .from("child_enrolled_schedule") as any)
    .upsert({ child_id: childId, tbc, updated_by: userId } as any, { onConflict: "child_id" });

  if (error) {
    throw new Error(`Could not update this child's TBC status: ${error.message}`);
  }

  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/children/hours");
  revalidatePath("/finances/fees");
  revalidatePath("/roster/attendance-roll");
}

export async function setChildStatus(childId: string, status: ChildStatus) {
  const supabase = createClient();
  await (supabase.from("children") as any).update({ status } as any).eq("id", childId);
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
}

export type UploadChildPhotoResult = { success: true } | { success: false; error: string };

/** Replaces this child's profile photo. The old file (if any) is removed
 * from storage after the new one uploads successfully, so a failed
 * upload never leaves the child without a photo. */
export async function uploadChildPhoto(childId: string, formData: FormData): Promise<UploadChildPhotoResult> {
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) {
    return { success: false, error: "Choose a photo to upload." };
  }
  if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
    return { success: false, error: "Photos must be a JPG, PNG or WEBP file." };
  }

  const supabase = createClient();

  const { data: existing } = await supabase
    .from("children")
    .select("photo_storage_path")
    .eq("id", childId)
    .maybeSingle();

  const storagePath = safePhotoPath(childId, file);
  const arrayBuffer = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage.from(PHOTO_BUCKET).upload(storagePath, arrayBuffer, {
    contentType: file.type,
    upsert: false,
  });
  if (uploadError) {
    return { success: false, error: `Upload failed: ${uploadError.message}` };
  }

  const { error: updateError } = await (supabase
    .from("children") as any)
    .update({ photo_storage_path: storagePath } as any)
    .eq("id", childId);

  if (updateError) {
    await supabase.storage.from(PHOTO_BUCKET).remove([storagePath]);
    return { success: false, error: `Could not save the photo: ${updateError.message}` };
  }

  if (existing?.photo_storage_path) {
    await supabase.storage.from(PHOTO_BUCKET).remove([existing.photo_storage_path]);
  }

  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  return { success: true };
}

export async function removeChildPhoto(childId: string): Promise<UploadChildPhotoResult> {
  const supabase = createClient();

  const { data: existing } = await supabase
    .from("children")
    .select("photo_storage_path")
    .eq("id", childId)
    .maybeSingle();

  await (supabase.from("children") as any).update({ photo_storage_path: null } as any).eq("id", childId);

  if (existing?.photo_storage_path) {
    await supabase.storage.from(PHOTO_BUCKET).remove([existing.photo_storage_path]);
  }

  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  return { success: true };
}

export type DeleteChildResult = { success: true } | { success: false; error: string };

/** Permanently removes a child's profile, their photo, and their WINZ
 * subsidy record (the last one cascades with the DB delete). There is no
 * undo — the bill payer record itself is left alone since it may still
 * be billed for a sibling. */
export async function deleteChild(childId: string): Promise<DeleteChildResult> {
  try {
    const supabase = createClient();

    const { data: existing } = await supabase
      .from("children")
      .select("photo_storage_path")
      .eq("id", childId)
      .maybeSingle();

    const { error, count } = await supabase.from("children").delete({ count: "exact" }).eq("id", childId);

    if (error) {
      return { success: false, error: `Could not delete this profile: ${error.message}` };
    }
    if (!count) {
      return {
        success: false,
        error: "Nothing was deleted — this profile may already be gone, or you may not have permission.",
      };
    }

    if (existing?.photo_storage_path) {
      await supabase.storage.from(PHOTO_BUCKET).remove([existing.photo_storage_path]);
    }

    revalidatePath("/children");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? `Could not delete this profile: ${err.message}` : "Could not delete this profile.",
    };
  }
}
