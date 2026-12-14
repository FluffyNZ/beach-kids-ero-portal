// Approved FamilyBoost statements (0108): numbering, what's stored, and
// whether the figures have moved on since. Pure.
import type { CentreDetails, FamilyStatement } from "@/lib/familyboost/statement";

export const FAMILYBOOST_TEMPLATE_KEY = "familyboost_statement";

export type StatementSnapshot = { v: 1; statement: FamilyStatement; centre: CentreDetails; replacesNumber: string | null };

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
