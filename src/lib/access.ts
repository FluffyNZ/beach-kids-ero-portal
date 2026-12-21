// Who can open what. Pure and client-safe: the sign-in gate (middleware),
// the menus and Settings all read the same rules from here.
//
// Three kinds of login:
//   admin, manager — "management": the whole of Earlydesk.
//   kaiako         — teaching staff: their own small area under /my.
//
// The database enforces the same split on the records themselves
// (migration 0096), so this file decides which PAGES a login is shown, not
// which records it could reach if it went looking.

export type AccessRole = "admin" | "manager" | "kaiako";

export const ROLE_LABEL: Record<AccessRole, string> = { admin: "Admin", manager: "Manager", kaiako: "Kaiako" };

export const ROLE_SUMMARY: Record<AccessRole, string> = {
  admin: "Everything, including staff pay, contracts and confidential notes, fees and payments, and who can sign in.",
  manager: "Everyday running of the centre. Staff pay and confidential notes are hidden, policies are view-only, and suppliers can't be added or edited.",
  kaiako: "Their own pages only: today's children (allergies, who may collect, contacts), the published roster, and their own leave requests. No fees, family accounts, emails or staff records.",
};

/** Anything that isn't a known management role is treated as kaiako — the
 * most limited login — so a missing or unexpected value never widens access. */
export function accessRole(value: unknown): AccessRole {
  return value === "admin" || value === "manager" ? value : "kaiako";
}

export function isManagementRole(value: unknown): boolean {
  const r = accessRole(value);
  return r === "admin" || r === "manager";
}

/** Where a kaiako login lands. */
export const KAIAKO_HOME = "/my";

/** Pages a kaiako login may open (each also covers its sub-pages). */
const KAIAKO_PATHS = ["/my"];

/** Pages that never need a role (sign-in, password reset, the PIN contacts
 * page, scheduled jobs with their own secret, and the install details). */
const ROLE_FREE_PATHS = ["/login", "/forgot-password", "/reset-password", "/auth/", "/staffroom", "/api/cron", "/api/stripe/webhook", "/manifest.webmanifest", "/pay/", "/whanau/accept", "/handbook", "/first-aid/calendar/"];

function covers(prefix: string, pathname: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
}

export function isRoleFreePath(pathname: string): boolean {
  return ROLE_FREE_PATHS.some((p) => covers(p, pathname));
}

export function kaiakoCanOpen(pathname: string): boolean {
  return isRoleFreePath(pathname) || KAIAKO_PATHS.some((p) => covers(p, pathname));
}

/** Where to send this login instead, or null when the page is theirs to open. */
export function redirectForRole(role: AccessRole, pathname: string): string | null {
  if (role !== "kaiako") return null;
  return kaiakoCanOpen(pathname) ? null : KAIAKO_HOME;
}

// ---------------------------------------------------------------------------
// Family logins (whānau access, stage B). A family login is a fourth kind
// of login that isn't staff at all: it opens only /whanau, and staff pages
// are never shown to it. It is kept out of AccessRole on purpose, so nothing
// that manages staff logins (Settings → Users & access) can offer it.

export type LoginKind = AccessRole | "whanau";

/** Like accessRole, but recognises a family login. */
export function loginKind(value: unknown): LoginKind {
  return value === "whanau" ? "whanau" : accessRole(value);
}

/** Where a family login lands. */
export const WHANAU_HOME = "/whanau";

/** The invitation page: opened signed out, from the link in an invitation. */
export const WHANAU_ACCEPT = "/whanau/accept";

/** Where to send this login instead, or null when the page is theirs to open.
 * Family logins are kept to /whanau; staff logins are kept out of it (they
 * go to their own home), except the invitation page, which anyone may open. */
export function redirectForLogin(kind: LoginKind, pathname: string): string | null {
  if (covers(WHANAU_ACCEPT, pathname)) return null;
  if (kind === "whanau") return isRoleFreePath(pathname) || covers(WHANAU_HOME, pathname) ? null : WHANAU_HOME;
  if (covers(WHANAU_HOME, pathname)) return kind === "kaiako" ? KAIAKO_HOME : "/dashboard";
  return redirectForRole(kind, pathname);
}
