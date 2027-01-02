import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isRoleFreePath, loginKind, redirectForLogin, type LoginKind } from "@/lib/access";
import { ROLE_COOKIE, ROLE_TTL_SECONDS, makeRoleCookie, readRoleCookie } from "@/lib/supabase/role-cache";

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
//
// "/manifest.webmanifest" is the small file a phone reads when someone adds
// Earlydesk to their home screen (name, colours, icon). It holds nothing
// about the centre, and the phone asks for it without a session.
// "/pay/" is a family's payment page, opened from the signed link in an
// invoice email with nobody signed in. The page itself checks the link.
// "/whanau/accept" is the page a family opens from their invitation, before
// they have a login. It checks the invitation itself and creates nothing
// until the family presses Accept.
const PUBLIC_PATHS = ["/login", "/api/cron", "/staffroom", "/forgot-password", "/auth/confirm", "/reset-password", "/manifest.webmanifest", "/pay/", "/api/stripe/webhook", "/whanau/accept"];

// "/handbook" is the whānau handbook: one standalone page anyone with the
// link can read. It is matched EXACTLY (itself and what's under it), so a
// similar-looking address such as /handbook-admin or /handbooks is still
// behind sign-in. Its pages (src/app/handbook) show only the published copy,
// which they read as a signed-out visitor; the database refuses that
// visitor everything else. Opening it never unlocks any other page.
const HANDBOOK_PATH = "/handbook";
export function isHandbookPath(pathname: string): boolean {
  return pathname === HANDBOOK_PATH || pathname.startsWith(`${HANDBOOK_PATH}/`);
}

// "/first-aid/calendar/<link>" is the "Add to calendar" download in a staff
// member's first aid booking email. It is opened from a phone's mail app,
// usually signed out, so it needs no session: the link itself is the key,
// checked by the database (first_aid_calendar), and it only ever returns a
// calendar file with the course, provider, venue and times. Nothing under
// /first-aid other than /first-aid/calendar/ is open.
const FIRST_AID_CALENDAR_PATH = "/first-aid/calendar/";
export function isFirstAidCalendarPath(pathname: string): boolean {
  return pathname.startsWith(FIRST_AID_CALENDAR_PATH) && pathname.length > FIRST_AID_CALENDAR_PATH.length && !pathname.slice(FIRST_AID_CALENDAR_PATH.length).includes("/");
}

// "/update/<link>" is a staff member's own page from the private link in
// their monthly update email (0167): read, reply and sign, signed out. Like
// the calendar link, the link itself is the key, checked by the database on
// every read and action, and no cookie is read or set. "/vendor/pdfjs/" is
// the open-source PDF viewer those pages use to show a policy; it holds
// nothing about the centre.
export function isStaffLinkPath(pathname: string): boolean {
  return (pathname.startsWith("/update/") && pathname.length > "/update/".length) || pathname.startsWith("/vendor/pdfjs/");
}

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
  // The handbook is the same for everyone and needs no session at all, so
  // it is answered without reading, refreshing or setting any cookie.
  if (isHandbookPath(request.nextUrl.pathname) || isFirstAidCalendarPath(request.nextUrl.pathname) || isStaffLinkPath(request.nextUrl.pathname)) {
    return NextResponse.next({ request });
  }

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

  // Which pages this kind of login is shown. Management (admin, manager)
  // opens everything, as before. A kaiako login is kept to its own pages
  // (/my…) and sent there from anywhere else — including when a page's
  // form or button posts back, since those requests come through here too.
  // The records themselves are protected separately, by the database.
  // A family login (whānau) is kept to /whanau, and staff logins out of it.
  if (user && !isRoleFreePath(pathname)) {
    const role = await roleOf(supabase, user.id, request, supabaseResponse);
    const target = role ? redirectForLogin(role, pathname) : null;
    if (target) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = target;
      redirectUrl.search = "";
      const redirect = NextResponse.redirect(redirectUrl);
      // Keep any refreshed session cookies (and the role note) on the way.
      supabaseResponse.cookies.getAll().forEach((c: any) => redirect.cookies.set(c));
      return redirect;
    }
  }

  return supabaseResponse;
}

/** The signed-in person's role: from the short-lived signed note when it's
 * still good, otherwise from their own account record (one small read),
 * which is then noted for the next minute. Null when it couldn't be
 * read — the page then opens as normal and the database's own rules decide
 * what it can show. */
async function roleOf(supabase: any, userId: string, request: NextRequest, response: InstanceType<typeof NextResponse>): Promise<LoginKind | null> {
  const cached = await readRoleCookie(request.cookies.get(ROLE_COOKIE)?.value, userId).catch(() => null);
  if (cached) return cached;
  let role: LoginKind;
  try {
    const { data, error } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (error) return null;
    // No account record yet = the most limited login.
    role = loginKind((data as { role?: unknown } | null)?.role);
  } catch {
    return null;
  }
  const value = await makeRoleCookie(userId, role).catch(() => null);
  if (value) {
    response.cookies.set(ROLE_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: ROLE_TTL_SECONDS });
  }
  return role;
}
