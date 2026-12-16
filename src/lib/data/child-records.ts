import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import {
  currentPermissions,
  limitsCollection,
  pickupStatus,
  sortContacts,
  stillToConfirm,
  type AllergyRow,
  type AllergyStatus,
  type ContactRow,
  type PermissionEvent,
  type PermissionState,
  type PickupEntry,
  type PurposeRow,
  type RestrictionRow,
  type ToConfirm,
} from "@/lib/children/records";

// One child's enrolment record: details, contacts, allergies, restrictions
// and permissions — read the same way by the Add child form, the profile,
// the pickup check and Marketing. Private background notes and documents
// for restrictions are only loaded for admins, and only on the record
// screen (never for lists, the pickup board or printouts).

// "*" so the postal address (migration 0091) is included once it exists,
// without breaking the record before that update is applied.
const CONTACT_COLUMNS = "*";

export type RestrictionPrivate = { background_notes: string | null; document_name: string | null; has_document: boolean };

export type PermissionView = {
  purpose: PurposeRow;
  state: PermissionState;
  current: PermissionEvent | null;
  history: Array<PermissionEvent & { entered_by_name: string | null }>;
};

export type LinkableContact = {
  contactId: string;
  childId: string;
  childName: string;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  alreadyLinkedHere: boolean;
};

export type ChildRecord = {
  child: {
    id: string;
    full_name: string;
    preferred_name: string | null;
    date_of_birth: string | null;
    age_years: number | null;
    age_months: number | null;
    age_as_of: string | null;
    gender: string | null;
    residential_address: string | null;
    ethnicities: string[];
    home_languages: string[];
    dietary_preferences: string | null;
    allergy_status: AllergyStatus;
    status: "active" | "left";
    bill_payer: { id: string; full_name: string; phone: string | null; email: string | null } | null;
  };
  contacts: ContactRow[];
  pickup: PickupEntry[];
  allergies: AllergyRow[];
  restrictions: RestrictionRow[];
  /** Admins only (null for everyone else). */
  restrictionPrivate: Record<string, RestrictionPrivate> | null;
  permissions: PermissionView[];
  toConfirm: ToConfirm[];
  /** Contacts already recorded for this child's siblings (same bill payer
   * or same shared person) that could be linked here. */
  linkable: LinkableContact[];
  isAdmin: boolean;
  today: string;
};

export type ChildRecordResult = { ok: true; record: ChildRecord } | { ok: false; error: string; missingUpdate?: boolean };

function missingUpdate(message: string | undefined): boolean {
  return /child_allergies|child_access_restrictions|child_permission|whanau_people|preferred_name|allergy_status|ethnicities|is_parent_guardian|does not exist|schema cache/i.test(message ?? "");
}

export async function getChildRecord(childId: string): Promise<ChildRecordResult> {
  const supabase = createClient();
  const profile = await getCurrentProfile();
  const isAdmin = profile?.role === "admin";
  const today = nzTodayDateString();

  const { data: childRow, error } = await supabase
    .from("children")
    .select(
      "id, full_name, preferred_name, date_of_birth, age_years, age_months, age_as_of, gender, residential_address, ethnicities, home_languages, dietary_preferences, allergy_status, status, bill_payer_id"
    )
    .eq("id", childId)
    .maybeSingle();
  if (error) return { ok: false, error: `This child's record couldn't be loaded: ${error.message}`, missingUpdate: missingUpdate(error.message) };
  if (!childRow) return { ok: false, error: "Child not found." };
  const c = childRow as any;

  const [contactsRes, allergiesRes, restrictionsRes, purposesRes, eventsRes, billPayerRes] = await Promise.all([
    supabase.from("child_contacts").select(CONTACT_COLUMNS).eq("child_id", childId),
    supabase.from("child_allergies").select("id, child_id, allergen, known_reaction, instructions, instructions_source, plan_location, medication_location").eq("child_id", childId).order("created_at", { ascending: true }),
    supabase.from("child_access_restrictions").select("*").eq("child_id", childId).order("created_at", { ascending: true }),
    supabase.from("child_permission_purposes").select("key, label, enrolment_wording, who_sees, staff_guidance, is_image_use, wording_confirmed, sort_order").order("sort_order", { ascending: true }),
    supabase.from("child_permission_events").select("*").eq("child_id", childId).order("seq", { ascending: true }),
    c.bill_payer_id ? supabase.from("bill_payers").select("id, full_name, phone, email").eq("id", c.bill_payer_id).maybeSingle() : Promise.resolve({ data: null, error: null } as any),
  ]);
  const firstError = [contactsRes, allergiesRes, restrictionsRes, purposesRes, eventsRes].find((r) => r.error)?.error;
  if (firstError) return { ok: false, error: `Part of this child's record couldn't be loaded: ${firstError.message}`, missingUpdate: missingUpdate(firstError.message) };

  const contacts = sortContacts(((contactsRes.data ?? []) as any[]).map((r) => ({ ...r, is_parent_guardian: Boolean(r.is_parent_guardian) })) as ContactRow[]);
  const restrictions = (restrictionsRes.data ?? []) as RestrictionRow[];
  const events = ((eventsRes.data ?? []) as any[]).map((e) => ({ ...e, seq: Number(e.seq) })) as PermissionEvent[];
  const purposes = (purposesRes.data ?? []) as PurposeRow[];

  let restrictionPrivate: Record<string, RestrictionPrivate> | null = null;
  if (isAdmin && restrictions.length) {
    const { data: priv } = await supabase
      .from("child_access_restriction_private")
      .select("restriction_id, background_notes, document_name, document_storage_path")
      .in("restriction_id", restrictions.map((r) => r.id));
    restrictionPrivate = {};
    for (const p of (priv ?? []) as any[]) {
      restrictionPrivate[p.restriction_id] = { background_notes: p.background_notes, document_name: p.document_name, has_document: Boolean(p.document_storage_path) };
    }
  } else if (isAdmin) {
    restrictionPrivate = {};
  }

  // Names of the people who entered decisions.
  const enteredIds = Array.from(new Set(events.map((e) => e.entered_by).filter(Boolean))) as string[];
  const names = new Map<string, string>();
  if (enteredIds.length) {
    const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", enteredIds);
    for (const p of (profs ?? []) as any[]) names.set(p.id, p.full_name);
  }
  const current = currentPermissions(events);
  const permissions: PermissionView[] = purposes.map((p) => {
    const cur = current.get(`${childId}|${p.key}`) ?? null;
    return {
      purpose: p,
      state: cur?.decision ?? "not_recorded",
      current: cur,
      history: events.filter((e) => e.purpose === p.key).map((e) => ({ ...e, entered_by_name: e.entered_by ? names.get(e.entered_by) ?? null : null })).reverse(),
    };
  });

  const pickup = pickupStatus(contacts, restrictions, today);
  const child: ChildRecord["child"] = {
    id: c.id,
    full_name: c.full_name,
    preferred_name: c.preferred_name ?? null,
    date_of_birth: c.date_of_birth,
    age_years: c.age_years,
    age_months: c.age_months,
    age_as_of: c.age_as_of,
    gender: c.gender,
    residential_address: c.residential_address,
    ethnicities: c.ethnicities ?? [],
    home_languages: c.home_languages ?? [],
    dietary_preferences: c.dietary_preferences ?? null,
    allergy_status: (c.allergy_status ?? "not_confirmed") as AllergyStatus,
    status: c.status,
    bill_payer: (billPayerRes as any).data ?? null,
  };

  return {
    ok: true,
    record: {
      child,
      contacts,
      pickup,
      allergies: (allergiesRes.data ?? []) as AllergyRow[],
      restrictions,
      restrictionPrivate,
      permissions,
      toConfirm: stillToConfirm({ child, contacts, pickup, restrictions, permissionStates: permissions.map((p) => ({ key: p.purpose.key, label: p.purpose.label, state: p.state })), today }),
      linkable: await getLinkableContacts(childId, c.bill_payer_id, contacts),
      isAdmin,
      today,
    },
  };
}

/** Contacts on siblings' records (children with the same bill payer, or
 * sharing a linked person) — offered for linking, never copied silently. */
async function getLinkableContacts(childId: string, billPayerId: string | null, own: ContactRow[]): Promise<LinkableContact[]> {
  const supabase = createClient();
  const siblingIds = new Set<string>();
  if (billPayerId) {
    const { data } = await supabase.from("children").select("id").eq("bill_payer_id", billPayerId).neq("id", childId);
    for (const r of (data ?? []) as any[]) siblingIds.add(r.id);
  }
  const personIds = own.map((c) => c.person_id).filter(Boolean) as string[];
  if (personIds.length) {
    const { data } = await supabase.from("child_contacts").select("child_id").in("person_id", personIds).neq("child_id", childId);
    for (const r of (data ?? []) as any[]) siblingIds.add(r.child_id);
  }
  if (siblingIds.size === 0) return [];
  const ids = Array.from(siblingIds);
  const [{ data: kids }, { data: contacts }] = await Promise.all([
    supabase.from("children").select("id, full_name").in("id", ids),
    supabase.from("child_contacts").select("id, child_id, full_name, relationship, phone, person_id, forbidden_access").in("child_id", ids),
  ]);
  const kidName = new Map<string, string>(((kids ?? []) as any[]).map((k) => [k.id, k.full_name]));
  const ownPeople = new Set(personIds);
  const ownNames = new Set(own.map((c) => c.full_name.toLowerCase().trim()));
  const seen = new Set<string>();
  const out: LinkableContact[] = [];
  for (const c of (contacts ?? []) as any[]) {
    if (c.forbidden_access) continue;
    const key = c.person_id ?? `${c.full_name.toLowerCase().trim()}|${c.phone ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      contactId: c.id,
      childId: c.child_id,
      childName: kidName.get(c.child_id) ?? "Sibling",
      full_name: c.full_name,
      relationship: c.relationship,
      phone: c.phone,
      alreadyLinkedHere: (c.person_id && ownPeople.has(c.person_id)) || ownNames.has(c.full_name.toLowerCase().trim()),
    });
  }
  return out.sort((a, b) => a.full_name.localeCompare(b.full_name, "en-NZ"));
}

// ---------------------------------------------------------------------------
// Pickup board — what staff need at the door. No private notes.
// ---------------------------------------------------------------------------

export type PickupBoardChild = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  room_name: string | null;
  cleared: Array<{ name: string; relationship: string | null; phone: string | null }>;
  doNotRelease: Array<{ name: string; kind: string; instructions: string; until: string | null; conflict: boolean }>;
  /** Information-only restrictions (0127): may collect, but no updates or photos. */
  noInformation: Array<{ name: string; instructions: string; until: string | null }>;
  allergyAlert: boolean;
};

export async function getPickupBoard(): Promise<{ ok: true; children: PickupBoardChild[] } | { ok: false; error: string }> {
  const supabase = createClient();
  const today = nzTodayDateString();
  const { data: kids, error } = await supabase.from("children").select("id, full_name, preferred_name, allergy_status, room_id, status").eq("status", "active").order("full_name", { ascending: true });
  if (error) return { ok: false, error: error.message };
  const ids = ((kids ?? []) as any[]).map((k) => k.id);
  if (ids.length === 0) return { ok: true, children: [] };
  const [{ data: contacts }, { data: restrictions }, { data: rooms }] = await Promise.all([
    supabase.from("child_contacts").select(CONTACT_COLUMNS).in("child_id", ids),
    supabase.from("child_access_restrictions").select("*").in("child_id", ids).is("archived_at", null),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  const roomName = new Map<string, string>(((rooms ?? []) as any[]).map((r) => [r.id, r.name]));
  const allContacts = (contacts ?? []) as ContactRow[];
  const allRestrictions = (restrictions ?? []) as RestrictionRow[];
  const out: PickupBoardChild[] = ((kids ?? []) as any[]).map((k) => {
    const mine = allContacts.filter((c) => c.child_id === k.id);
    const rs = allRestrictions.filter((r) => r.child_id === k.id && (!r.starts_on || r.starts_on <= today) && (!r.ends_on || r.ends_on >= today));
    const status = pickupStatus(mine, rs, today);
    const conflictNames = new Set(status.filter((s) => s.conflict).map((s) => s.restriction!.id));
    return {
      id: k.id,
      full_name: k.full_name,
      preferred_name: k.preferred_name ?? null,
      room_name: k.room_id ? roomName.get(k.room_id) ?? null : null,
      cleared: sortContacts(status.filter((s) => s.cleared).map((s) => s.contact)).map((c) => ({ name: c.full_name, relationship: c.relationship, phone: c.phone })),
      doNotRelease: [
        ...rs.filter((r) => limitsCollection(r.kind)).map((r) => ({ name: r.person_name, kind: r.kind, instructions: r.staff_instructions, until: r.ends_on, conflict: conflictNames.has(r.id) })),
        ...mine
          .filter((c) => c.forbidden_access && !rs.some((r) => limitsCollection(r.kind) && (r.contact_id === c.id || (r.person_id && r.person_id === c.person_id) || r.person_name.toLowerCase().trim() === c.full_name.toLowerCase().trim())))
          .map((c) => ({ name: c.full_name, kind: "must_not_collect", instructions: c.notes?.trim() || "Marked “no access” on this child's contacts. Do not release the child — check with the office.", until: null, conflict: false })),
      ],
      noInformation: rs.filter((r) => r.kind === "information_only").map((r) => ({ name: r.person_name, instructions: r.staff_instructions, until: r.ends_on })),
      allergyAlert: k.allergy_status === "recorded",
    };
  });
  return { ok: true, children: out };
}

// ---------------------------------------------------------------------------
// Permission checks for other features (Marketing)
// ---------------------------------------------------------------------------

/** Current decision for one purpose for each child: "granted", "declined",
 * "withdrawn" or "not_recorded". Only "granted" counts as permission. */
export async function permissionStatesFor(
  client: { from: (t: string) => any },
  childIds: string[],
  purpose: string
): Promise<Map<string, PermissionState>> {
  const out = new Map<string, PermissionState>();
  for (const id of childIds) out.set(id, "not_recorded");
  if (childIds.length === 0) return out;
  const { data, error } = await client.from("child_permission_events").select("id, seq, child_id, purpose, decision").in("child_id", childIds).eq("purpose", purpose);
  if (error) return out; // fails closed: nothing counts as granted
  const latest = new Map<string, { seq: number; decision: PermissionState }>();
  for (const e of (data ?? []) as any[]) {
    const prev = latest.get(e.child_id);
    if (!prev || Number(e.seq) > prev.seq) latest.set(e.child_id, { seq: Number(e.seq), decision: e.decision });
  }
  latest.forEach((v, k) => out.set(k, v.decision));
  return out;
}

/** Marketing posts go to the Beach Kids Facebook page (and Instagram), so
 * the permission that counts is "Images on Facebook" — never newsletter,
 * notices or any other image permission. true = current grant; false =
 * declined or withdrawn; null = not recorded. */
export const MARKETING_IMAGE_PURPOSE = "image_facebook";

export async function marketingConsentFor(client: { from: (t: string) => any }, childIds: string[]): Promise<Map<string, boolean | null>> {
  const states = await permissionStatesFor(client, childIds, MARKETING_IMAGE_PURPOSE);
  const out = new Map<string, boolean | null>();
  states.forEach((s, id) => out.set(id, s === "granted" ? true : s === "not_recorded" ? null : false));
  return out;
}
