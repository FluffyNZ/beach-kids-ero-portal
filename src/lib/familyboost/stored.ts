// Approved FamilyBoost statements (0108): numbering, what's stored, and
// whether the figures have moved on since. Pure.
import type { CentreDetails, FamilyStatement } from "@/lib/familyboost/statement";

export const FAMILYBOOST_TEMPLATE_KEY = "familyboost_statement";

export type StatementSnapshot = { v: 1; statement: FamilyStatement; centre: CentreDetails; replacesNumber: string | null; /** What the person approving it looked at and said was right. */ checked?: string[] };

export type StoredStatement = {
  id: string;
  quarterKey: string;
  billPayerId: string;
  number: string;
  version: number;
  replaces: string | null;
  status: "approved" | "sent" | "superseded";
  issuedDate: string;
  fees: number;
  subsidies: number;
  net: number;
  snapshot: StatementSnapshot;
  approvedAt: string;
  scheduledFor: string | null;
  sendAttempts: number;
  lastSendError: string | null;
  sentAt: string | null;
  sentToEmail: string | null;
  supersededAt: string | null;
  claimedAt: string | null;
  lastAttemptAt: string | null;
  scheduledBy: string | null;
  /** The address someone confirmed after it changed (0168); otherwise it's the one approved with the statement. */
  recipient: string | null;
};

export function storedFromRow(r: any): StoredStatement {
  return {
    id: r.id,
    quarterKey: r.quarter_key,
    billPayerId: r.bill_payer_id,
    number: r.statement_number,
    version: Number(r.version ?? 1),
    replaces: r.replaces ?? null,
    status: r.status,
    issuedDate: String(r.issued_date).slice(0, 10),
    fees: Number(r.fees),
    subsidies: Number(r.subsidies),
    net: Number(r.net_fees),
    snapshot: r.snapshot,
    approvedAt: r.approved_at,
    scheduledFor: r.scheduled_for ?? null,
    sendAttempts: Number(r.send_attempts ?? 0),
    lastSendError: r.last_send_error ?? null,
    sentAt: r.sent_at ?? null,
    sentToEmail: r.sent_to_email ?? null,
    supersededAt: r.superseded_at ?? null,
    claimedAt: r.send_claimed_at ?? null,
    lastAttemptAt: r.last_send_attempt_at ?? null,
    scheduledBy: r.scheduled_by ?? null,
    recipient: r.recipient_email ?? r.snapshot?.statement?.caregiver?.email ?? null,
  };
}

/** "FB-2026Q4-0007"; a corrected version adds "-2", "-3"… */
export function statementNumber(quarterKey: string, seq: number, version = 1): string {
  const base = `FB-${quarterKey.replace("-", "")}-${String(seq).padStart(4, "0")}`;
  return version > 1 ? `${base}-${version}` : base;
}

export function baseNumber(number: string): string {
  return number.replace(/^(FB-\d{4}Q[1-4]-\d{4})(-\d+)?$/, "$1");
}

/** The next sequence number for a quarter, from the numbers already used. */
export function nextSeq(used: string[], quarterKey: string): number {
  const prefix = `FB-${quarterKey.replace("-", "")}-`;
  const seqs = used.filter((n) => n.startsWith(prefix)).map((n) => Number(n.slice(prefix.length, prefix.length + 4))).filter((n) => Number.isFinite(n));
  return (seqs.length ? Math.max(...seqs) : 0) + 1;
}

const cents = (n: number) => Math.round(n * 100);

/** Whether today's figures differ from what was approved (amounts or children). */
export function changedSince(stored: StoredStatement, current: FamilyStatement | null): boolean {
  if (!current) return true;
  const a = stored.snapshot.statement;
  if (cents(a.net) !== cents(current.net) || cents(a.fees) !== cents(current.fees) || cents(a.subsidies) !== cents(current.subsidies)) return true;
  const kids = (s: FamilyStatement) => s.children.map((c) => `${c.childName}|${cents(c.fees)}|${cents(c.subsidies)}|${cents(c.net)}`).sort().join(";");
  return kids(a) !== kids(current) || a.caregiver.name !== current.caregiver.name;
}

export type StatementChange = { kind: "figures" | "caregiver" | "email" | "centre"; text: string };

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim() === (b ?? "").trim();
const sameEmail = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
const dollars = (n: number) => `$${n.toFixed(2)}`;

/**
 * What's different now from what was approved. One not sent yet is held for
 * anything that would be wrong on arrival: the fees, the caregiver, their
 * email or the centre's details. One already sent is only worth correcting
 * if its figures or names have moved.
 */
export function changesSince(st: StoredStatement, current: FamilyStatement | null, now: { email: string | null; centre: CentreDetails }): StatementChange[] {
  const was = st.snapshot.statement;
  const out: StatementChange[] = [];
  if (current && was.caregiver.name !== current.caregiver.name) out.push({ kind: "caregiver", text: `The caregiver's name was ${was.caregiver.name} and is now ${current.caregiver.name}.` });
  if (changedSince(st, current && { ...current, caregiver: was.caregiver })) out.push({ kind: "figures", text: current ? (cents(was.net) === cents(current.net) ? `The fees behind ${st.number} have changed, though the net total hasn't.` : `Net fees were ${dollars(was.net)} on ${st.number} and are now ${dollars(current.net)}.`) : `There are no charges this quarter any more (${st.number} says ${dollars(was.net)}).` });
  if (st.status === "sent") return out;
  if (!sameEmail(st.recipient, now.email)) out.push({ kind: "email", text: now.email ? `The email address has changed to ${now.email}${st.recipient ? ` (it was ${st.recipient})` : ""}.` : `The email address ${st.recipient} has been removed.` });
  const c = st.snapshot.centre;
  const labels: Array<[keyof CentreDetails, string]> = [["name", "name"], ["address", "service address"], ["licenceNumber", "licence number"], ["gstNumber", "GST number"], ["email", "email"], ["phone", "phone number"]];
  const moved = labels.filter(([k]) => !same(c[k] as string | null, now.centre[k] as string | null)).map(([, l]) => l);
  if (moved.length) out.push({ kind: "centre", text: `The centre's ${moved.join(" and ")} ${moved.length === 1 ? "has" : "have"} changed since ${st.number} was approved.` });
  return out;
}
