"use server";

import { createHash } from "crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { INVITATION_STATE_LABEL, maskEmail } from "@/lib/family/links";

// The invitation page (/whanau/accept), opened signed out from the link in
// an invitation. The secret in the link is checked against the stored hash;
// nothing is created until the family presses Accept, and the login is
// always for exactly the email the centre has on the child's record (never
// one the family types). The family chooses their own password through the
// same one-time link as staff logins; Earlydesk never sees it.

const TOKEN = /^[A-Za-z0-9_-]{40,64}$/;

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export type InvitationView = { state: "ok"; email: string } | { state: "problem"; message: string };

async function lookup(token: string): Promise<{ state: string; email: string | null }> {
  if (!TOKEN.test(token) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { state: "unknown", email: null };
  const { data, error } = await createAdminClient().rpc("family_invitation_lookup", { p_token_hash: hashOf(token) });
  if (error) return { state: "unknown", email: null };
  const row = Array.isArray(data) ? data[0] : data;
  return { state: row?.state ?? "unknown", email: row?.email ?? null };
}

export async function getInvitation(token: string): Promise<InvitationView> {
  const r = await lookup(token);
  if (r.state === "ok" && r.email) return { state: "ok", email: maskEmail(r.email) };
  return { state: "problem", message: INVITATION_STATE_LABEL[r.state] ?? INVITATION_STATE_LABEL.unknown };
}

export type AcceptResult = { ok: true; next: string; message: string } | { ok: false; error: string };

export async function acceptInvitation(token: string): Promise<AcceptResult> {
  const r = await lookup(token);
  if (r.state !== "ok" || !r.email) return { ok: false, error: INVITATION_STATE_LABEL[r.state] ?? INVITATION_STATE_LABEL.unknown };
  const email = r.email;
  const admin = createAdminClient();

  // An existing login for that exact email: a family login (a sibling's
  // invitation) is used as it is; a staff login is never turned into one.
  const { data: existing } = await admin.from("profiles").select("id, role, active").ilike("email", email.replace(/[%_\\]/g, "\\$&")).limit(2);
  const rows = (existing ?? []) as Array<{ id: string; role: string; active: boolean }>;
  if (rows.some((p) => p.role !== "whanau")) return { ok: false, error: "This email address already has a Beach Kids staff login, so it can't be used for the family app. Please contact the centre." };
  let profileId = rows[0]?.id ?? null;
  let created = false;
  if (profileId && rows[0].active === false) return { ok: false, error: INVITATION_STATE_LABEL.link_stopped };

  if (!profileId) {
    const made = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { family: true } });
    if (made.error || !made.data?.user) return { ok: false, error: "Your login couldn't be set up just now. Nothing was changed. Please try again." };
    profileId = made.data.user.id as string;
    created = true;
    const { data: saved, error } = await admin.from("profiles").upsert({ id: profileId, full_name: email.split("@")[0], email, role: "whanau", staff_id: null, active: true }, { onConflict: "id" }).select("id");
    if (error || !saved?.length) {
      await admin.auth.admin.deleteUser(profileId).catch(() => undefined);
      return { ok: false, error: "Your login couldn't be set up just now. Nothing was changed. Please try again." };
    }
  }

  const { error: acceptError } = await admin.rpc("family_invitation_accept", { p_token_hash: hashOf(token), p_profile_id: profileId });
  if (acceptError) {
    if (created) await admin.auth.admin.deleteUser(profileId).catch(() => undefined);
    return { ok: false, error: INVITATION_STATE_LABEL.link_stopped };
  }

  if (!created) return { ok: true, next: "/login?next=/whanau", message: "Done. Sign in with your email and password to see your tamariki." };
  // A new login: choose a password through the one-time link (as for staff).
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  const hashed = (data as { properties?: { hashed_token?: string } } | null)?.properties?.hashed_token;
  if (error || !hashed) return { ok: true, next: "/forgot-password", message: "Your login is ready. Use “Forgot password” with your email to choose a password." };
  return { ok: true, next: `${siteOrigin()}/auth/confirm?token_hash=${encodeURIComponent(hashed)}&type=recovery&next=/reset-password`, message: "Your login is ready. Next, choose a password." };
}

/** The family has read the privacy notice. */
export async function markFamilyNoticeSeen(): Promise<{ ok: boolean; error?: string }> {
  const { error } = await (createClient() as any).rpc("family_notice_seen");
  return error ? { ok: false, error: "That didn't save. Please try again." } : { ok: true };
}
