import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// "/api/cron" is here deliberately: a Vercel Cron invocation carries no
// user session cookie at all, so it would otherwise always get redirected
// to /login and silently never run. That route (src/app/api/cron/*)
// enforces its own access control instead — a CRON_SECRET bearer token
// checked inside the route — so this isn't a weaker version of the normal
// login wall, it's a different, narrower one for machine-to-machine calls.
//
// "/staffroom" is here for a similar reason: it's the PIN-protected contacts
// page for the staff-room tablet, which deliberately isn't signed in to the
// portal (so nobody can wander from it into the rest of the site). It
// enforces its own, separate PIN check on the server (see
// src/lib/staffroom/session.ts) and shows nothing — not even the contact
// data — until that passes. The normal login for everything else is
// unchanged.
//
// "/forgot-password", "/auth/confirm" and "/reset-password" are the password
// reset flow, which by definition runs for someone who can't sign in yet:
//   - /forgot-password only asks Supabase to email a reset link, and always
//     shows the same reply whether or not the email has an account.
//   - /auth/confirm swaps the emailed one-time link for a session (Supabase
//     checks the link; nothing is granted without a valid one).
//   - /reset-password refuses to change anything unless that session exists
//     (it checks for itself, so an expired link gets a clear message rather
//     than a silent bounce to /login).
const PUBLIC_PATHS = ["/login", "/api/cron", "/staffroom", "/forgot-password", "/auth/confirm", "/reset-password"];

// "/" (exactly — not every path, which a prefix match on "/" would be) is
// the public homepage. Signed-out visitors see it; signed-in staff are sent
// straight on to /dashboard, as before.
const HOME_PATH = "/";

// Supabase keeps the session in cookies named sb-<project>-auth-token
// (split into .0, .1 … when long). No such cookie means nobody is signed
// in, so the homepage can be served without asking Supabase first.
const AUTH_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;
export function hasAuthCookie(request: NextRequest) {
  return request.cookies.getAll().some(({ name }: { name: string }) => AUTH_COOKIE.test(name));
}

export async function updateSession(request: NextRequest) {
  // Fast path for first-time visitors to the homepage: no session cookie,
  // so there is no session to refresh and no one to redirect.
  if (request.nextUrl.pathname === HOME_PATH && !hasAuthCookie(request)) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: any[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // IMPORTANT: this call refreshes the session cookie. Do not remove it or
  // add logic between client creation and this call.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublicPath = pathname === HOME_PATH || PUBLIC_PATHS.some((path) => pathname.startsWith(path));

  if (!user && !isPublicPath) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  if (user && (pathname === "/login" || pathname === HOME_PATH)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/dashboard";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  return supabaseResponse;
}
