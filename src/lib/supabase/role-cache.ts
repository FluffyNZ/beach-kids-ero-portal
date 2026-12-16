// A short-lived, signed note of the signed-in person's role, kept in a
// cookie so the sign-in gate doesn't have to ask the database "what kind of
// login is this?" on every single click.
//
// It is only a hint for which PAGES to show. The records themselves are
// protected by the database (migration 0096), which never reads this cookie.
// The note is signed with a server-only secret and tied to one person and an
// expiry, so it can't be edited or reused by someone else; without the
// secret nothing is cached and the gate simply asks the database each time.

import { loginKind, type LoginKind } from "@/lib/access";

export const ROLE_COOKIE = "ed-role";
/** How long a cached role is trusted before the gate asks again. Short, so
 * a change made in Settings → Users & access shows up within a minute. */
export const ROLE_TTL_SECONDS = 60;

function secret(): string | null {
  const s = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.CRON_SECRET;
  return s && s.length >= 16 ? s : null;
}

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sign(payload: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(`earlydesk-role-cache:${key}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(payload)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The cookie value for this person and role, or null when there's no secret to sign with. */
export async function makeRoleCookie(userId: string, role: LoginKind, nowMs: number = Date.now()): Promise<string | null> {
  const key = secret();
  if (!key) return null;
  const expires = Math.floor(nowMs / 1000) + ROLE_TTL_SECONDS;
  const payload = `${userId}.${role}.${expires}`;
  return `${payload}.${await sign(payload, key)}`;
}

/** The cached role, only if the note is intact, belongs to this person and hasn't expired. */
export async function readRoleCookie(value: string | undefined | null, userId: string, nowMs: number = Date.now()): Promise<LoginKind | null> {
  const key = secret();
  if (!key || !value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [uid, role, expires, mac] = parts;
  if (uid !== userId) return null;
  if (role !== "admin" && role !== "manager" && role !== "kaiako" && role !== "whanau") return null;
  const exp = Number(expires);
  if (!Number.isFinite(exp) || exp * 1000 <= nowMs) return null;
  if (!sameText(mac, await sign(`${uid}.${role}.${expires}`, key))) return null;
  return loginKind(role);
}
