import "server-only";

// Google sign-in and the Gmail API for the Business Inbox.
//
// Permission asked for: gmail.modify — read, send, mark read/unread,
// archive and move to Trash. It does NOT include permanent deletion (that
// needs Google's separate full-access permission, which Earlydesk never
// asks for), so nothing Earlydesk does can delete an email for good.
//
// Every change goes through gmailPost(), which only allows the handful of
// Gmail endpoints Earlydesk uses (see ALLOWED_POSTS). Reading a message
// through the API does not by itself mark it read.
//
// Mailboxes connected before this change have only gmail.readonly: they
// still read fine, and an admin is asked to reconnect to allow the rest.
//
// Needs, as Vercel environment variables:
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET — from the Google Cloud OAuth
//     client (Web application) whose authorised redirect URI is exactly
//     https://www.earlydesk.nz/api/inbox/google/callback
//     (the connect/callback routes build it from the address the site is
//     served on; earlydesk.nz redirects to www.earlydesk.nz, so it's www).
//   INBOX_TOKEN_ENCRYPTION_KEY — see lib/inbox/token-crypto.ts

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

/** Whether a saved connection's permissions allow sending and changes. */
export function scopesAllowChanges(scopes: string | null | undefined): boolean {
  return (scopes ?? "").split(/\s+/).includes(GMAIL_MODIFY_SCOPE);
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

/** Google no longer accepts the saved sign-in (revoked, password changed,
 * expired) — someone needs to click Reconnect mailbox. */
export class GoogleReconnectNeeded extends Error {}
/** A passing problem (network, Google busy). Try again later. */
export class GmailError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.INBOX_TOKEN_ENCRYPTION_KEY);
}

function config() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Google sign-in isn't set up yet: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET need adding in Vercel.");
  }
  return { clientId, clientSecret };
}

export function buildGoogleAuthUrl(redirectUri: string, state: string, loginHint?: string | null): string {
  const { clientId } = config();
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GMAIL_MODIFY_SCOPE);
  // offline + consent: Google returns a refresh token every time, so the
  // inbox keeps working without anyone signing in again.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account");
  url.searchParams.set("state", state);
  if (loginHint) url.searchParams.set("login_hint", loginHint);
  return url.toString();
}

export type GoogleTokens = { accessToken: string; refreshToken: string | null; expiresAt: string; scope: string };

async function tokenRequest(body: Record<string, string>): Promise<any> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
      cache: "no-store",
    });
  } catch {
    throw new GmailError("Couldn't reach Google just now.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (json?.error === "invalid_grant" || json?.error === "unauthorized_client") {
      throw new GoogleReconnectNeeded("Google no longer accepts Earlydesk's sign-in for this mailbox.");
    }
    throw new GmailError(`Google sign-in failed (${json?.error_description || json?.error || res.status}).`, res.status);
  }
  return json;
}

export async function exchangeGoogleCode(code: string, redirectUri: string): Promise<GoogleTokens> {
  const { clientId, clientSecret } = config();
  const json = await tokenRequest({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (Number(json.expires_in) || 3600) * 1000).toISOString(),
    scope: String(json.scope ?? ""),
  };
}

export async function refreshGoogleToken(refreshToken: string): Promise<{ accessToken: string; expiresAt: string }> {
  const { clientId, clientSecret } = config();
  const json = await tokenRequest({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" });
  return { accessToken: json.access_token, expiresAt: new Date(Date.now() + (Number(json.expires_in) || 3600) * 1000).toISOString() };
}

/** Tells Google to forget Earlydesk's access (on Disconnect). Best effort. */
export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      cache: "no-store",
    });
  } catch {
    /* the saved tokens are deleted either way */
  }
}

/** GET only — see the note at the top of this file. */
export async function gmailGet<T = any>(accessToken: string, path: string, params?: Record<string, string | string[] | number | undefined>): Promise<T> {
  const url = new URL(GMAIL_API + path);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined) continue;
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else url.searchParams.set(k, String(v));
  }
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: "GET", headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  } catch {
    throw new GmailError("Couldn't reach Gmail just now.");
  }
  if (res.status === 401) throw new GoogleReconnectNeeded("Gmail no longer accepts Earlydesk's sign-in for this mailbox.");
  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? "";
    if (/insufficient|PERMISSION_DENIED|forbidden/i.test(String(reason))) {
      throw new GoogleReconnectNeeded("Earlydesk doesn't have permission to read this mailbox any more.");
    }
    throw new GmailError(`Gmail refused the request (${reason || 403}).`, 403);
  }
  if (res.status === 404) throw new GmailError("Not found in Gmail.", 404);
  if (!res.ok) throw new GmailError(`Gmail is having trouble (${res.status}).`, res.status);
  return (await res.json()) as T;
}

// The only changes Earlydesk makes. No delete / batchDelete, no labels or
// settings changes, no filters, no forwarding rules.
const ALLOWED_POSTS: RegExp[] = [
  /^\/messages\/send$/,
  /^\/messages\/batchModify$/,
  /^\/messages\/[0-9a-z]+\/trash$/i,
  /^\/messages\/[0-9a-z]+\/untrash$/i,
];

export async function gmailPost<T = any>(accessToken: string, path: string, body: unknown): Promise<T> {
  if (!ALLOWED_POSTS.some((re) => re.test(path))) throw new Error(`Earlydesk doesn't make this change to Gmail (${path}).`);
  let res: Response;
  try {
    res = await fetch(GMAIL_API + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });
  } catch {
    throw new GmailError("Couldn't reach Gmail just now.");
  }
  if (res.status === 401) throw new GoogleReconnectNeeded("Gmail no longer accepts Earlydesk's sign-in for this mailbox.");
  if (res.status === 403) {
    const b = await res.json().catch(() => ({}));
    const reason = b?.error?.errors?.[0]?.reason ?? b?.error?.status ?? "";
    if (/insufficient|PERMISSION_DENIED|forbidden/i.test(String(reason))) {
      throw new GoogleReconnectNeeded("Earlydesk needs the new Gmail permission — an admin needs to reconnect the mailbox.");
    }
    throw new GmailError(`Gmail refused the change (${reason || 403}).`, 403);
  }
  if (res.status === 404) throw new GmailError("Not found in Gmail.", 404);
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new GmailError(`Gmail couldn't do that (${b?.error?.message ?? res.status}).`, res.status);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}
