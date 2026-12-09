import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInboxAccess, loadConnection } from "@/lib/data/inbox";
import { encryptToken } from "@/lib/inbox/token-crypto";
import { exchangeGoogleCode, gmailGet, scopesAllowChanges } from "@/lib/inbox/google";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "inbox_oauth_state";

// Where Google sends the admin back after they approve (or cancel) access
// (gmail.modify: read, send, read/unread, archive, Trash — never permanent
// deletion). Saves the mailbox's sign-in, encrypted, and returns to Settings,
// where the admin then confirms which emails are shared before anything
// shows anywhere.
export async function GET(request: NextRequest) {
  const back = new URL("/settings/business-inbox", request.url);
  const fail = (message: string) => {
    const url = new URL(back);
    url.searchParams.set("error", message);
    const res = NextResponse.redirect(url);
    res.cookies.delete(STATE_COOKIE);
    return res;
  };

  const params = request.nextUrl.searchParams;
  if (params.get("error")) {
    return fail(params.get("error") === "access_denied" ? "Google sign-in was cancelled — nothing was connected." : `Google returned an error: ${params.get("error")}`);
  }
  const code = params.get("code");
  const state = params.get("state");
  const expected = request.cookies.get(STATE_COOKIE)?.value;
  if (!code || !state || !expected || state !== expected) {
    return fail("Couldn't verify the Google sign-in — please try connecting again.");
  }

  const access = await getInboxAccess();
  if (!access.canManage || !access.userId) return fail("Only an admin can connect the Business Inbox.");

  try {
    const redirectUri = new URL("/api/inbox/google/callback", request.url).toString();
    const tokens = await exchangeGoogleCode(code, redirectUri);
    if (!scopesAllowChanges(tokens.scope)) {
      return fail("Google didn't give Earlydesk the permission it needs. Connect again and leave “Read, compose and send emails…” ticked.");
    }
    if (!tokens.refreshToken) {
      return fail("Google didn't return a lasting sign-in. Remove Earlydesk from the Google account's third-party access, then connect again.");
    }
    const profile = await gmailGet<{ emailAddress: string }>(tokens.accessToken, "/profile");
    const email = String(profile.emailAddress ?? "").toLowerCase();
    if (!email) return fail("Google didn't say which mailbox was connected. Please try again.");

    const { row: existing, notReady } = await loadConnection();
    if (notReady) return fail("The Business Inbox database update (0082) isn't applied yet.");
    const sameMailbox = existing?.google_email?.toLowerCase() === email;

    const values: Record<string, unknown> = {
      id: true,
      google_email: email,
      refresh_token_encrypted: encryptToken(tokens.refreshToken),
      access_token_encrypted: encryptToken(tokens.accessToken),
      access_token_expires_at: tokens.expiresAt,
      scopes: tokens.scope,
      connected_at: new Date().toISOString(),
      connected_by: access.userId,
      status: "connected",
      last_error: null,
      last_attempt_at: null,
      last_synced_at: null,
      summary: null,
    };
    if (!sameMailbox) {
      // A different mailbox: what's shared must be confirmed again before
      // anyone sees anything from it.
      Object.assign(values, { view_mode: null, view_address: null, view_label_id: null, view_label_name: null, view_confirmed_at: null, view_confirmed_by: null });
    }
    const { error } = await createAdminClient().from("inbox_connection").upsert(values, { onConflict: "id" });
    if (error) return fail(`Connected to Google but couldn't save it: ${error.message}`);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Something went wrong connecting the mailbox.");
  }

  const ok = new URL(back);
  ok.searchParams.set("connected", "1");
  const res = NextResponse.redirect(ok);
  res.cookies.delete(STATE_COOKIE);
  return res;
}
