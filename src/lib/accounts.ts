// The rules for who can sign in (Settings → Users & access). Pure and
// client-safe: the form uses them to explain a problem before saving, and
// the server checks them again before anything changes.

import type { AccessRole } from "@/lib/access";

export type AccountView = {
  id: string;
  name: string;
  email: string;
  role: AccessRole;
  /** The staff member this login belongs to, if any. */
  staffId: string | null;
  staffName: string | null;
  /** False once sign-in has been turned off. */
  active: boolean;
  isYou: boolean;
  /** When they last signed in — null if never, undefined if unknown. */
  lastSignIn?: string | null;
};

export type StaffOption = { id: string; name: string; email: string | null; current: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES: AccessRole[] = ["admin", "manager", "kaiako"];

export function normaliseEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function staffProblem(role: AccessRole, staffId: string | null, staff: StaffOption[], accounts: AccountView[], exceptAccountId: string | null): string | null {
  if (role === "kaiako" && !staffId) return "Choose which staff member this kaiako login is for.";
  if (!staffId) return null;
  const person = staff.find((s) => s.id === staffId);
  if (!person) return "That staff member couldn't be found. Refresh the page and try again.";
  if (!person.current) return `${person.name} is marked as a former staff member, so they can't have a login.`;
  const taken = accounts.find((a) => a.staffId === staffId && a.id !== exceptAccountId);
  if (taken) return `${person.name} already has a login (${taken.email}).`;
  return null;
}

/** What's wrong with a new login, or null when it can be created. */
export function checkNewLogin(input: { email: string; role: string; staffId: string | null; staff: StaffOption[]; accounts: AccountView[] }): string | null {
  const email = normaliseEmail(input.email);
  if (!EMAIL.test(email)) return "Enter the email address they'll sign in with.";
  if (!ROLES.includes(input.role as AccessRole)) return "Choose what this login can do.";
  if (input.accounts.some((a) => normaliseEmail(a.email) === email)) return "There's already a login with that email address.";
  return staffProblem(input.role as AccessRole, input.staffId, input.staff, input.accounts, null);
}

/** What's wrong with a change to an existing login, or null when it's fine.
 * Guards against locking the centre out: nobody changes their own access,
 * and there is always at least one admin who can sign in. */
export function checkAccountChange(input: {
  target: AccountView;
  next: { role: string; staffId: string | null; active: boolean };
  staff: StaffOption[];
  accounts: AccountView[];
}): string | null {
  const { target, next } = input;
  if (!ROLES.includes(next.role as AccessRole)) return "Choose what this login can do.";
  const role = next.role as AccessRole;
  if (target.isYou && role !== target.role) return "You can't change your own access. Ask another admin to do it.";
  if (target.isYou && !next.active) return "You can't turn off your own sign-in.";
  const wasWorkingAdmin = target.role === "admin" && target.active;
  const staysWorkingAdmin = role === "admin" && next.active;
  if (wasWorkingAdmin && !staysWorkingAdmin) {
    const otherAdmins = input.accounts.filter((a) => a.id !== target.id && a.role === "admin" && a.active).length;
    if (otherAdmins === 0) return "This is the only admin login. Make someone else an admin first, so the centre isn't locked out.";
  }
  // A login that's being switched off keeps whatever link it had.
  if (!next.active) return null;
  return staffProblem(role, next.staffId, input.staff, input.accounts, target.id);
}

/** "Signed in 3 Dec", "Hasn't signed in yet", or null when unknown. */
export function lastSignInLabel(value: string | null | undefined): string | null {
  if (value === undefined) return null;
  if (!value) return "Hasn't signed in yet";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `Last signed in ${new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" }).format(d)}`;
}
