import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { displayName } from "@/lib/name-format";
import type { ContactForMatch } from "@/lib/sign-in-codes/report";

// Children → Sign-in codes (0145). Admin logins only. Lists every adult on a
// current child's contacts and whether they have a sign-in code, never the
// code itself (that's only ever shown by "Show", which is logged).

export async function canManageSignInCodes(): Promise<boolean> {
  const me = (await getCurrentProfile()) as { role?: string | null; active?: boolean | null } | null;
  return Boolean(me && me.role === "admin" && me.active !== false);
}

export const codesNotReady = (m: string | undefined) => /sign_in_code|whanau_sign_in/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export type CodeAdult = {
  /** The whānau person, or "contact:<id>" for someone not yet made into one. */
  key: string;
  personId: string | null;
  /** A contact row to act on (setting a code links it to a person if needed). */
  contactId: string;
  name: string;
  children: Array<{ id: string; name: string; relationship: string | null }>;
  guardian: boolean;
  canCollect: boolean;
  restricted: boolean;
  code: { setAt: string; source: string } | null;
};

export type SignInCodePage =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | { state: "ready"; adults: CodeAdult[] };

/** Every contact on a current child, for matching an import. */
export async function contactsForCodes(): Promise<ContactForMatch[]> {
  const db = createClient() as any;
  const kids = await db.from("children").select("id, full_name, preferred_name").eq("status", "active").is("archived_at", null);
  if (kids.error) throw new Error(kids.error.message);
  const list = (kids.data ?? []) as Array<{ id: string; full_name: string; preferred_name: string | null }>;
  if (!list.length) return [];
  const contacts = await db.from("child_contacts").select("id, child_id, full_name, person_id, forbidden_access").in("child_id", list.map((k) => k.id));
  if (contacts.error) throw new Error(contacts.error.message);
  const byId = new Map(list.map((k) => [k.id, k]));
  return ((contacts.data ?? []) as any[]).map((c) => ({
    id: c.id, childId: c.child_id, childName: byId.get(c.child_id)!.full_name, childPreferred: byId.get(c.child_id)!.preferred_name ?? null,
    fullName: c.full_name ?? "", personId: c.person_id ?? null, restricted: Boolean(c.forbidden_access),
  }));
}

export async function getSignInCodePage(): Promise<SignInCodePage> {
  if (!(await canManageSignInCodes())) return { state: "not_authorised" };
  const db = createClient() as any;
  const status = await db.rpc("sign_in_code_status");
  if (status.error) return codesNotReady(status.error.message) ? { state: "needs_update" } : { state: "error", message: status.error.message };
  const kids = await db.from("children").select("id, full_name").eq("status", "active").is("archived_at", null);
  if (kids.error) return { state: "error", message: kids.error.message };
  const list = (kids.data ?? []) as Array<{ id: string; full_name: string }>;
  const contacts = list.length
    ? await db.from("child_contacts").select("id, child_id, full_name, relationship, person_id, can_pick_up, forbidden_access, is_parent_guardian").in("child_id", list.map((k) => k.id))
    : { data: [], error: null };
  if (contacts.error) return { state: "error", message: contacts.error.message };
  const childName = new Map(list.map((k) => [k.id, displayName(k.full_name)]));
  const codes = new Map(((status.data ?? []) as Array<{ person_id: string; set_at: string; source: string }>).map((s) => [s.person_id, { setAt: s.set_at, source: s.source }]));
  const adults = new Map<string, CodeAdult>();
  for (const c of (contacts.data ?? []) as any[]) {
    const key = c.person_id ?? `contact:${c.id}`;
    let a = adults.get(key);
    if (!a) {
      a = { key, personId: c.person_id ?? null, contactId: c.id, name: displayName(c.full_name ?? ""), children: [], guardian: false, canCollect: false, restricted: false, code: c.person_id ? codes.get(c.person_id) ?? null : null };
      adults.set(key, a);
    }
    a.children.push({ id: c.child_id, name: childName.get(c.child_id) ?? "", relationship: c.relationship?.trim() || null });
    a.guardian ||= Boolean(c.is_parent_guardian);
    a.canCollect ||= Boolean(c.can_pick_up) && !c.forbidden_access;
    a.restricted ||= Boolean(c.forbidden_access);
  }
  const out = Array.from(adults.values());
  out.forEach((a) => a.children.sort((x, y) => x.name.localeCompare(y.name)));
  out.sort((a, b) => a.name.localeCompare(b.name));
  return { state: "ready", adults: out };
}
