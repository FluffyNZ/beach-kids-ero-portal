// Where each family account sits on Fees → FamilyBoost, and what stops an
// approved statement being emailed. Pure, and the only place either is
// decided: the page, Send now, Schedule, retries and the scheduler all use it.
import type { CentreDetails, FamilyStatement } from "@/lib/familyboost/statement";
import type { StatementChange, StoredStatement } from "@/lib/familyboost/stored";

export type FamilyBoostGroup = "approve" | "review" | "delivery" | "none";

export type GroupInput = {
  current: FamilyStatement | null;
  stored: StoredStatement | null;
  changes: StatementChange[];
  /** FamilyBoost statements are switched off for the family. */
  optedOut: boolean;
};

const blocks = (s: FamilyStatement | null) => (s?.issues ?? []).filter((i) => i.level === "block");

/** Every account is in exactly one group. */
export function groupOf(r: GroupInput): FamilyBoostGroup {
  if (r.stored) {
    const open = blocks(r.current).filter((i) => r.stored!.status !== "sent" || i.kind !== "centre");
    return r.changes.length || open.length ? "review" : "delivery";
  }
  if (r.optedOut || !r.current) return "none";
  return r.current.status === "ready" ? "approve" : r.current.status === "review" ? "review" : "none";
}

export type Loaded = {
  /** Each is false when that part couldn't be read. Nothing is assumed: the email waits. */
  preferences: boolean;
  centre: boolean;
  history: boolean;
  calendar: boolean;
};

export type Hold = { kind: "missing" | "version" | "changed" | "issue" | "email" | "opted_out"; text: string };

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/;
export const isEmail = (v: string | null | undefined) => EMAIL.test((v ?? "").trim());

/** What couldn't be read, in words; null when everything was. */
export function notLoaded(l: Loaded): string | null {
  const gone = [!l.centre && "the centre's details", !l.history && "the fees before Earlydesk", !l.calendar && "the centre's calendar"].filter(Boolean) as string[];
  return gone.length ? `Earlydesk couldn't read ${gone.join(" or ")}, so the figures can't be checked. Try again shortly.` : null;
}

/** Everything in the way of emailing an approved statement right now. Empty means it can go. */
export function holdsOn(r: GroupInput & { email: string | null; loaded: Loaded }): Hold[] {
  const out: Hold[] = [];
  const gone = notLoaded(r.loaded);
  if (gone) out.push({ kind: "missing", text: gone });
  if (!r.stored || r.stored.status === "superseded") return [...out, { kind: "version", text: "There's no approved statement to send." }];
  for (const c of r.changes) out.push({ kind: "changed", text: c.text });
  for (const i of blocks(r.current)) out.push({ kind: "issue", text: i.text });
  if (!r.email) out.push({ kind: "email", text: "No email address on the family account. Download the PDF and give it to them." });
  else if (!isEmail(r.email)) out.push({ kind: "email", text: `${r.email} isn't a working email address. Fix it on the family account.` });
  if (r.optedOut) out.push({ kind: "opted_out", text: "FamilyBoost statements are switched off in their Billing & payment settings. The PDF is still here to download." });
  else if (!r.loaded.preferences) out.push({ kind: "missing", text: "Earlydesk couldn't check whether this family has FamilyBoost statements switched off. Nothing is sent until it can." });
  return out;
}

/** How a send that didn't finish is remembered on the statement, in its last error. */
export const HELD = "Held: ";
export const UNCONFIRMED = "Not confirmed: ";
export const CLAIM_STALE_MINUTES = 10;
/** The email service remembers a send for a day, so trying again within that can't reach the family twice. */
export const SAFE_RETRY_HOURS = 23;

export type SendState = "ready" | "sending" | "held" | "failed" | "unconfirmed";

export function sendState(st: Pick<StoredStatement, "lastSendError" | "claimedAt">, now: Date): SendState {
  if (st.claimedAt) return now.getTime() - new Date(st.claimedAt).getTime() < CLAIM_STALE_MINUTES * 60_000 ? "sending" : "unconfirmed";
  if (!st.lastSendError) return "ready";
  return st.lastSendError.startsWith(UNCONFIRMED) ? "unconfirmed" : st.lastSendError.startsWith(HELD) ? "held" : "failed";
}

/** An unconfirmed send is safe to repeat only while the email service still remembers it. */
export function safeToRepeat(st: Pick<StoredStatement, "lastAttemptAt" | "claimedAt">, now: Date): boolean {
  const at = st.claimedAt ?? st.lastAttemptAt;
  return Boolean(at) && now.getTime() - new Date(at!).getTime() < SAFE_RETRY_HOURS * 3_600_000;
}

export type { CentreDetails };
