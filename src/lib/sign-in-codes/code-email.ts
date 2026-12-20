import "server-only";
import { createClient } from "@/lib/supabase/server";
import { canManageSignInCodes, codesNotReady } from "@/lib/data/sign-in-codes";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { displayName } from "@/lib/name-format";
import { nzTodayDateString } from "@/lib/utils";

// "Your sign-in code" email (0145 follow-up): one adult, their own code, their own address.
// Admin logins only (codes are admin-only). Everything here is worked out from the records each
// time; the code itself is never read here (only when the email is actually sent).

export type CodeEmailFacts = {
  personId: string;
  name: string;
  firstName: string;
  email: string | null;
  /** First names of the children they collect. */
  children: string[];
  hasCode: boolean;
  /** Why the email can't go, in plain words. Empty when it can. */
  problems: string[];
  centre: { name: string; phone: string | null; email: string | null; address: string | null };
};

export type CodeEmailData = { state: "not_authorised" } | { state: "needs_update" } | { state: "not_found" } | { state: "ready"; facts: CodeEmailFacts };

const low = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;
const names = (l: string[]) => (l.length <= 1 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

export async function getCodeEmail(personId: string): Promise<CodeEmailData> {
  if (!(await canManageSignInCodes())) return { state: "not_authorised" };
  const db = createClient() as any;
  const status = await db.rpc("sign_in_code_status");
  if (status.error) return codesNotReady(status.error.message) ? { state: "needs_update" } : { state: "not_found" };
  const { data: person } = await db.from("whanau_people").select("id, full_name, email").eq("id", personId).maybeSingle();
  if (!person) return { state: "not_found" };
  const { data: mine } = await db.from("child_contacts").select("id, child_id, full_name, email, can_pick_up, forbidden_access, conditional_access").eq("person_id", personId);
  const contacts = (mine ?? []) as any[];
  const kidIds = Array.from(new Set(contacts.map((c) => c.child_id)));
  const { data: kids } = kidIds.length ? await db.from("children").select("id, full_name, preferred_name, status").in("id", kidIds) : { data: [] };
  const current = new Map(((kids ?? []) as any[]).filter((k) => k.status === "active").map((k) => [k.id, k]));
  const live = contacts.filter((c) => current.has(c.child_id));
  const collects = live.filter((c) => c.can_pick_up && !c.forbidden_access);
  const today = nzTodayDateString();
  const { data: restr } = live.length ? await db.from("child_access_restrictions").select("contact_id, covers_information, ends_on, archived_at").in("contact_id", live.map((c) => c.id)) : { data: [] };
  const restricted = live.some((c) => c.forbidden_access) || ((restr ?? []) as any[]).some((r) => !r.archived_at && r.covers_information && (!r.ends_on || r.ends_on >= today));
  const emails = Array.from(new Set([low(person.email), ...live.map((c) => low(c.email))].filter(Boolean)));
  const email = emails.length === 1 ? emails[0] : null;
  // Is the address anyone else's too? Any contact with it that isn't this person makes it shared.
  const { data: same } = email ? await db.from("child_contacts").select("id, person_id, full_name").ilike("email", email) : { data: [] };
  const shared = ((same ?? []) as any[]).some((c) => c.person_id !== personId);
  const hasCode = ((status.data ?? []) as any[]).some((s) => s.person_id === personId);
  const problems = [
    !hasCode ? "They don't have a sign-in code on file." : null,
    restricted ? "An access restriction is on file for this person, so no code is sent." : null,
    live.some((c) => c.conditional_access) ? "Conditions are noted against this person's pick-up or access, so no code is sent." : null,
    !collects.length ? "They aren't on the pick-up list for a current child." : null,
    emails.length === 0 ? "There's no email address on file for them." : null,
    emails.length > 1 ? "They have more than one email address on file. Make it one address first." : null,
    email && shared ? "This email address is on file for someone else too, so it isn't private to them." : null,
  ].filter((x): x is string => Boolean(x));
  const settings = await getBillingSettings(db).catch(() => null);
  const kidNames = Array.from(new Set(collects.map((c) => { const k = current.get(c.child_id); return first(String(k.preferred_name || k.full_name)); }))).sort();
  return {
    state: "ready",
    facts: {
      personId, name: displayName(person.full_name ?? ""), firstName: first(displayName(person.full_name ?? "")), email, children: kidNames, hasCode, problems,
      centre: { name: "Beach Kids Waihi", phone: settings?.phone || null, email: settings?.email || null, address: settings?.address || null },
    },
  };
}

export const childNamesFor = (facts: CodeEmailFacts) => names(facts.children);
