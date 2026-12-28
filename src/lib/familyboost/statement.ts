// A family's FamilyBoost quarterly statement, worked out from what was
// actually charged (Inland Revenue: "the final amount invoiced after any
// other subsidies, discounts or donations"):
//   • Earlydesk invoices that have been issued (sent or paid), line by line
//     per child: fees, discounts, WINZ, and what the family was charged.
//   • Before Earlydesk (Discover, 1 Oct – 22 Nov 2026): only the weeks
//     Ethan has confirmed (familyboost_historical_fees, 0107).
// Never payments, balances brought forward, credit, card fees or donations.
// Drafts aren't charges yet, and unconfirmed estimates never count: both
// are reported as things to sort out before the statement can be sent.
// Pure: the loader (src/lib/data/familyboost.ts) passes everything in.

import type { Invoice } from "@/lib/types";
import type { HistoricalRow } from "@/lib/familyboost/historical";
import type { Quarter } from "@/lib/familyboost/quarters";

export type StatementLine = {
  source: "earlydesk" | "before_earlydesk";
  /** Invoice number, or "Before Earlydesk". */
  ref: string;
  childKey: string;
  childName: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  /** Fees before discounts and WINZ (after 20 Hours ECE, which isn't charged). */
  fees: number;
  discounts: number;
  winz: number;
  net: number;
  /** Share of the week inside the quarter. */
  share: number;
};

export type ChildStatement = {
  childKey: string;
  childName: string;
  fees: number;
  discounts: number;
  winz: number;
  /** WINZ and discounts together ("Childcare subsidies and discounts"). */
  subsidies: number;
  net: number;
  weeks: number;
  lines: StatementLine[];
};

export type StatementIssue = {
  kind: "caregiver" | "email" | "centre" | "unverified" | "not_issued" | "duplicate" | "period" | "subsidy" | "enrolment" | "calculation" | "unlinked";
  /** "block": must be sorted before the statement can be sent. "warn": worth a look. */
  level: "block" | "warn";
  text: string;
};

export type FamilyStatement = {
  quarter: Quarter;
  billPayerId: string;
  caregiver: { name: string; email: string | null; address: string | null; reference: string | null };
  children: ChildStatement[];
  fees: number;
  discounts: number;
  winz: number;
  subsidies: number;
  net: number;
  issues: StatementIssue[];
  /** ready: nothing blocking and something to claim; review: something to sort out; no_fees: nothing charged. */
  status: "ready" | "review" | "no_fees";
};

export type CentreDetails = { name: string; address: string | null; licenceNumber: string | null; gstRegistered: boolean | null; gstNumber: string | null; email: string | null; phone: string };

export type StatementChild = { id: string; fullName: string; startDate: string | null; leavingDate: string | null; status: string; hasWinz: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;
const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => `$${r2(n).toFixed(2)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const short = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));

/**
 * How much of a week falls in the quarter. `openDays` (from the centre's
 * calendar) lists the weekdays the centre was open; without it every
 * weekday counts. A week entirely inside is 1; a week the centre was only
 * open inside the quarter (e.g. 28 Dec 2026, closed on 1 Jan) is 1 too.
 */
export function weekShare(weekStart: string, q: Pick<Quarter, "start" | "end">, openDays?: string[] | null): { share: number; start: string; end: string } {
  const days = [0, 1, 2, 3, 4].map((i) => addDays(weekStart, i));
  const counted = openDays && openDays.length ? days.filter((d) => openDays.includes(d)) : days;
  const inside = counted.filter((d) => d >= q.start && d <= q.end);
  const all = days.filter((d) => d >= q.start && d <= q.end);
  if (!all.length) return { share: 0, start: weekStart, end: weekStart };
  const share = counted.length ? inside.length / counted.length : all.length / 5;
  return { share: Math.round(share * 1000) / 1000, start: all[0], end: all[all.length - 1] };
}

export function buildFamilyStatement(input: {
  quarter: Quarter;
  payer: { id: string; full_name: string; email: string | null; address?: string | null; reference?: string | null };
  children: Map<string, StatementChild>;
  /** This family's invoices (any status). */
  invoices: Invoice[];
  /** This family's weeks before Earlydesk (any status). */
  historical: HistoricalRow[];
  centre: CentreDetails;
  /** Open weekdays (YYYY-MM-DD) for weeks that cross a quarter boundary, by Monday. */
  openDaysByWeek?: Map<string, string[]>;
}): FamilyStatement {
  const { quarter: q, payer, children } = input;
  const issues: StatementIssue[] = [];
  const lines: StatementLine[] = [];
  const nameOf = (key: string, fallback: string) => children.get(key)?.fullName ?? fallback;

  // ---- Earlydesk invoices ----
  const inQuarter = input.invoices.filter((i) => i.status !== "void" && addDays(i.week_start_date, 4) >= q.start && i.week_start_date <= q.end);
  const notIssued = inQuarter.filter((i) => i.status === "draft");
  if (notIssued.length) {
    issues.push({ kind: "not_issued", level: "block", text: `${notIssued.length} invoice${notIssued.length === 1 ? "" : "s"} for this quarter ${notIssued.length === 1 ? "hasn't" : "haven't"} been issued yet (${notIssued.map((i) => i.invoice_number).join(", ")}). Only issued invoices count.` });
  }
  for (const inv of inQuarter.filter((i) => i.status === "sent" || i.status === "paid")) {
    const ws = weekShare(inv.week_start_date, q, input.openDaysByWeek?.get(inv.week_start_date));
    if (ws.share <= 0) continue;
    if (ws.share < 1) issues.push({ kind: "period", level: "warn", text: `${inv.invoice_number} (week of ${short(inv.week_start_date)}) crosses the end of a quarter: only ${short(ws.start)} – ${short(ws.end)} is included.` });
    const lineSum = r2(inv.line_items.reduce((n, l) => n + Number(l.parent_pays), 0));
    if (inv.line_items.length && cents(lineSum) !== cents(inv.total_due)) {
      issues.push({ kind: "calculation", level: "block", text: `${inv.invoice_number}: the children's amounts add up to ${money(lineSum)}, but the invoice total is ${money(inv.total_due)}.` });
    }
    if (!inv.line_items.length && cents(inv.total_due) !== 0) {
      issues.push({ kind: "unlinked", level: "block", text: `${inv.invoice_number} (${money(inv.total_due)}) has no lines per child, so it can't be shown per child.` });
    }
    for (const li of inv.line_items) {
      const fee = Number(li.fee_total);
      const winzFull = Number(li.winz_payment);
      const pays = Number(li.parent_pays);
      if (winzFull > fee + 0.004) issues.push({ kind: "subsidy", level: "block", text: `${inv.invoice_number}, ${li.child_name}: WINZ (${money(winzFull)}) is more than the fee (${money(fee)}).` });
      if (cents(fee - winzFull) !== cents(pays)) issues.push({ kind: "calculation", level: "block", text: `${inv.invoice_number}, ${li.child_name}: fee ${money(fee)} less WINZ ${money(winzFull)} isn't ${money(pays)}.` });
      const d = li.fee_detail;
      // A week made free (0160) has no fee and no discount: nothing of it is reported.
      const discountsFull = d && d.v === 1 && !d.waived && cents(d.fee_total) === cents(fee) ? r2(d.sibling_discount + d.other_discounts) : 0;
      const key = li.child_id ?? `name:${li.child_name}`;
      const fees = r2((fee + discountsFull) * ws.share);
      const discounts = r2(discountsFull * ws.share);
      const net = r2(pays * ws.share);
      lines.push({ source: "earlydesk", ref: inv.invoice_number, childKey: key, childName: nameOf(key, li.child_name), weekStart: inv.week_start_date, periodStart: ws.start, periodEnd: ws.end, fees, discounts, winz: r2(fees - discounts - net), net, share: ws.share });
      const child = li.child_id ? children.get(li.child_id) : undefined;
      if (child && cents(pays) > 0) {
        if (child.startDate && child.startDate > addDays(inv.week_start_date, 4)) issues.push({ kind: "enrolment", level: "block", text: `${child.fullName} is charged for the week of ${short(inv.week_start_date)} (${inv.invoice_number}), before their start date (${short(child.startDate)}).` });
        if (child.leavingDate && child.leavingDate < inv.week_start_date) issues.push({ kind: "enrolment", level: "block", text: `${child.fullName} is charged for the week of ${short(inv.week_start_date)} (${inv.invoice_number}), after they left (${short(child.leavingDate)}).` });
      }
    }
  }

  // ---- Before Earlydesk: confirmed weeks only ----
  const hist = input.historical.filter((h) => h.periodEnd >= q.start && h.periodStart <= q.end && h.status !== "excluded");
  const unconfirmed = hist.filter((h) => h.status !== "confirmed");
  if (unconfirmed.length) {
    issues.push({ kind: "unverified", level: "block", text: `${unconfirmed.length} week${unconfirmed.length === 1 ? "" : "s"} before Earlydesk ${unconfirmed.length === 1 ? "isn't" : "aren't"} confirmed yet (Fees before Earlydesk, below). Estimates never go on a statement.` });
  }
  for (const h of hist.filter((x) => x.status === "confirmed")) {
    lines.push({ source: "before_earlydesk", ref: "Before Earlydesk", childKey: h.childId, childName: nameOf(h.childId, h.childName), weekStart: h.weekStart, periodStart: h.periodStart, periodEnd: h.periodEnd, fees: h.fees, discounts: h.discounts, winz: h.winz, net: h.net, share: 1 });
  }

  // ---- Charged twice? (the same child and week from two places) ----
  const seen = new Map<string, StatementLine>();
  for (const l of lines) {
    const k = `${l.childKey}|${l.weekStart}`;
    const prior = seen.get(k);
    if (prior && cents(l.net + prior.net) > 0) issues.push({ kind: "duplicate", level: "block", text: `${l.childName} is charged twice for the week of ${short(l.weekStart)} (${prior.ref} and ${l.ref}).` });
    else seen.set(k, l);
  }

  // ---- Per child ----
  const byChild = new Map<string, StatementLine[]>();
  for (const l of lines) byChild.set(l.childKey, [...(byChild.get(l.childKey) ?? []), l]);
  const kids: ChildStatement[] = Array.from(byChild.entries())
    .map(([childKey, ls]) => {
      const sum = (f: (l: StatementLine) => number) => r2(ls.reduce((n, l) => n + f(l), 0));
      const fees = sum((l) => l.fees);
      const discounts = sum((l) => l.discounts);
      const net = sum((l) => l.net);
      const winz = r2(fees - discounts - net);
      return { childKey, childName: ls[0].childName, fees, discounts, winz, subsidies: r2(discounts + winz), net, weeks: ls.length, lines: [...ls].sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1)) };
    })
    .filter((c) => cents(c.fees) > 0 || cents(c.net) > 0)
    .sort((a, b) => a.childName.localeCompare(b.childName));

  // WINZ that comes and goes, for a child with WINZ on file now.
  for (const c of kids) {
    const child = children.get(c.childKey);
    const charged = c.lines.filter((l) => cents(l.fees - l.discounts) > 0);
    const withWinz = charged.filter((l) => cents(l.winz) > 0).length;
    if (child?.hasWinz && withWinz > 0 && withWinz < charged.length) issues.push({ kind: "subsidy", level: "warn", text: `${c.childName} has WINZ on file, but ${charged.length - withWinz} of their ${charged.length} weeks show none. Check that's right.` });
    if (child?.hasWinz && withWinz === 0 && charged.length) issues.push({ kind: "subsidy", level: "warn", text: `${c.childName} has WINZ on file, but none of their weeks this quarter show any.` });
  }

  // ---- People and centre ----
  if (!payer.full_name?.trim()) issues.push({ kind: "caregiver", level: "block", text: "The family account has no caregiver name." });
  if (!payer.email?.trim()) issues.push({ kind: "email", level: "warn", text: "No email address: the statement can be downloaded and given to them, but not emailed." });
  const c = input.centre;
  const missing = [!c.name?.trim() && "centre name", !c.address?.trim() && "service address", !c.licenceNumber?.trim() && "licence number", c.gstRegistered && !c.gstNumber?.trim() && "GST number"].filter(Boolean) as string[];
  if (missing.length) issues.push({ kind: "centre", level: "block", text: `Missing from Settings → Invoices & payments: ${missing.join(", ")}.` });

  const sum = (f: (k: ChildStatement) => number) => r2(kids.reduce((n, k) => n + f(k), 0));
  const net = sum((k) => k.net);
  const status: FamilyStatement["status"] = issues.some((i) => i.level === "block") ? "review" : cents(net) <= 0 ? "no_fees" : "ready";
  return {
    quarter: q,
    billPayerId: payer.id,
    caregiver: { name: payer.full_name, email: payer.email?.trim() || null, address: payer.address?.trim() || null, reference: payer.reference ?? null },
    children: kids,
    fees: sum((k) => k.fees),
    discounts: sum((k) => k.discounts),
    winz: sum((k) => k.winz),
    subsidies: sum((k) => k.subsidies),
    net,
    issues,
    status,
  };
}
