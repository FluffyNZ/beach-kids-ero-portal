// What Fees → FamilyBoost shows for each family account, worked out on the
// server from the statement, its checks and its delivery. Pure.
import type { FamilyBoostRow } from "@/lib/data/familyboost";
import { HELD, safeToRepeat, sendState, UNCONFIRMED, type FamilyBoostGroup } from "@/lib/familyboost/groups";
import type { StatementIssue } from "@/lib/familyboost/statement";

export type DeskTone = "lilac" | "ready" | "attention" | "action" | "muted";
export type DeskRow = {
  id: string;
  family: string;
  children: Array<{ name: string; fees: number; subsidies: number; net: number; weeks: number }>;
  fees: number;
  subsidies: number;
  net: number;
  /** Something is still being checked, so the amount may move. */
  provisional: boolean;
  group: FamilyBoostGroup;
  email: string | null;
  method: { kind: "email" | "pdf"; label: string };
  status: { key: string; label: string; tone: DeskTone; note?: string };
  issues: StatementIssue[];
  changes: string[];
  holds: string[];
  /** Can be approved now (a split across two quarters needs someone's tick first). */
  canApprove: boolean;
  needsTick: boolean;
  /** Approving it replaces this statement. */
  corrects: string | null;
  /** The new address to confirm, when that's all that's changed. */
  confirmEmail: string | null;
  /** An approved statement that can be emailed now. */
  canSend: boolean;
  /** A send we never heard back about, more than a day old: needs someone's tick to repeat. */
  unsafeRepeat: boolean;
  stored: { id: string; number: string; status: "approved" | "sent"; issued: string; net: number; scheduledFor: string | null; sentAt: string | null; sentTo: string | null; recipient: string | null } | null;
  history: Array<{ id: string; number: string; sentAt: string | null }>;
};

const nzWhen = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export function deskRow(r: FamilyBoostRow, now: Date): DeskRow {
  const s = r.current ?? r.stored!.snapshot.statement;
  // An approved or sent statement shows what it says; anything still moving shows today's figures.
  const shown = r.stored && r.group === "delivery" ? r.stored.snapshot.statement : s;
  const st = r.stored;
  const issues = r.current?.issues ?? [];
  const block = issues.some((i) => i.level === "block");
  const draft = issues.some((i) => i.kind === "not_issued");
  const corrected = r.changes.some((c) => c.kind !== "email");
  const emailOnly = r.changes.length === 1 && r.changes[0].kind === "email" && !block;
  const send = st ? sendState(st, now) : "ready";
  const method: DeskRow["method"] = r.optedOut ? { kind: "pdf", label: "PDF only · Switched off" } : r.email ? { kind: "email", label: "Email" } : { kind: "pdf", label: "PDF only · No email" };

  let status: DeskRow["status"];
  if (r.group === "approve") status = { key: "approve", label: "To approve", tone: "lilac" };
  else if (r.group === "none") status = r.optedOut ? { key: "off", label: "Switched off", tone: "muted", note: "In their Billing & payment settings" } : { key: "no_fees", label: "No net fees", tone: "muted" };
  else if (!st) status = { key: "review", label: draft ? "Draft to check" : "Needs review", tone: "attention" };
  else if (r.group === "review") status = st.status === "sent" ? { key: "sent_changed", label: "Sent · changed since", tone: "attention", note: st.number } : { key: "on_hold", label: "On hold", tone: "attention", note: `${st.number} · Not sent` };
  else if (st.status === "sent") status = { key: "sent", label: "Sent", tone: "ready", note: [st.number, st.sentAt && nzWhen(st.sentAt), st.sentToEmail].filter(Boolean).join(" · ") };
  else if (send === "sending") status = { key: "sending", label: "Sending", tone: "lilac", note: st.number };
  else if (send === "unconfirmed") status = { key: "unconfirmed", label: "Check if it arrived", tone: "action", note: `${st.number} · ${(st.lastSendError ?? "an earlier send stopped part-way.").replace(UNCONFIRMED, "")}` };
  else if (send === "failed") status = { key: "failed", label: "Not sent", tone: "action", note: `${st.number} · ${st.lastSendError}` };
  else if (send === "held") status = { key: "held", label: "Held, not sent", tone: "attention", note: `${st.number} · ${r.holds.length ? r.holds[0].text : `${st.lastSendError!.replace(HELD, "")} Ready to try again.`}` };
  else if (method.kind === "pdf") status = { key: "approved_pdf", label: "Approved · PDF to give", tone: "lilac", note: st.number };
  else if (st.scheduledFor) status = { key: "scheduled", label: "Scheduled", tone: "lilac", note: `${st.number} · ${nzWhen(st.scheduledFor)}` };
  else if (r.holds.length) status = { key: "on_hold", label: "On hold", tone: "attention", note: `${st.number} · ${r.holds[0].text}` };
  else status = { key: "approved", label: "Approved", tone: "lilac", note: st.number };

  const needsTick = issues.some((i) => i.level === "confirm") && (!st || corrected);
  return {
    id: r.billPayerId,
    family: s.caregiver.name,
    children: shown.children.map((c) => ({ name: c.childName, fees: c.fees, subsidies: c.subsidies, net: c.net, weeks: c.weeks })),
    fees: shown.fees,
    subsidies: shown.subsidies,
    net: shown.net,
    provisional: r.group === "review" && issues.some((i) => i.level !== "warn"),
    group: r.group,
    email: r.email,
    method,
    status,
    issues,
    changes: r.changes.map((c) => c.text),
    holds: st?.status === "approved" ? r.holds.map((h) => h.text) : [],
    canApprove: Boolean(r.current) && !block && Math.round(r.current!.net * 100) > 0 && (st ? corrected && !(st.status === "approved" && ["sending", "unconfirmed"].includes(send)) : !r.optedOut),
    needsTick,
    corrects: st && corrected ? st.number : null,
    confirmEmail: st?.status === "approved" && emailOnly ? r.email : null,
    canSend: st?.status === "approved" && !r.holds.length && send !== "sending",
    unsafeRepeat: Boolean(st) && send === "unconfirmed" && !safeToRepeat(st!, now),
    stored: st && st.status !== "superseded" ? { id: st.id, number: st.number, status: st.status, issued: st.issuedDate, net: st.net, scheduledFor: st.scheduledFor, sentAt: st.sentAt, sentTo: st.sentToEmail, recipient: st.recipient } : null,
    history: r.history.map((h) => ({ id: h.id, number: h.number, sentAt: h.sentAt })),
  };
}

export type DeskSummary = Record<FamilyBoostGroup | "all" | "withEmail" | "pdfOnly" | "sent" | "toSend" | "toGive", number>;

/** Every count on the page. The four groups always add up to all. */
export function deskSummary(rows: DeskRow[]): DeskSummary {
  const n = (f: (r: DeskRow) => boolean) => rows.filter(f).length;
  const approve = rows.filter((r) => r.group === "approve");
  return {
    all: rows.length,
    approve: approve.length,
    review: n((r) => r.group === "review"),
    delivery: n((r) => r.group === "delivery"),
    none: n((r) => r.group === "none"),
    withEmail: approve.filter((r) => r.method.kind === "email").length,
    pdfOnly: approve.filter((r) => r.method.kind === "pdf").length,
    sent: n((r) => r.stored?.status === "sent"),
    toSend: n((r) => r.group === "delivery" && r.stored?.status === "approved" && r.method.kind === "email"),
    toGive: n((r) => r.group === "delivery" && r.stored?.status === "approved" && r.method.kind === "pdf"),
  };
}

export type Blocker = { key: "drafts" | "history" | "centre" | "other"; title: string; detail: string };

/** What's holding statements up, grouped, the quickest to sort out first. */
export function blockersIn(rows: DeskRow[]): Blocker[] {
  const held = rows.filter((r) => r.group === "review");
  const has = (r: DeskRow, kind: StatementIssue["kind"]) => r.issues.some((i) => i.kind === kind && i.level !== "warn");
  const out: Blocker[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const others = rows.some((r) => r.group === "approve") ? " You can review the other statements now." : "";
  const centre = rows.filter((r) => r.group !== "none" && has(r, "centre"));
  if (centre.length) out.push({ key: "centre", title: "The centre's details aren't complete", detail: centre[0].issues.find((i) => i.kind === "centre")!.text });
  const drafts = held.filter((r) => has(r, "not_issued"));
  if (drafts.length) {
    const n = drafts.reduce((t, r) => t + r.issues.filter((i) => i.kind === "not_issued").length, 0);
    out.push({ key: "drafts", title: `${plural(drafts.length, "statement needs", "statements need")} an invoice checked`, detail: `${n === drafts.length ? (n === 1 ? "It has one draft invoice." : "Each has one draft invoice.") : `There are ${n} draft invoices between them.`}${others}` });
  }
  const weeks = held.filter((r) => has(r, "unverified"));
  if (weeks.length) out.push({ key: "history", title: `${plural(weeks.length, "statement has", "statements have")} weeks before Earlydesk to confirm`, detail: "Estimates never go on a statement." });
  const rest = held.filter((r) => !has(r, "not_issued") && !has(r, "unverified") && !has(r, "centre"));
  if (rest.length) out.push({ key: "other", title: `${plural(rest.length, "statement needs", "statements need")} a look`, detail: "Something has changed or doesn't add up. Each one says what." });
  return out;
}
