// Fees from bookings, stage F3: the "before the drafts" check on Finance →
// Fees. Pure: it only reads what Fees already worked out for the week, plus
// the children starting or leaving. It never holds, changes or sends
// anything; the Tuesday job runs as before.

import { addDays } from "@/lib/utils";
import type { ChildWeeklyFee } from "@/lib/types";
import type { CentreWeek } from "@/lib/centre-days";

const DAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
const DAY_SHORT: Record<(typeof DAYS)[number], string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type ReadyRow = {
  billPayerId: string | null;
  familyName: string;
  email: string | null;
  status: string;
  invoice: unknown | null;
  parentPays: number;
  children: Pick<ChildWeeklyFee, "child_id" | "full_name" | "fee_status" | "fee_problems" | "day_notes">[];
};

export type Mover = { id: string; name: string; startDate: string | null; leavingDate: string | null };

export type ReadyLine = {
  key: "closures" | "needs_checking" | "ece" | "movers" | "no_email" | "changes";
  label: string;
  /** ok: nothing to do. look: fix before the drafts. info: worth knowing. failed: couldn't be checked. */
  state: "ok" | "look" | "info" | "failed";
  summary: string;
  items: string[];
  href: string;
  linkLabel: string;
};

function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS[m - 1]}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Shown from the Friday before the billing week until every family with an account has its draft. */
export function readyCheckVisible(today: string, weekStart: string, rows: Pick<ReadyRow, "billPayerId" | "invoice">[]): boolean {
  if (today < addDays(weekStart, -3) || today > addDays(weekStart, 6)) return false;
  const linked = rows.filter((r) => r.billPayerId);
  return linked.length > 0 && linked.some((r) => !r.invoice);
}

export function readyCheckLines(input: {
  weekStart: string;
  closures: { days: CentreWeek; complete: boolean };
  rows: ReadyRow[];
  /** Children starting or leaving this week; null when that couldn't be read. */
  movers: Mover[] | null;
}): ReadyLine[] {
  const { weekStart, rows } = input;
  const weekEnd = addDays(weekStart, 4);
  const uninvoiced = rows.filter((r) => !r.invoice);
  const fees = `/finances/fees?week=${weekStart}`;
  const lines: ReadyLine[] = [];

  // Closures and short days.
  const closureItems = DAYS.flatMap((d, i) => {
    const day = input.closures.days[d];
    if (!day) return [];
    return [`${dayLabel(addDays(weekStart, i))}: ${day.state === "closed" ? "closed" : "short day"}${day.reason ? ` (${day.reason})` : ""}`];
  });
  lines.push({
    key: "closures",
    label: "Closures and short days",
    state: !input.closures.complete ? "failed" : "ok",
    summary: !input.closures.complete ? "Couldn't be read. Refresh before the drafts are made." : closureItems.length ? `${plural(closureItems.length, "day", "days")} recorded, not charged` : "No closures recorded this week",
    items: closureItems,
    href: "/calendar",
    linkLabel: "Open Calendar",
  });

  // Fees that can't be worked out.
  const needs = uninvoiced.flatMap((r) => r.children.filter((c) => c.fee_status === "needs_checking").map((c) => `${c.full_name}: ${c.fee_problems?.[0] ?? "fee needs checking"}`));
  lines.push({
    key: "needs_checking",
    label: "Fees that need checking",
    state: needs.length ? "look" : "ok",
    summary: needs.length ? `${plural(needs.length, "child is", "children are")} left off their family's draft until fixed` : "Every fee can be worked out",
    items: needs,
    href: fees,
    linkLabel: "Review fees",
  });

  // 20 Hours ECE not confirmed.
  const ece = uninvoiced.filter((r) => r.billPayerId).flatMap((r) => r.children.filter((c) => c.fee_status === "estimate").map((c) => c.full_name));
  lines.push({
    key: "ece",
    label: "20 Hours ECE to confirm",
    state: ece.length ? "look" : "ok",
    summary: ece.length ? `${plural(ece.length, "child's allocation isn't", "children's allocations aren't")} confirmed; their family's draft will be held` : "All confirmed",
    items: ece,
    href: "/finances/fees/ece-review",
    linkLabel: "Open the 20 Hours ECE review",
  });

  // Starting or leaving this week.
  const movers = input.movers;
  const moverItems = (movers ?? []).flatMap((m) => {
    const out: string[] = [];
    if (m.startDate && m.startDate >= weekStart && m.startDate <= weekEnd) out.push(`${m.name}: starts ${dayLabel(m.startDate)}, charged from then`);
    if (m.leavingDate && m.leavingDate >= weekStart && m.leavingDate <= weekEnd) out.push(`${m.name}: leaves ${dayLabel(m.leavingDate)}`);
    return out;
  });
  lines.push({
    key: "movers",
    label: "Starting or leaving",
    state: movers === null ? "failed" : moverItems.length ? "info" : "ok",
    summary: movers === null ? "Couldn't be read. Check Children before the drafts are made." : moverItems.length ? `${plural(moverItems.length, "child", "children")} this week` : "Nobody starts or leaves this week",
    items: moverItems,
    href: "/children",
    linkLabel: "Open Children",
  });

  // Families with no email.
  const noEmail = uninvoiced.filter((r) => r.billPayerId && !r.email && (r.parentPays > 0 || r.status === "on_hold")).map((r) => r.familyName);
  lines.push({
    key: "no_email",
    label: "Families with no email",
    state: noEmail.length ? "look" : "ok",
    summary: noEmail.length ? `${plural(noEmail.length, "family gets", "families get")} a draft that can't be emailed` : "Every family with a fee has an email",
    items: noEmail,
    href: "/finances/clients",
    linkLabel: "Open Family accounts",
  });

  // This week's changes to bookings.
  const changes = uninvoiced.flatMap((r) =>
    r.children.flatMap((c) => (c.day_notes ?? []).filter((n) => n.kind !== "closed").map((n) => `${c.full_name}, ${DAY_SHORT[n.day]}: ${n.note}`)),
  );
  lines.push({
    key: "changes",
    label: "Changes this week",
    state: changes.length ? "info" : "ok",
    summary: changes.length ? `${plural(changes.length, "change", "changes")} to bookings` : "Everyone is charged their usual booking",
    items: changes,
    href: "/children/hours/absences",
    linkLabel: "Open Planned absences",
  });

  return lines;
}

/** How many lines need fixing (or couldn't be checked). */
export function readyCheckCount(lines: ReadyLine[]): number {
  return lines.filter((l) => l.state === "look" || l.state === "failed").length;
}
