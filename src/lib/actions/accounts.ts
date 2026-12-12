"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getAccountsData } from "@/lib/data/accounts";
import { checkAccountChange, checkNewLogin, normaliseEmail } from "@/lib/accounts";
import { ROLE_LABEL, type AccessRole } from "@/lib/access";
import { getContactFromAddress, getResendClient } from "@/lib/email/resend-client";
import { isTestSender } from "@/lib/email/test-email";

// Adding and changing logins (Settings → Users & access).
//
// Every action here: (1) refuses unless an ADMIN login is asking, (2) reads
// the current accounts and staff again and re-checks the rules in
// lib/accounts.ts, and only then (3) uses the service key — the one place
// an account's access level, staff link or on/off switch can be changed
// (the database refuses those changes from any ordinary login).
//
// Nobody's password is ever set or seen here: a new person chooses their own
// through a one-time link.

export type AccountResult = { success: true; message: string } | { success: false; error: string };
export type LinkResult = { success: true; link: string; email: string } | { success: false; error: string };

const NOT_ADMIN = "Only an admin can add or change logins.";
const UUID = /^[0-9a-f-]{36}$/i;

async function adminContext() {
  const me = await getCurrentProfile();
  if (!me || me.role !== "admin" || (me as { active?: boolean }).active === false) return { error: NOT_ADMIN } as const;
  const data = await getAccountsData();
  if (!data || !data.canManage) return { error: NOT_ADMIN } as const;
  if (data.state === "needs_update") return { error: "Earlydesk needs a database update (0095 and 0096) before logins can be added or changed." } as const;
  if (data.state === "needs_key") return { error: "Logins can't be managed yet: the server's service key (SUPABASE_SERVICE_ROLE_KEY) isn't set in Vercel." } as const;
  return { me, data } as const;
}

function done() {
  revalidatePath("/settings");
}

/** The site's own address, for the link someone uses to choose a password. */
function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Creates a login for someone. They can't sign in until they've chosen a
 * password through a sign-in link (see createSignInLink). */
export async function createLogin(input: { email: string; role: string; staffId: string | null; name?: string }): Promise<AccountResult> {
  const ctx = await adminContext();
  if ("error" in ctx) return { success: false, error: ctx.error as string };
  const email = normaliseEmail(input.email);
  const staffId = input.staffId && UUID.test(input.staffId) ? input.staffId : null;
  const problem = checkNewLogin({ email, role: input.role, staffId, staff: ctx.data.staff, accounts: ctx.data.accounts });
  if (problem) return { success: false, error: problem };
  const role = input.role as AccessRole;
  const person = staffId ? ctx.data.staff.find((s) => s.id === staffId) : null;
  const name = (person?.name ?? input.name ?? "").replace(/\s+/g, " ").trim() || email.split("@")[0];

  const admin = createAdminClient();
  const created = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
  if (created.error || !created.data?.user) {
    const m = created.error?.message ?? "";
    if (/already|registered|exists/i.test(m)) return { success: false, error: "There's already a login with that email address." };
    return { success: false, error: "The login couldn't be created just now. Nothing was changed — try again." };
  }
  const userId = created.data.user.id as string;

  // The account record is made automatically as the most limited kind of
  // login; set what was asked for. If that fails, the brand-new login is
  // removed again so nothing half-made is left behind.
  const { data: saved, error } = await admin
    .from("profiles")
    .upsert({ id: userId, full_name: name, email, role, staff_id: staffId, active: true }, { onConflict: "id" })
    .select("id");
  if (error || !saved || saved.length === 0) {
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    return { success: false, error: /profiles_staff_id_key|duplicate/i.test(error?.message ?? "") ? "That staff member already has a login." : "The login couldn't be set up, so it wasn't created. Try again." };
  }

  done();
  return { success: true, message: `${name} now has a ${ROLE_LABEL[role]} login. Send them a sign-in link so they can choose a password.` };
}

/** Changes what a login can do, or which staff member it belongs to. */
export async function updateLogin(input: { userId: string; role: string; staffId: string | null }): Promise<AccountResult> {
  const ctx = await adminContext();
  if ("error" in ctx) return { success: false, error: ctx.error as string };
  const target = ctx.data.accounts.find((a) => a.id === input.userId);
  if (!target) return { success: false, error: "That login couldn't be found. Refresh the page." };
  const staffId = input.staffId && UUID.test(input.staffId) ? input.staffId : null;
  const problem = checkAccountChange({ target, next: { role: input.role, staffId, active: target.active }, staff: ctx.data.staff, accounts: ctx.data.accounts });
  if (problem) return { success: false, error: problem };

  const { data: saved, error } = await createAdminClient().from("profiles").update({ role: input.role, staff_id: staffId }).eq("id", target.id).select("id");
  if (error || !saved || saved.length === 0) {
    return { success: false, error: /profiles_staff_id_key|duplicate/i.test(error?.message ?? "") ? "That staff member already has a login." : "The change couldn't be saved. Try again." };
  }
  done();
  return { success: true, message: `Saved. ${target.name} is now ${ROLE_LABEL[input.role as AccessRole]}${staffId ? "" : input.role === "kaiako" ? "" : " (not linked to a staff record)"}.` };
}

/** Turns sign-in off or back on for one login. Turning it off takes effect
 * straight away (the database stops showing that login anything) and also
 * blocks new sign-ins. Nothing they recorded is removed. */
export async function setLoginActive(input: { userId: string; active: boolean }): Promise<AccountResult> {
  const ctx = await adminContext();
  if ("error" in ctx) return { success: false, error: ctx.error as string };
  const target = ctx.data.accounts.find((a) => a.id === input.userId);
  if (!target) return { success: false, error: "That login couldn't be found. Refresh the page." };
  const problem = checkAccountChange({ target, next: { role: target.role, staffId: target.staffId, active: input.active }, staff: ctx.data.staff, accounts: ctx.data.accounts });
  if (problem) return { success: false, error: problem };

  const admin = createAdminClient();
  const { data: saved, error } = await admin.from("profiles").update({ active: input.active }).eq("id", target.id).select("id");
  if (error || !saved || saved.length === 0) return { success: false, error: "The change couldn't be saved. Try again." };

  // Also stop (or allow) signing in at all. If this part fails the login
  // still sees nothing while it's off, so say so rather than undoing it.
  const banned = await admin.auth.admin.updateUserById(target.id, { ban_duration: input.active ? "none" : "876000h" });
  done();
  if (banned.error) {
    return {
      success: true,
      message: input.active
        ? `${target.name}'s login is switched on, but Earlydesk couldn't lift the sign-in block. Try turning it on again.`
        : `${target.name}'s login is switched off and sees nothing. Earlydesk couldn't also block the sign-in page for them — try turning it off again.`,
    };
  }
  return { success: true, message: input.active ? `${target.name} can sign in again.` : `${target.name} can no longer sign in. Their records are kept.` };
}

async function makeLink(userId: string): Promise<{ link: string; email: string; name: string } | { error: string }> {
  const ctx = await adminContext();
  if ("error" in ctx) return { error: ctx.error as string };
  const target = ctx.data.accounts.find((a) => a.id === userId);
  if (!target) return { error: "That login couldn't be found. Refresh the page." };
  if (!target.active) return { error: "This login is switched off. Turn it on first." };
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "recovery", email: target.email });
  const token = (data as { properties?: { hashed_token?: string } } | null)?.properties?.hashed_token;
  if (error || !token) return { error: "A sign-in link couldn't be made just now. Try again." };
  const link = `${siteOrigin()}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=recovery&next=/reset-password`;
  return { link, email: target.email, name: target.name };
}

/** A one-time link for this person to choose (or reset) their own password,
 * for the admin to pass on themselves. Making a new link replaces any
 * earlier one. */
export async function createSignInLink(userId: string): Promise<LinkResult> {
  const made = await makeLink(userId);
  if ("error" in made) return { success: false, error: made.error };
  return { success: true, link: made.link, email: made.email };
}

/** Emails that same one-time link to the person. Reports success only when
 * the sending service has accepted the email. */
export async function emailSignInLink(userId: string): Promise<AccountResult> {
  const made = await makeLink(userId);
  if ("error" in made) return { success: false, error: made.error };
  const from = getContactFromAddress();
  const first = made.name.split(" ")[0] || "there";
  const text = [
    `Kia ora ${first},`,
    "",
    "Beach Kids has set up an Earlydesk login for you. Use this link to choose your password:",
    "",
    made.link,
    "",
    "The link works once and expires soon. If it has expired, ask your manager for a new one.",
    "After choosing a password, sign in at earlydesk.nz with this email address.",
  ].join("\n");
  const html = `<p>Kia ora ${escapeHtml(first)},</p><p>Beach Kids has set up an Earlydesk login for you. Use this link to choose your password:</p><p><a href="${escapeHtml(made.link)}">Choose your Earlydesk password</a></p><p>The link works once and expires soon. If it has expired, ask your manager for a new one.<br>After choosing a password, sign in at earlydesk.nz with this email address.</p>`;
  try {
    const { data, error } = await getResendClient().emails.send({ from, to: [made.email], subject: "Choose your Earlydesk password", text, html });
    if (error || !data?.id) return { success: false, error: linkEmailProblem(error?.message ?? "", from, made.email) };
  } catch (e) {
    return { success: false, error: linkEmailProblem(e instanceof Error ? e.message : "", from, made.email) };
  }
  return { success: true, message: `Sign-in link emailed to ${made.email}.` };
}

/** Why the email didn't go, and what to do instead. */
function linkEmailProblem(message: string, from: string, to: string): string {
  const fallback = "Use \"Get link\" and send it to them yourself instead.";
  if (isTestSender(from) && /testing emails|verify a domain|own email address/i.test(message)) {
    return `The email to ${to} wasn't sent: Earlydesk is still using the email service's test sender, which only delivers to the sending account's own address. ${fallback}`;
  }
  if (/RESEND_API_KEY|api key|unauthori[sz]ed/i.test(message)) return `The email to ${to} wasn't sent: Earlydesk's email sending isn't set up. ${fallback}`;
  return `The email to ${to} wasn't sent. ${fallback}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
