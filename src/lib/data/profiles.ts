import "server-only";
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { isManagementRole } from "@/lib/access";

// Per-request memo (React's server `cache`): the layout, the page and the
// data helpers all ask "who is signed in?", and each ask used to be two more
// round trips to Supabase. This is NOT a shared cache — it lasts for one
// request only, so nothing is ever served to a different person.
const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

/**
 * Small management team (v1: one login) — cheap to load in full and look
 * up by id in memory rather than relying on PostgREST embed/FK-name
 * guessing for every query that needs a display name.
 */
export const getProfilesMap = perRequest(async function getProfilesMap(): Promise<Map<string, { id: string; full_name: string }>> {
  const supabase = createClient();
  const { data } = await supabase.from("profiles").select("id, full_name");
  const map = new Map<string, { id: string; full_name: string }>();
  (data ?? []).forEach((p) => map.set(p.id, { id: p.id, full_name: p.full_name }));
  return map;
});

export const getCurrentProfile = perRequest(async function getCurrentProfile() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  // Fails closed: a signed-in person with no account record yet is treated
  // as the most limited login ("kaiako", with no staff link), never as
  // management.
  return data ?? { id: user.id, full_name: user.email ?? "Staff", email: user.email ?? "", role: "kaiako" as const, staff_id: null };
});

/** True for admin and manager logins — the whole of Earlydesk. False for a
 * kaiako login, a login with no account record, and nobody signed in. */
export async function isManagementLogin(): Promise<boolean> {
  const profile = await getCurrentProfile();
  return isManagementRole(profile?.role) && Boolean(profile);
}

/** For server actions that do something outside the database's own rules
 * (sending an email, calling another service): refuses unless a management
 * login is asking. Returns a message to show, or null when it's fine. */
export async function managementOnly(): Promise<string | null> {
  return (await isManagementLogin()) ? null : "This needs a manager or admin login.";
}

/**
 * Whether the CURRENT logged-in user is "authorised management" for the
 * purposes of the Staff section's pay/contract/confidential-notes
 * restriction — profiles.role === "admin". Every other login is the
 * restricted tier.
 *
 * IMPORTANT caveat, worth re-reading before relying on this anywhere new:
 * Beach Kids currently runs on ONE SHARED LOGIN for the whole team (see the
 * comments on updateStaffPublishPermission in lib/actions/staff.ts and the
 * same note elsewhere in this app). That means this check is real,
 * server-side enforcement against whatever `profiles` row that one login
 * resolves to — it is NOT yet a per-person permission, because there is
 * only one person's worth of login to check. It stops a logged-out
 * attacker and stops the UI from ever being handed restricted data to
 * render, which is strictly more real than hiding a few form fields in the
 * browser — but it does not yet stop one Beach Kids staff member who knows
 * the shared password from seeing another staff member's pay rate. That
 * only becomes a real per-person restriction once separate logins exist.
 */
export async function isAuthorisedManagement(): Promise<boolean> {
  const profile = await getCurrentProfile();
  return profile?.role === "admin";
}
