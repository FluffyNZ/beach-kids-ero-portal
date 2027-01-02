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

import type { Invoice, InvoiceLineItem } from "@/lib/types";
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
  kind: "caregiver" | "email" | "centre" | "unverified" | "not_issued" | "duplicate" | "period" | "allocation" | "subsidy" | "enrolment" | "calculation" | "unlinked";
  /** "block": must be sorted before the statement can be approved. "confirm": someone has to look at it and say it's right. "warn": worth a look. */
  level: "block" | "confirm" | "warn";
  text: string;
  /** The invoice it's about, so the row can open it. */
  invoice?: IssueInvoice;
};

export type IssueInvoice = {
  id: string;
  number: string;
  draft: boolean;
  /** The service dates inside the quarter. */
  start: string;
  end: string;
  /** What the invoice comes to now, and what it would put on this statement. */
  amount: number;
  effect: number;
  /** Every child on it is set to no charge that week. */
  waived: boolean;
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

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;

/**
 * How one child's fee for a week that crosses a quarter is split. The days
 * actually charged decide it: all on one side is all or nothing, and an
 * hourly fee follows its hours. Anything else (a fixed fee, or 20 Hours ECE,
 * across both sides; or an older line with no days saved) falls back to the
 * centre's open days and is flagged for someone to check.
 */
export function lineShare(li: Pick<InvoiceLineItem, "fee_total" | "fee_detail">, weekStart: string, q: Pick<Quarter, "start" | "end">, openDays?: string[] | null): { share: number; start: string; end: string; clear: boolean } {
  const ws = weekShare(weekStart, q, openDays);
  if (weekStart >= q.start && addDays(weekStart, 4) <= q.end) return { ...ws, clear: true };
  const d = li.fee_detail;
  const charged = WEEKDAYS.map((k, i) => ({ date: addDays(weekStart, i), hours: Number(d?.days?.[k] ?? 0) })).filter((x) => x.hours > 0);
  if (!charged.length) return { ...ws, clear: cents(Number(li.fee_total)) === 0 || ws.share === 0 || ws.share === 1 };
  const inside = charged.filter((x) => x.date >= q.start && x.date <= q.end);
  if (!inside.length) return { ...ws, share: 0, clear: true };
  if (inside.length === charged.length) return { ...ws, share: 1, clear: true };
  const sum = (l: typeof charged) => l.reduce((n, x) => n + x.hours, 0);
  const exact = d!.basis === "hourly" && !Number(d!.ece_hours) && cents(d!.fee_total) === cents(Number(li.fee_total));
  return { ...ws, share: sum(inside) / sum(charged), clear: exact };
}

/** A share of an amount. The quarter a week ends in takes what the other one left, so the two always add up to the invoice. */
const partOf = (n: number, share: number, startsBefore: boolean) => (share >= 1 ? r2(n) : startsBefore ? r2(n - r2(n * (1 - share))) : r2(n * share));

/** Whether any of an invoice's charged days are in the quarter. */
export function touches(inv: Pick<Invoice, "week_start_date" | "line_items">, q: Pick<Quarter, "start" | "end">, openDays?: string[] | null): boolean {
  return inv.line_items.length ? inv.line_items.some((l) => lineShare(l, inv.week_start_date, q, openDays).share > 0) : weekShare(inv.week_start_date, q, openDays).share > 0;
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
  const openDays = (i: Invoice) => input.openDaysByWeek?.get(i.week_start_date);
  const about = (inv: Invoice): IssueInvoice => {
    const ws = weekShare(inv.week_start_date, q, openDays(inv));
    const effect = inv.line_items.reduce((n, l) => n + partOf(Number(l.parent_pays), lineShare(l, inv.week_start_date, q, openDays(inv)).share, inv.week_start_date < q.start), 0);
    return { id: inv.id, number: inv.invoice_number, draft: inv.status === "draft", start: ws.start, end: ws.end, amount: r2(Number(inv.total_due)), effect: r2(effect), waived: inv.line_items.length > 0 && inv.line_items.every((l) => Boolean(l.fee_detail?.waived)) };
  };
  // A draft none of whose charged days are in this quarter belongs to the next one's statement, not this one.
  for (const inv of inQuarter.filter((i) => i.status === "draft" && touches(i, q, openDays(i)))) {
    issues.push({ kind: "not_issued", level: "block", invoice: about(inv), text: `${inv.invoice_number} (week of ${short(inv.week_start_date)}) hasn't been issued yet. Only issued invoices count.` });
  }
  for (const inv of inQuarter.filter((i) => i.status === "sent" || i.status === "paid")) {
    const ws = weekShare(inv.week_start_date, q, openDays(inv));
    const shares = inv.line_items.map((l) => lineShare(l, inv.week_start_date, q, openDays(inv)));
    if (!touches(inv, q, openDays(inv))) continue;
    if (shares.every((x) => x.clear) && shares.some((x) => x.share > 0 && x.share < 1)) issues.push({ kind: "period", level: "warn", invoice: about(inv), text: `${inv.invoice_number} (week of ${short(inv.week_start_date)}) crosses the end of a quarter: only ${short(ws.start)} – ${short(ws.end)} is included.` });
    if (shares.some((x) => !x.clear)) issues.push({ kind: "allocation", level: "confirm", invoice: about(inv), text: `${inv.invoice_number} (week of ${short(inv.week_start_date)}) has one fee covering days in two quarters, so Earlydesk split it by day. Check ${money(about(inv).effect)} is right for ${short(ws.start)} – ${short(ws.end)}.` });
    const lineSum = r2(inv.line_items.reduce((n, l) => n + Number(l.parent_pays), 0));
    if (inv.line_items.length && cents(lineSum) !== cents(inv.total_due)) {
      issues.push({ kind: "calculation", level: "block", invoice: about(inv), text: `${inv.invoice_number}: the children's amounts add up to ${money(lineSum)}, but the invoice total is ${money(inv.total_due)}.` });
    }
    if (!inv.line_items.length && cents(inv.total_due) !== 0) {
      issues.push({ kind: "unlinked", level: "block", invoice: about(inv), text: `${inv.invoice_number} (${money(inv.total_due)}) has no lines per child, so it can't be shown per child.` });
    }
    for (const [n, li] of Array.from(inv.line_items.entries())) {
      const share = shares[n].share;
      if (share <= 0) continue;
      const part = (v: number) => partOf(v, share, inv.week_start_date < q.start);
      const fee = Number(li.fee_total);
      const winzFull = Number(li.winz_payment);
      const pays = Number(li.parent_pays);
      if (winzFull > fee + 0.004) issues.push({ kind: "subsidy", level: "block", invoice: about(inv), text: `${inv.invoice_number}, ${li.child_name}: WINZ (${money(winzFull)}) is more than the fee (${money(fee)}).` });
      if (cents(fee - winzFull) !== cents(pays)) issues.push({ kind: "calculation", level: "block", invoice: about(inv), text: `${inv.invoice_number}, ${li.child_name}: fee ${money(fee)} less WINZ ${money(winzFull)} isn't ${money(pays)}.` });
      const d = li.fee_detail;
      // A week made free (0160) has no fee and no discount: nothing of it is reported.
      const discountsFull = d && d.v === 1 && !d.waived && cents(d.fee_total) === cents(fee) ? r2(d.sibling_discount + d.other_discounts) : 0;
      const key = li.child_id ?? `name:${li.child_name}`;
      const fees = part(fee + discountsFull);
      const discounts = part(discountsFull);
      const net = part(pays);
      lines.push({ source: "earlydesk", ref: inv.invoice_number, childKey: key, childName: nameOf(key, li.child_name), weekStart: inv.week_start_date, periodStart: ws.start, periodEnd: ws.end, fees, discounts, winz: r2(fees - discounts - net), net, share });
      const child = li.child_id ? children.get(li.child_id) : undefined;
      if (child && cents(pays) > 0) {
        if (child.startDate && child.startDate > addDays(inv.week_start_date, 4)) issues.push({ kind: "enrolment", level: "block", invoice: about(inv), text: `${child.fullName} is charged for the week of ${short(inv.week_start_date)} (${inv.invoice_number}), before their start date (${short(child.startDate)}).` });
        if (child.leavingDate && child.leavingDate < inv.week_start_date) issues.push({ kind: "enrolment", level: "block", invoice: about(inv), text: `${child.fullName} is charged for the week of ${short(inv.week_start_date)} (${inv.invoice_number}), after they left (${short(child.leavingDate)}).` });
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
  const status: FamilyStatement["status"] = issues.some((i) => i.level !== "warn") ? "review" : cents(net) <= 0 ? "no_fees" : "ready";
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
