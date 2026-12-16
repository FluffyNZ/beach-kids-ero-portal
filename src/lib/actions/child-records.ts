"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, managementOnly } from "@/lib/data/profiles";
import { phoneMatches, phonePattern, searchTerm } from "@/lib/search-text";
import { contactsToOffer, type ContactSearchHit, type ContactSearchRow } from "@/lib/children/contact-search";
import { matchFamilyAccount } from "@/lib/children/siblings";
import { isEceEligible } from "@/lib/constants";
import { getCurrentAge } from "@/lib/age";
import { nzTodayDateString } from "@/lib/utils";
import { checkNsn } from "@/lib/children/nsn";
import { saveChildNsn } from "@/lib/actions/child-nsn";
import {
  cleanList,
  feeEffectOfDob,
  decisionFor,
  isIsoDate,
  nextDecisions,
  PURPOSE_KEYS,
  RESTRICTION_KINDS,
  type AllergyStatus,
  type PermissionAnswer,
  type PermissionDecision,
  type PermissionState,
  type RestrictionKind,
} from "@/lib/children/records";

// Saving a child's enrolment record. Every section saves on its own, so
// incomplete details can be saved and finished later. Rules that matter
// for safety are checked here as well as in the database (migration 0084).

export type Result<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const RECORD_BUCKET = "child-records";

function text(v: unknown, max = 2000): string | null {
  const t = String(v ?? "").trim();
  return t ? t.slice(0, max) : null;
}

async function who() {
  const profile = await getCurrentProfile();
  return { userId: profile?.id ?? null, isAdmin: profile?.role === "admin", name: profile?.full_name ?? null };
}

function refresh(childId: string) {
  revalidatePath(`/children/${childId}`);
  revalidatePath(`/children/${childId}/record`);
  revalidatePath("/children");
  revalidatePath("/children/pickup");
  revalidatePath("/children/contacts");
  revalidatePath("/staffroom");
}

async function childExists(childId: string): Promise<{ id: string; date_of_birth: string | null; age_years: number | null; bill_payer_id: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(childId)) return null;
  const { data } = await createClient().from("children").select("id, date_of_birth, age_years, bill_payer_id").eq("id", childId).maybeSingle();
  return (data as any) ?? null;
}

// ---------------------------------------------------------------------------
// 1. Child details (also used by Add child)
// ---------------------------------------------------------------------------

export type ChildDetailsInput = {
  full_name: string;
  preferred_name?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  residential_address?: string | null;
  ethnicities?: string[];
  home_languages?: string[];
};

function detailsRow(input: ChildDetailsInput): Result<{ row: Record<string, unknown> }> {
  const full_name = String(input.full_name ?? "").replace(/\s+/g, " ").trim();
  if (!full_name) return { ok: false, error: "Enter the child's full name." };
  if (full_name.length > 120) return { ok: false, error: "That name looks too long." };
  const dob = text(input.date_of_birth);
  if (dob && !isIsoDate(dob)) return { ok: false, error: "Check the date of birth." };
  const today = nzTodayDateString();
  if (dob && dob > today) return { ok: false, error: "The date of birth can't be in the future." };
  if (dob && dob < "2010-01-01") return { ok: false, error: "Check the date of birth — that's more than 15 years ago." };
  return {
    ok: true,
    row: {
      full_name,
      preferred_name: text(input.preferred_name, 80),
      date_of_birth: dob,
      gender: text(input.gender, 40),
      residential_address: text(input.residential_address, 300),
      ethnicities: cleanList(input.ethnicities ?? []),
      home_languages: cleanList(input.home_languages ?? []),
    },
  };
}

export type SaveDetailsResult = Result<{ childId: string }> | { ok: false; error: string; feeChange: { before: boolean; after: boolean } };

/** Saves section 1. Adding or changing a date of birth that would change
 * the child's fees (20 Hours ECE from age 3) is refused until it's
 * confirmed — fees never change silently. */
export async function saveChildDetails(childId: string, input: ChildDetailsInput, opts: { confirmFeeChange?: boolean } = {}): Promise<SaveDetailsResult> {
  const current = await childExists(childId);
  if (!current) return { ok: false, error: "Child not found." };
  const built = detailsRow(input);
  if (!built.ok) return built;
  const dob = built.row.date_of_birth as string | null;
  const effect = feeEffectOfDob(current, dob, nzTodayDateString());
  if (effect.changes && !opts.confirmFeeChange) {
    return {
      ok: false,
      error: effect.after
        ? "With this date of birth the child is 3 or older. Their fee goes on hold until their signed 20 Hours ECE allocation is recorded in Fee settings (no hours are assumed)."
        : "With this date of birth the child is under 3, so 20 Hours ECE no longer needs verifying for their fees.",
      feeChange: { before: effect.before, after: effect.after },
    };
  }
  const row: Record<string, unknown> = { ...built.row };
  if (effect.changes) row.twenty_hours_ece = effect.after;
  const { error } = await (createClient().from("children") as any).update(row).eq("id", childId);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  refresh(childId);
  return { ok: true, childId };
}

export type NewChildInput = ChildDetailsInput & {
  /** Only when there's no date of birth yet (keeps fees working). */
  age_years?: number | null;
  age_months?: number | null;
  room_id?: string | null;
  start_date?: string | null;
  bill_payer_name?: string | null;
  special_weekly_override?: number | null;
  /** Answers ticked on the Add child checklist (saved with the child). */
  permissions?: PermissionChecklistInput | null;
  /** Optional NSN, exactly as entered (enrolment managers only). */
  nsn?: string | null;
};

/** Add child: creates the record from whatever has been filled in (only
 * the name is required); the rest of the record is completed afterwards. */
export async function createChildRecord(input: NewChildInput): Promise<Result<{ childId: string; permissionsSaved?: number; permissionsError?: string; nsnError?: string }>> {
  const built = detailsRow(input);
  if (!built.ok) return built;
  const nsn = checkNsn(input.nsn);
  if (!nsn.ok) return nsn;
  // Check the permission answers first, so a mistake there doesn't leave a
  // half-saved child.
  const perms = input.permissions && Object.values(input.permissions.answers ?? {}).some(Boolean) ? checkChecklist(input.permissions) : null;
  if (perms && !perms.ok) return perms;
  const supabase = createClient();
  const { userId } = await who();
  const today = nzTodayDateString();
  const dob = built.row.date_of_birth as string | null;

  let ageYears: number | null = null;
  let ageMonths: number | null = null;
  if (dob) {
    const a = getCurrentAge(dob, new Date(`${today}T12:00:00Z`));
    ageYears = a?.years ?? null;
    ageMonths = a?.months ?? null;
  } else {
    const y = input.age_years;
    const m = input.age_months;
    if (y !== null && y !== undefined && (!Number.isInteger(y) || y < 0 || y > 8)) return { ok: false, error: "Check the age in years." };
    if (m !== null && m !== undefined && (!Number.isInteger(m) || m < 0 || m > 11)) return { ok: false, error: "Check the age in months (0–11)." };
    ageYears = y ?? null;
    ageMonths = m ?? null;
  }
  const start = text(input.start_date);
  if (start && !isIsoDate(start)) return { ok: false, error: "Check the start date." };
  const override = input.special_weekly_override;
  if (override !== null && override !== undefined && (!Number.isFinite(override) || override < 0)) return { ok: false, error: "Check the special weekly rate." };

  // Same bill-payer matching as before: an exact existing name links to
  // them (siblings), anything else creates a new bill payer.
  let billPayerId: string | null = null;
  const bpName = text(input.bill_payer_name, 120);
  if (bpName) {
    const { data: accounts } = await supabase.from("bill_payers").select("id, full_name");
    const existing = matchFamilyAccount(bpName, (accounts ?? []) as Array<{ id: string; full_name: string }>);
    if (existing) billPayerId = existing.id;
    else {
      const { data: created, error } = await supabase.from("bill_payers").insert({ full_name: bpName, created_by: userId } as any).select("id").single();
      if (error || !created) return { ok: false, error: `Couldn't save the bill payer: ${error?.message ?? "unknown error"}` };
      billPayerId = created.id;
    }
  }

  const { data: row, error } = await supabase
    .from("children")
    .insert({
      ...built.row,
      age_years: ageYears,
      age_months: ageMonths,
      age_as_of: ageYears !== null || ageMonths !== null ? today : null,
      twenty_hours_ece: isEceEligible(ageYears),
      room_id: text(input.room_id),
      start_date: start,
      bill_payer_id: billPayerId,
      special_weekly_override: override ?? null,
      status: "active",
      created_by: userId,
    } as any)
    .select("id")
    .single();
  if (error || !row) return { ok: false, error: `Couldn't add the child: ${error?.message ?? "unknown error"}` };
  let permissionsSaved = 0;
  let permissionsError: string | undefined;
  if (perms && perms.ok) {
    const res = await savePermissionAnswers(row.id, perms.value, userId);
    if (res.ok) permissionsSaved = res.changed;
    else permissionsError = res.error;
  }
  let nsnError: string | undefined;
  if (nsn.value) {
    const res = await saveChildNsn(row.id, nsn.value);
    if (!res.ok) nsnError = res.error;
  }
  refresh(row.id);
  return { ok: true, childId: row.id, permissionsSaved, permissionsError, nsnError };
}

// ---------------------------------------------------------------------------
// 2. Whānau and contacts
// ---------------------------------------------------------------------------

export type ContactInput = {
  full_name: string;
  relationship?: string | null;
  phone?: string | null;
  alt_phone?: string | null;
  email?: string | null;
  call_priority?: number | null;
  is_parent_guardian?: boolean;
  is_primary_caregiver?: boolean;
  is_emergency_contact?: boolean;
  can_pick_up?: boolean;
  notes?: string | null;
  /** Postal address (migration 0091). Undefined = leave as it is. */
  postal_address?: string | null;
};

/** Before migration 0091 there's no postal_address column. */
function missingAddressColumn(error: { message?: string; code?: string } | null): boolean {
  return Boolean(error && (error.code === "42703" || /postal_address/.test(error.message ?? "")));
}

function contactRow(input: ContactInput): Result<{ row: Record<string, unknown> }> {
  const full_name = String(input.full_name ?? "").replace(/\s+/g, " ").trim();
  if (!full_name) return { ok: false, error: "Enter the contact's name." };
  if (full_name.length > 120) return { ok: false, error: "That name looks too long." };
  const phone = text(input.phone, 40);
  const alt = text(input.alt_phone, 40);
  const email = text(input.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Check the email address." };
  const p = input.call_priority;
  if (p !== null && p !== undefined && (!Number.isInteger(p) || p < 1 || p > 20)) return { ok: false, error: "Call priority is a number from 1 (call first) to 20." };
  return {
    ok: true,
    row: {
      full_name,
      relationship: text(input.relationship, 60),
      phone,
      alt_phone: alt,
      email,
      call_priority: p ?? null,
      is_parent_guardian: Boolean(input.is_parent_guardian),
      is_primary_caregiver: Boolean(input.is_primary_caregiver),
      is_emergency_contact: Boolean(input.is_emergency_contact),
      can_pick_up: Boolean(input.can_pick_up),
      notes: text(input.notes, 500),
      ...(input.postal_address !== undefined ? { postal_address: text(input.postal_address, 300) } : {}),
    },
  };
}

/** Adds or updates one contact for this child only. A shared person's
 * name, phone and email are kept in step across siblings; their roles here
 * (guardian, emergency, may collect, priority) are only ever this child's. */
export async function saveContact(childId: string, contactId: string | null, input: ContactInput): Promise<Result<{ contactId: string }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  const built = contactRow(input);
  if (!built.ok) return built;
  const supabase = createClient();
  const { userId } = await who();

  if (contactId) {
    const { data: existing } = await supabase.from("child_contacts").select("id, child_id, person_id, forbidden_access").eq("id", contactId).maybeSingle();
    const ex = existing as any;
    if (!ex || ex.child_id !== childId) return { ok: false, error: "Contact not found." };
    if (ex.forbidden_access && built.row.can_pick_up) {
      return { ok: false, error: "This person is marked “no access” for this child, so they can't also be cleared to collect. Change that in Access and collection restrictions first." };
    }
    const row = { ...built.row };
    if (ex.forbidden_access) row.is_emergency_contact = false;
    let addressSkipped = false;
    let { error } = await (supabase.from("child_contacts") as any).update(row).eq("id", contactId);
    if (error && "postal_address" in row && missingAddressColumn(error)) {
      addressSkipped = Boolean(row.postal_address);
      delete row.postal_address;
      ({ error } = await (supabase.from("child_contacts") as any).update(row).eq("id", contactId));
    }
    if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
    if (ex.person_id) {
      // Keep the shared details the same for every child they're linked to:
      // who they are and how to reach them — never their roles here.
      const shared: Record<string, unknown> = { full_name: row.full_name, phone: row.phone, alt_phone: row.alt_phone, email: row.email };
      if ("postal_address" in row) shared.postal_address = row.postal_address;
      await (supabase.from("whanau_people") as any).update(shared).eq("id", ex.person_id);
      // (The database trigger does this too.)
      await (supabase.from("child_contacts") as any).update(shared).eq("person_id", ex.person_id).neq("id", contactId);
    }
    refresh(childId);
    if (addressSkipped) return { ok: false, error: "Saved, except the postal address — that needs database update 0091 first." };
    return { ok: true, contactId };
  }

  const insertRow: Record<string, unknown> = { ...built.row, child_id: childId, conditional_access: false, forbidden_access: false, created_by: userId };
  let addressSkipped = false;
  let { data: created, error } = await supabase.from("child_contacts").insert(insertRow as any).select("id").single();
  if (error && "postal_address" in insertRow && missingAddressColumn(error)) {
    addressSkipped = Boolean(insertRow.postal_address);
    delete insertRow.postal_address;
    ({ data: created, error } = await supabase.from("child_contacts").insert(insertRow as any).select("id").single());
  }
  if (error || !created) return { ok: false, error: `Couldn't add the contact: ${error?.message ?? "unknown error"}` };
  refresh(childId);
  if (addressSkipped) return { ok: false, error: "Added, except the postal address — that needs database update 0091 first." };
  return { ok: true, contactId: created.id };
}

export async function removeContact(childId: string, contactId: string): Promise<Result> {
  const supabase = createClient();
  const { data: existing } = await supabase.from("child_contacts").select("id, child_id").eq("id", contactId).maybeSingle();
  if (!existing || (existing as any).child_id !== childId) return { ok: false, error: "Contact not found." };
  const { error } = await supabase.from("child_contacts").delete().eq("id", contactId);
  if (error) return { ok: false, error: `Couldn't remove: ${error.message}` };
  refresh(childId);
  return { ok: true };
}

/** Finds people already recorded as a contact for ANOTHER child, by name or
 * phone number, so they can be added to this child without typing them in
 * again. Management logins only. Reads only: adding is linkFamilyContact,
 * which copies who they are and none of their permissions. People marked
 * "no access" on the record they'd come from aren't offered. */
export async function searchContactsToLink(childId: string, query: string): Promise<Result<{ hits: ContactSearchHit[] }>> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const term = searchTerm(query);
  if (!term) return { ok: true, hits: [] };

  const supabase = createClient();
  const columns = "id, child_id, person_id, full_name, relationship, phone, alt_phone, forbidden_access";
  const phone = term.digits ? phonePattern(term.digits) : null;
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const [own, byName, byPhone, byAltPhone] = await Promise.all([
    supabase.from("child_contacts").select("person_id, full_name, phone").eq("child_id", childId),
    supabase.from("child_contacts").select(columns).neq("child_id", childId).ilike("full_name", `%${term.text}%`).limit(40),
    phone ? supabase.from("child_contacts").select(columns).neq("child_id", childId).ilike("phone", phone).limit(60) : none,
    phone ? supabase.from("child_contacts").select(columns).neq("child_id", childId).ilike("alt_phone", phone).limit(60) : none,
  ]);
  if (own.error || byName.error || byPhone.error || byAltPhone.error) return { ok: false, error: "Search couldn't be loaded. Try again in a moment." };

  const seen = new Set<string>();
  const rows = [
    ...((byName.data ?? []) as ContactSearchRow[]),
    ...[...((byPhone.data ?? []) as ContactSearchRow[]), ...((byAltPhone.data ?? []) as ContactSearchRow[])].filter((r) => phoneMatches(r.phone, term.digits) || phoneMatches(r.alt_phone, term.digits)),
  ].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  if (rows.length === 0) return { ok: true, hits: [] };

  // Every record of the people found, so each is offered once with all the
  // children they're already a contact for.
  const personIds = Array.from(new Set(rows.map((r) => r.person_id).filter((id): id is string => Boolean(id))));
  if (personIds.length > 0) {
    const { data: linked } = await supabase.from("child_contacts").select(columns).neq("child_id", childId).in("person_id", personIds);
    for (const r of (linked ?? []) as ContactSearchRow[]) if (!seen.has(r.id)) (seen.add(r.id), rows.push(r));
  }
  const { data: kids } = await supabase.from("children").select("id, full_name").in("id", Array.from(new Set(rows.map((r) => r.child_id))));
  const childName = new Map<string, string>(((kids ?? []) as Array<{ id: string; full_name: string }>).map((k): [string, string] => [k.id, k.full_name]));
  return { ok: true, hits: contactsToOffer(rows, (own.data ?? []) as Array<{ person_id: string | null; full_name: string; phone: string | null }>, childName) };
}

/** Everyone recorded as a contact for another child, to pick from when
 * adding contacts: one line per person (records of the same person are
 * grouped), a sibling's contacts first, then A–Z. People this child already
 * has, and anyone marked "no access" on the record they'd come from, aren't
 * listed. Management logins only. Reads only. */
export async function listContactsToLink(childId: string): Promise<Result<{ people: ContactSearchHit[] }>> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: child } = await supabase.from("children").select("id, bill_payer_id").eq("id", childId).maybeSingle();
  if (!child) return { ok: false, error: "Child not found." };
  const [own, others, kids] = await Promise.all([
    supabase.from("child_contacts").select("person_id, full_name, phone").eq("child_id", childId),
    supabase.from("child_contacts").select("id, child_id, person_id, full_name, relationship, phone, alt_phone, forbidden_access").neq("child_id", childId).limit(3000),
    supabase.from("children").select("id, full_name, bill_payer_id"),
  ]);
  if (own.error || others.error || kids.error) return { ok: false, error: "The list of contacts couldn't be loaded. Try again in a moment." };
  const kidRows = (kids.data ?? []) as Array<{ id: string; full_name: string; bill_payer_id: string | null }>;
  const billPayer = (child as any).bill_payer_id as string | null;
  // Siblings: the same family account (as everywhere else in Earlydesk), or a person already shared.
  const siblingIds = new Set(kidRows.filter((k) => billPayer && k.bill_payer_id === billPayer && k.id !== childId).map((k) => k.id));
  const ownRows = (own.data ?? []) as Array<{ person_id: string | null; full_name: string; phone: string | null }>;
  const ownPeople = new Set(ownRows.map((c) => c.person_id).filter(Boolean));
  for (const r of (others.data ?? []) as ContactSearchRow[]) if (r.person_id && ownPeople.has(r.person_id)) siblingIds.add(r.child_id);
  const childName = new Map<string, string>(kidRows.map((k): [string, string] => [k.id, k.full_name]));
  return { ok: true, people: contactsToOffer((others.data ?? []) as ContactSearchRow[], ownRows, childName, 2000, siblingIds) };
}

/** Adds several people at once (each as linkFamilyContact does: who they are,
 * none of their permissions). Anyone already added is skipped, so pressing
 * Add again after a dropped connection doesn't add anyone twice. */
export async function linkContacts(childId: string, contactIds: string[]): Promise<Result<{ added: number; skipped: string[] }>> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const ids = Array.from(new Set((Array.isArray(contactIds) ? contactIds : []).filter((x) => typeof x === "string")));
  if (ids.length === 0) return { ok: false, error: "Tick at least one person to add." };
  if (ids.length > 30) return { ok: false, error: "Add up to 30 people at a time." };
  let added = 0;
  const skipped: string[] = [];
  for (const id of ids) {
    const res = await linkFamilyContact(childId, id);
    if (res.ok) added += 1;
    else if (/already linked/i.test(res.error)) continue;
    else skipped.push(res.error);
  }
  if (added === 0 && skipped.length > 0) return { ok: false, error: skipped[0] };
  return { ok: true, added, skipped };
}

/** Links a contact already recorded for another child (a sibling, or anyone
 * found by search). Copies who they are
 * (name, relationship, phone, email) and links the two records so those
 * stay in step — but none of their roles or permissions: they start with
 * no authorisation for this child. */
export async function linkFamilyContact(childId: string, sourceContactId: string): Promise<Result<{ contactId: string }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  const supabase = createClient();
  const { userId } = await who();
  const { data: src } = await supabase.from("child_contacts").select("*").eq("id", sourceContactId).maybeSingle();
  const s = src as any;
  if (!s || s.child_id === childId) return { ok: false, error: "That contact wasn't found." };
  if (s.forbidden_access) return { ok: false, error: "That person is marked “no access” on the other child's record, so they can't be linked." };

  let personId: string | null = s.person_id;
  if (!personId) {
    const { data: person, error } = await supabase
      .from("whanau_people")
      .insert({ full_name: s.full_name, phone: s.phone, alt_phone: s.alt_phone, email: s.email, ...(s.postal_address !== undefined ? { postal_address: s.postal_address } : {}), created_by: userId } as any)
      .select("id")
      .single();
    if (error || !person) return { ok: false, error: `Couldn't link: ${error?.message ?? "unknown error"}` };
    personId = person.id;
    await (supabase.from("child_contacts") as any).update({ person_id: personId }).eq("id", s.id);
  }
  const { data: already } = await supabase.from("child_contacts").select("id").eq("child_id", childId).eq("person_id", personId).maybeSingle();
  if (already) return { ok: false, error: `${s.full_name} is already linked to this child.` };

  const { data: created, error } = await supabase
    .from("child_contacts")
    .insert({
      child_id: childId,
      person_id: personId,
      full_name: s.full_name,
      relationship: s.relationship,
      phone: s.phone,
      alt_phone: s.alt_phone,
      email: s.email,
      ...(s.postal_address !== undefined ? { postal_address: s.postal_address } : {}),
      // Nothing is authorised for this child until someone says so.
      is_parent_guardian: false,
      is_primary_caregiver: false,
      is_emergency_contact: false,
      can_pick_up: false,
      conditional_access: false,
      forbidden_access: false,
      call_priority: null,
      created_by: userId,
    } as any)
    .select("id")
    .single();
  if (error || !created) return { ok: false, error: `Couldn't link: ${error?.message ?? "unknown error"}` };
  refresh(childId);
  refresh(s.child_id);
  return { ok: true, contactId: created.id };
}

// ---------------------------------------------------------------------------
// 3. Health and allergies
// ---------------------------------------------------------------------------

export async function setAllergyStatus(childId: string, status: AllergyStatus): Promise<Result> {
  if (!["not_confirmed", "none_known", "recorded"].includes(status)) return { ok: false, error: "Choose an allergy status." };
  const supabase = createClient();
  const { userId } = await who();
  const { data: list } = await supabase.from("child_allergies").select("id").eq("child_id", childId);
  const count = (list ?? []).length;
  if (status !== "recorded" && count > 0) return { ok: false, error: "This child still has allergies listed. Remove them first." };
  if (status === "recorded" && count === 0) return { ok: false, error: "Add the allergy below — the status changes to “Allergies recorded” when you save it." };
  const { error } = await (supabase.from("children") as any)
    .update({ allergy_status: status, allergy_status_updated_at: new Date().toISOString(), allergy_status_updated_by: userId })
    .eq("id", childId);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  refresh(childId);
  return { ok: true };
}

export type AllergyInput = {
  allergen: string;
  known_reaction?: string | null;
  instructions?: string | null;
  instructions_source?: "whanau" | "care_plan" | "both" | null;
  plan_location?: string | null;
  medication_location?: string | null;
};

export async function saveAllergy(childId: string, allergyId: string | null, input: AllergyInput): Promise<Result<{ allergyId: string }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  const allergen = text(input.allergen, 120);
  if (!allergen) return { ok: false, error: "Enter what the child is allergic to." };
  const src = input.instructions_source ?? null;
  if (src && !["whanau", "care_plan", "both"].includes(src)) return { ok: false, error: "Choose where the instructions came from." };
  const supabase = createClient();
  const { userId } = await who();
  const row = {
    allergen,
    known_reaction: text(input.known_reaction, 500),
    instructions: text(input.instructions, 2000),
    instructions_source: src,
    plan_location: text(input.plan_location, 200),
    medication_location: text(input.medication_location, 200),
    updated_by: userId,
  };
  if (allergyId) {
    const { data, error } = await (supabase.from("child_allergies") as any).update(row).eq("id", allergyId).eq("child_id", childId).select("id");
    if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
    if (!data?.length) return { ok: false, error: "Allergy not found." };
    refresh(childId);
    return { ok: true, allergyId };
  }
  const { data: created, error } = await supabase.from("child_allergies").insert({ ...row, child_id: childId, created_by: userId } as any).select("id").single();
  if (error || !created) return { ok: false, error: `Couldn't save: ${error?.message ?? "unknown error"}` };
  // The database does this too (trigger); done here so it's never missed.
  await (supabase.from("children") as any)
    .update({ allergy_status: "recorded", allergy_status_updated_at: new Date().toISOString(), allergy_status_updated_by: userId })
    .eq("id", childId)
    .neq("allergy_status", "recorded");
  refresh(childId);
  return { ok: true, allergyId: created.id };
}

export async function removeAllergy(childId: string, allergyId: string): Promise<Result> {
  const supabase = createClient();
  const { data, error } = await supabase.from("child_allergies").delete().eq("id", allergyId).eq("child_id", childId).select("id");
  if (error) return { ok: false, error: `Couldn't remove: ${error.message}` };
  if (!data?.length) return { ok: false, error: "Allergy not found." };
  const { data: left } = await supabase.from("child_allergies").select("id").eq("child_id", childId);
  if ((left ?? []).length === 0) {
    // Back to "Not yet confirmed" — never silently "No known allergies".
    await (supabase.from("children") as any).update({ allergy_status: "not_confirmed", allergy_status_updated_at: new Date().toISOString() }).eq("id", childId).eq("allergy_status", "recorded");
  }
  refresh(childId);
  return { ok: true };
}

export async function saveDietaryPreferences(childId: string, value: string | null): Promise<Result> {
  const { error } = await (createClient().from("children") as any).update({ dietary_preferences: text(value, 1000) }).eq("id", childId);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  refresh(childId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 4. Access and collection restrictions
// ---------------------------------------------------------------------------

export type RestrictionInput = {
  person_name: string;
  contact_id?: string | null;
  kind: RestrictionKind;
  /** Also covers information and photos? Required unless information-only (migration 0127). */
  covers_information?: boolean | null;
  restriction_text: string;
  staff_instructions: string;
  starts_on?: string | null;
  ends_on?: string | null;
  /** Admins only — never shown on lists, the pickup board or printouts. */
  background_notes?: string | null;
};

/** Plain words when database update 0127 hasn't been applied yet. */
function restrictionSaveError(message: string | undefined): string {
  if (/covers_information|information_only|kind_check/i.test(message ?? "")) return "This needs database update 0127 (family access records) before it can be saved. Nothing was changed.";
  return `Couldn't save: ${message ?? "unknown error"}`;
}

export async function saveRestriction(childId: string, restrictionId: string | null, input: RestrictionInput): Promise<Result<{ restrictionId: string }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  const { userId, isAdmin } = await who();
  const person_name = text(input.person_name, 120);
  const restriction_text = text(input.restriction_text, 1000);
  const staff_instructions = text(input.staff_instructions, 1000);
  if (!person_name) return { ok: false, error: "Enter the person's name." };
  if (!(RESTRICTION_KINDS as string[]).includes(input.kind)) return { ok: false, error: "Choose the type of restriction." };
  const covers_information = input.kind === "information_only" ? true : typeof input.covers_information === "boolean" ? input.covers_information : null;
  if (covers_information === null) return { ok: false, error: "Answer whether this also covers information and photos about the child." };
  if (!restriction_text) return { ok: false, error: "Describe the restriction exactly." };
  if (!staff_instructions) return { ok: false, error: "Add what staff should do at pickup." };
  const starts = text(input.starts_on);
  const ends = text(input.ends_on);
  if ((starts && !isIsoDate(starts)) || (ends && !isIsoDate(ends))) return { ok: false, error: "Check the dates." };
  if (starts && ends && ends < starts) return { ok: false, error: "The end date is before the start date." };

  const supabase = createClient();
  let personId: string | null = null;
  const contactId = text(input.contact_id);
  if (contactId) {
    const { data: c } = await supabase.from("child_contacts").select("id, child_id, person_id").eq("id", contactId).maybeSingle();
    if (!c || (c as any).child_id !== childId) return { ok: false, error: "That contact isn't on this child's record." };
    personId = (c as any).person_id;
  }
  const row = { person_name, contact_id: contactId, person_id: personId, kind: input.kind, covers_information, restriction_text, staff_instructions, starts_on: starts, ends_on: ends, updated_by: userId };

  let id = restrictionId;
  if (id) {
    const { data, error } = await (supabase.from("child_access_restrictions") as any).update(row).eq("id", id).eq("child_id", childId).select("id");
    if (error) return { ok: false, error: restrictionSaveError(error.message) };
    if (!data?.length) return { ok: false, error: "Restriction not found." };
  } else {
    const { data, error } = await supabase.from("child_access_restrictions").insert({ ...row, child_id: childId, created_by: userId } as any).select("id").single();
    if (error || !data) return { ok: false, error: restrictionSaveError(error?.message) };
    id = data.id;
  }
  if (isAdmin && input.background_notes !== undefined) {
    await supabase
      .from("child_access_restriction_private")
      .upsert({ restriction_id: id, background_notes: text(input.background_notes, 4000), updated_by: userId } as any, { onConflict: "restriction_id" });
  }
  refresh(childId);
  return { ok: true, restrictionId: id! };
}

/** Ends a restriction (kept on record, no longer applied). */
export async function archiveRestriction(childId: string, restrictionId: string): Promise<Result> {
  const { userId } = await who();
  const { data, error } = await (createClient().from("child_access_restrictions") as any)
    .update({ archived_at: new Date().toISOString(), updated_by: userId })
    .eq("id", restrictionId)
    .eq("child_id", childId)
    .select("id");
  if (error) return { ok: false, error: `Couldn't end it: ${error.message}` };
  if (!data?.length) return { ok: false, error: "Restriction not found." };
  refresh(childId);
  return { ok: true };
}

const DOC_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/** Supporting document (e.g. a court order) — admins only, private bucket. */
export async function uploadRestrictionDocument(childId: string, restrictionId: string, formData: FormData): Promise<Result> {
  const { userId, isAdmin } = await who();
  if (!isAdmin) return { ok: false, error: "Only an admin can add documents to a restriction." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a file." };
  if (!DOC_TYPES.has(file.type)) return { ok: false, error: "Use a PDF or a photo (JPG, PNG or WebP)." };
  if (file.size > 15_000_000) return { ok: false, error: "That file is over 15 MB." };
  const supabase = createClient();
  const { data: r } = await supabase.from("child_access_restrictions").select("id, child_id").eq("id", restrictionId).maybeSingle();
  if (!r || (r as any).child_id !== childId) return { ok: false, error: "Restriction not found." };
  const path = `restrictions/${childId}/${restrictionId}/${randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const { error: up } = await supabase.storage.from(RECORD_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (up) return { ok: false, error: `Upload failed: ${up.message}` };
  const { data: prev } = await supabase.from("child_access_restriction_private").select("document_storage_path").eq("restriction_id", restrictionId).maybeSingle();
  const { error } = await supabase
    .from("child_access_restriction_private")
    .upsert({ restriction_id: restrictionId, document_storage_path: path, document_name: file.name.slice(0, 200), updated_by: userId } as any, { onConflict: "restriction_id" });
  if (error) {
    await supabase.storage.from(RECORD_BUCKET).remove([path]);
    return { ok: false, error: `Couldn't save: ${error.message}` };
  }
  const old = (prev as any)?.document_storage_path;
  if (old && old !== path) await supabase.storage.from(RECORD_BUCKET).remove([old]);
  refresh(childId);
  return { ok: true };
}

export async function restrictionDocumentLink(childId: string, restrictionId: string): Promise<Result<{ url: string }>> {
  const { isAdmin } = await who();
  if (!isAdmin) return { ok: false, error: "Only an admin can open restriction documents." };
  const supabase = createClient();
  const { data: r } = await supabase.from("child_access_restrictions").select("child_id").eq("id", restrictionId).maybeSingle();
  if (!r || (r as any).child_id !== childId) return { ok: false, error: "Restriction not found." };
  const { data: p } = await supabase.from("child_access_restriction_private").select("document_storage_path").eq("restriction_id", restrictionId).maybeSingle();
  const path = (p as any)?.document_storage_path;
  if (!path) return { ok: false, error: "No document." };
  const { data, error } = await supabase.storage.from(RECORD_BUCKET).createSignedUrl(path, 120);
  if (error || !data) return { ok: false, error: "Couldn't open the document." };
  return { ok: true, url: data.signedUrl };
}

// ---------------------------------------------------------------------------
// 5. Permissions
// ---------------------------------------------------------------------------

export type PermissionInput = {
  purpose: string;
  decision: PermissionDecision;
  given_by: string;
  given_by_contact_id?: string | null;
  decided_on: string;
  evidence_reference: string;
  notes?: string | null;
};

/** Records a new decision for one purpose. History is never edited: a
 * change of mind is a new entry (e.g. Withdrawn). */
export async function recordPermission(childId: string, input: PermissionInput): Promise<Result<{ state: PermissionState }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  if (!(PURPOSE_KEYS as readonly string[]).includes(input.purpose)) return { ok: false, error: "Unknown permission." };
  if (!["granted", "declined", "withdrawn"].includes(input.decision)) return { ok: false, error: "Choose Granted, Declined or Withdrawn." };
  const given_by = text(input.given_by, 120);
  if (!given_by) return { ok: false, error: "Who gave this decision?" };
  const evidence = text(input.evidence_reference, 300);
  if (!evidence) return { ok: false, error: "Add a reference to the signed form, email or other evidence." };
  if (!isIsoDate(input.decided_on)) return { ok: false, error: "Check the date of the decision." };
  if (input.decided_on > nzTodayDateString()) return { ok: false, error: "The decision date can't be in the future." };

  const supabase = createClient();
  const { userId } = await who();
  const { data: prev } = await supabase.from("child_permission_events").select("decision, seq").eq("child_id", childId).eq("purpose", input.purpose);
  const latest = ((prev ?? []) as any[]).sort((a, b) => Number(b.seq) - Number(a.seq))[0];
  const state: PermissionState = latest?.decision ?? "not_recorded";
  if (!nextDecisions(state).includes(input.decision)) {
    return { ok: false, error: input.decision === "withdrawn" ? "Only a current grant can be withdrawn." : "That decision is already recorded." };
  }
  const contactId = text(input.given_by_contact_id);
  if (contactId) {
    const { data: c } = await supabase.from("child_contacts").select("child_id").eq("id", contactId).maybeSingle();
    if (!c || (c as any).child_id !== childId) return { ok: false, error: "That contact isn't on this child's record." };
  }
  const { error } = await supabase.from("child_permission_events").insert({
    child_id: childId,
    purpose: input.purpose,
    decision: input.decision,
    given_by,
    given_by_contact_id: contactId,
    decided_on: input.decided_on,
    evidence_reference: evidence,
    notes: text(input.notes, 1000),
    entered_by: userId,
  } as any);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  refresh(childId);
  revalidatePath("/marketing");
  return { ok: true, state: input.decision };
}

/** The Yes / No checklist: one answer per permission, saved together. */
export type PermissionChecklistInput = {
  answers: Partial<Record<string, PermissionAnswer | null>>;
  given_by: string;
  given_by_contact_id?: string | null;
  decided_on: string;
  evidence_reference: string;
};

type CheckedChecklist = { answers: Array<[string, PermissionAnswer]>; given_by: string; given_by_contact_id: string | null; decided_on: string; evidence: string };

function checkChecklist(input: PermissionChecklistInput): Result<{ value: CheckedChecklist }> {
  const answers = Object.entries(input.answers ?? {}).filter((e): e is [string, PermissionAnswer] => e[1] === "yes" || e[1] === "no");
  for (const [key] of answers) if (!(PURPOSE_KEYS as readonly string[]).includes(key)) return { ok: false, error: "Unknown permission." };
  const given_by = text(input.given_by, 120);
  if (answers.length && !given_by) return { ok: false, error: "Add who gave these answers (the parent or guardian)." };
  const evidence = text(input.evidence_reference, 300);
  if (answers.length && !evidence) return { ok: false, error: "Add where the answers came from, e.g. Enrolment form." };
  if (!isIsoDate(input.decided_on)) return { ok: false, error: "Check the date the answers were given." };
  if (input.decided_on > nzTodayDateString()) return { ok: false, error: "The date can't be in the future." };
  return { ok: true, value: { answers, given_by: given_by ?? "", given_by_contact_id: text(input.given_by_contact_id), decided_on: input.decided_on, evidence: evidence ?? "" } };
}

/** Records only the answers that change something. Each child is saved on
 * its own — nothing is copied to siblings. */
async function savePermissionAnswers(childId: string, v: CheckedChecklist, userId: string | null): Promise<Result<{ changed: number }>> {
  const supabase = createClient();
  if (v.given_by_contact_id) {
    const { data: c } = await supabase.from("child_contacts").select("child_id").eq("id", v.given_by_contact_id).maybeSingle();
    if (!c || (c as any).child_id !== childId) v = { ...v, given_by_contact_id: null };
  }
  const { data: prev, error: readError } = await supabase.from("child_permission_events").select("purpose, decision, seq").eq("child_id", childId);
  if (readError) return { ok: false, error: `Couldn't check the current permissions: ${readError.message}` };
  const current = new Map<string, { seq: number; decision: PermissionState }>();
  for (const e of (prev ?? []) as any[]) {
    const had = current.get(e.purpose);
    if (!had || Number(e.seq) > had.seq) current.set(e.purpose, { seq: Number(e.seq), decision: e.decision });
  }
  const rows = v.answers
    .map(([purpose, answer]) => ({ purpose, decision: decisionFor(current.get(purpose)?.decision ?? "not_recorded", answer) }))
    .filter((r): r is { purpose: string; decision: PermissionDecision } => r.decision !== null)
    .map((r) => ({
      child_id: childId,
      purpose: r.purpose,
      decision: r.decision,
      given_by: v.given_by,
      given_by_contact_id: v.given_by_contact_id,
      decided_on: v.decided_on,
      evidence_reference: v.evidence,
      entered_by: userId,
    }));
  if (rows.length === 0) return { ok: true, changed: 0 };
  // One insert: all of this child's changes are saved together, or none are.
  const { error } = await supabase.from("child_permission_events").insert(rows as any);
  if (error) {
    if (/purpose_fkey/i.test(error.message)) return { ok: false, error: "The family app permissions need database update 0127 before they can be saved. Nothing was saved." };
    return { ok: false, error: `Couldn't save the permissions: ${error.message}` };
  }
  return { ok: true, changed: rows.length };
}

export async function recordPermissions(childId: string, input: PermissionChecklistInput): Promise<Result<{ changed: number }>> {
  if (!(await childExists(childId))) return { ok: false, error: "Child not found." };
  const checked = checkChecklist(input);
  if (!checked.ok) return checked;
  const { userId } = await who();
  const res = await savePermissionAnswers(childId, checked.value, userId);
  if (!res.ok) return res;
  refresh(childId);
  revalidatePath("/marketing");
  return res;
}

/** Admins: replace the placeholder wording with Beach Kids' own enrolment
 * wording, and say who will see images. */
export async function savePurposeWording(key: string, input: { enrolment_wording: string; who_sees: string | null; confirmed: boolean }): Promise<Result> {
  const { userId, isAdmin } = await who();
  if (!isAdmin) return { ok: false, error: "Only an admin can change permission wording." };
  if (!(PURPOSE_KEYS as readonly string[]).includes(key)) return { ok: false, error: "Unknown permission." };
  const wording = text(input.enrolment_wording, 2000);
  if (!wording) return { ok: false, error: "Enter the wording." };
  const { error } = await (createClient().from("child_permission_purposes") as any)
    .update({ enrolment_wording: wording, who_sees: text(input.who_sees, 500), wording_confirmed: Boolean(input.confirmed), updated_at: new Date().toISOString(), updated_by: userId })
    .eq("key", key);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  revalidatePath("/children");
  return { ok: true };
}
