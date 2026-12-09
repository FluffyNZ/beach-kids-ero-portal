import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getInboxAccess, loadConnection } from "@/lib/data/inbox";
import { buildGoogleAuthUrl } from "@/lib/inbox/google";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "inbox_oauth_state";

// "Connect with Google" / "Reconnect with Google" in Settings → Business Inbox.
// Admins only. Sends the browser to Google's own sign-in page — the
// mailbox's password is typed there, never into Earlydesk — asking for
// gmail.modify (read, send, mark read/unread, archive, Trash; never
// permanent deletion). Reconnecting a read-only mailbox upgrades it.
export async function GET(request: NextRequest) {
  const back = new URL("/settings/business-inbox", request.url);
  const access = await getInboxAccess();
  if (!access.canManage) {
    back.searchParams.set("error", "Only an admin can connect the Business Inbox.");
    return NextResponse.redirect(back);
  }

  // Reconnecting: suggest the account that's already connected, so the
  // right mailbox is picked in Google's account chooser.
  let hint: string | null = null;
  try {
    hint = (await loadConnection()).row?.google_email ?? null;
  } catch {
    /* no hint */
  }

  const state = randomUUID();
  const redirectUri = new URL("/api/inbox/google/callback", request.url).toString();
  let url: string;
  try {
    url = buildGoogleAuthUrl(redirectUri, state, hint);
  } catch (err) {
    back.searchParams.set("error", err instanceof Error ? err.message : "Couldn't start the Google sign-in.");
    return NextResponse.redirect(back);
  }
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
