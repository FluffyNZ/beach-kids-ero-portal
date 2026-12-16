import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { FAMILY_APP_PURPOSES, type PermissionEvent, type RestrictionRow } from "@/lib/children/records";
import { familyAccessCheck, type FamilyCheckContact, type FamilyCheckRow, type FamilyCheckSummary } from "@/lib/children/family-access";
import { nzTodayDateString } from "@/lib/utils";

// Children → Family access: read-only. Loads enrolled children, their
// contacts and restrictions, the family app permissions and the families'
// email lists, and reports what's missing. Nothing is written, nobody is
// invited, and private restriction notes are never loaded.

export type FamilyAccessPage =
  | { ok: true; rows: FamilyCheckRow[]; summary: FamilyCheckSummary; needsUpdate: boolean }
  | { ok: false; error: string };

export async function getFamilyAccessCheck(): Promise<FamilyAccessPage> {
  if (!(await isManagementLogin())) return { ok: false, error: "This page needs a manager or admin login." };
  const supabase = createClient();
  const today = nzTodayDateString();
  const { data: kids, error } = await supabase
    .from("children")
    .select("id, full_name, preferred_name, room_id, bill_payer_id, primary_contact_email")
    .eq("status", "active")
    .order("full_name", { ascending: true });
  if (error) return { ok: false, error: error.message };
  const children = (kids ?? []) as any[];
  const ids = children.map((k) => k.id as string);
  const payerIds = Array.from(new Set(children.map((k) => k.bill_payer_id).filter(Boolean))) as string[];
  if (ids.length === 0) return { ok: true, rows: [], summary: familyAccessCheck({ children: [], contacts: [], restrictions: [], events: [], billPayerEmails: [], people: [], rooms: [], today }).summary, needsUpdate: false };

  const [contactsRes, restrictionsRes, eventsRes, purposesRes, payersRes, familyRes, roomsRes] = await Promise.all([
    supabase.from("child_contacts").select("*").in("child_id", ids),
    supabase.from("child_access_restrictions").select("*").in("child_id", ids).is("archived_at", null),
    supabase.from("child_permission_events").select("id, seq, child_id, purpose, decision").in("child_id", ids).in("purpose", FAMILY_APP_PURPOSES as unknown as string[]),
    supabase.from("child_permission_purposes").select("key").in("key", FAMILY_APP_PURPOSES as unknown as string[]),
    payerIds.length ? supabase.from("bill_payers").select("id, email").in("id", payerIds) : Promise.resolve({ data: [], error: null } as any),
    payerIds.length ? supabase.from("family_contacts").select("bill_payer_id, email").in("bill_payer_id", payerIds) : Promise.resolve({ data: [], error: null } as any),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  const failed = [contactsRes, restrictionsRes, eventsRes, purposesRes, payersRes, familyRes].find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };

  const contacts: FamilyCheckContact[] = ((contactsRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    child_id: c.child_id,
    full_name: c.full_name,
    relationship: c.relationship ?? null,
    email: c.email ?? null,
    person_id: c.person_id ?? null,
    is_parent_guardian: Boolean(c.is_parent_guardian),
    forbidden_access: Boolean(c.forbidden_access),
  }));
  const restrictions = (restrictionsRes.data ?? []) as RestrictionRow[];
  const personIds = Array.from(new Set(restrictions.map((r) => r.person_id).filter(Boolean))) as string[];
  const peopleRes = personIds.length ? await supabase.from("whanau_people").select("id, email").in("id", personIds) : { data: [] as any[], error: null };

  const billPayerEmails = [
    ...((payersRes.data ?? []) as any[]).map((b) => ({ bill_payer_id: b.id as string, email: b.email as string | null })),
    ...((familyRes.data ?? []) as any[]).map((f) => ({ bill_payer_id: f.bill_payer_id as string, email: f.email as string | null })),
  ];
  const { rows, summary } = familyAccessCheck({
    children: children.map((k) => ({ id: k.id, full_name: k.full_name, preferred_name: k.preferred_name ?? null, room_id: k.room_id ?? null, bill_payer_id: k.bill_payer_id ?? null, primary_contact_email: k.primary_contact_email ?? null })),
    contacts,
    restrictions,
    events: ((eventsRes.data ?? []) as any[]).map((e) => ({ ...e, seq: Number(e.seq) })) as PermissionEvent[],
    billPayerEmails,
    people: ((peopleRes.data ?? []) as any[]).map((p) => ({ id: p.id, email: p.email ?? null })),
    rooms: ((roomsRes.data ?? []) as any[]).map((r) => ({ id: r.id, name: r.name })),
    today,
  });
  // Before database update 0127, the purposes and the information question don't exist yet.
  const needsUpdate = ((purposesRes.data ?? []) as any[]).length < FAMILY_APP_PURPOSES.length || (restrictions.length > 0 && restrictions[0].covers_information === undefined);
  return { ok: true, rows, summary, needsUpdate };
}
