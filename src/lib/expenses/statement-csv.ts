// Bank statement CSV import (for lines not yet in Xero). Pure: no database
// access. Reads the usual NZ bank export layouts (BNZ, ASB, ANZ, Westpac,
// Kiwibank): a header row naming the columns, then one line per
// transaction. Nothing is guessed: a line without a readable date and
// amount is reported, never imported.

export type StatementLine = {
  txn_date: string; // YYYY-MM-DD
  direction: "in" | "out";
  amount: number; // positive
  payee: string | null;
  particulars: string | null;
  code: string | null;
  reference: string | null;
  description: string | null;
  balance: number | null;
  line_key: string;
};

export type ParsedStatement = { lines: StatementLine[]; problems: string[]; columns: string[] };

/** Splits CSV text into rows, honouring quotes ("a, b" and "" inside quotes). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function blank(r: string[]): boolean {
  return !r.some((c) => c.trim() !== "");
}

const COLS: Record<string, string[]> = {
  date: ["date", "transaction date", "processed date", "posted date", "date processed"],
  amount: ["amount", "amount (nzd)", "transaction amount"],
  debit: ["debit", "debit amount", "withdrawals", "withdrawal", "money out", "spent", "paid out"],
  credit: ["credit", "credit amount", "deposits", "deposit", "money in", "received", "paid in"],
  payee: ["payee", "other party", "payee name", "name", "other party name"],
  particulars: ["particulars"],
  code: ["code", "analysis code"],
  reference: ["reference", "ref"],
  description: ["description", "memo", "details", "transaction details", "tran type", "type"],
  balance: ["balance", "closing balance"],
};

function norm(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, " ");
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** NZ banks write day first. Accepts 15/12/2026, 15/12/26, 15-12-2026,
 * 2026-12-15 and 15 Dec 2026. Returns null when it isn't a real date. */
export function parseBankDate(v: string): string | null {
  const t = v.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/.exec(t))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ -](\d{2}|\d{4})$/.exec(t)) && MONTHS[r[2].toLowerCase()]) [d, m, y] = [Number(r[1]), MONTHS[r[2].toLowerCase()], Number(r[3])];
  else return null;
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** "-1,234.50", "$45.00", "(45.00)" → a number; blank or text → null. */
export function parseMoney(v: string | undefined): number | null {
  if (v === undefined) return null;
  let t = v.trim().replace(/[$,\s]/g, "").replace(/^NZD/i, "");
  if (t === "") return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  if (/CR$/i.test(t)) t = t.slice(0, -2);
  else if (/DR$/i.test(t)) {
    neg = true;
    t = t.slice(0, -2);
  }
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Math.round((neg ? -n : n) * 100) / 100;
}

function clean(v: string | undefined): string | null {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 300) : null;
}

/** Same bank line, same key — in this file and in any later export. */
export function lineKey(l: Omit<StatementLine, "line_key">, occurrence: number): string {
  return [l.txn_date, l.amount.toFixed(2), l.direction, l.payee ?? "", l.particulars ?? "", l.code ?? "", l.reference ?? "", l.balance === null ? "" : l.balance.toFixed(2), occurrence]
    .map((x) => String(x).toLowerCase())
    .join("|");
}

export function parseStatementCsv(text: string): ParsedStatement {
  const rows = csvRows(text);
  const problems: string[] = [];
  // The header is the first row that names a date and an amount (some banks
  // put account details above it).
  const headerAt = rows.findIndex((r) => {
    if (blank(r)) return false;
    const h = r.map(norm);
    return h.some((x) => COLS.date.includes(x)) && (h.some((x) => COLS.amount.includes(x)) || h.some((x) => COLS.debit.includes(x)));
  });
  if (headerAt < 0) return { lines: [], problems: ["No header row with a Date and an Amount (or Debit/Credit) column was found."], columns: [] };
  const header = rows[headerAt].map(norm);
  const col = (k: string) => header.findIndex((h) => COLS[k].includes(h));
  const at = { date: col("date"), amount: col("amount"), debit: col("debit"), credit: col("credit"), payee: col("payee"), particulars: col("particulars"), code: col("code"), reference: col("reference"), description: col("description"), balance: col("balance") };
  // Some exports (Xero's own bank statement report among them) put the
  // payee in a "Description" column and have no Payee column.
  const payeeFromDescription = at.payee < 0 && at.description >= 0 && ["description", "details", "transaction details"].includes(header[at.description]);
  const seen = new Map<string, number>();
  const lines: StatementLine[] = [];
  rows.slice(headerAt + 1).forEach((r, i) => {
    if (blank(r)) return;
    // The line number in the file, for messages.
    const rowNo = headerAt + i + 2;
    const date = parseBankDate(r[at.date] ?? "");
    let signed: number | null = null;
    if (at.amount >= 0) signed = parseMoney(r[at.amount]);
    else {
      const debit = at.debit >= 0 ? parseMoney(r[at.debit]) : null;
      const credit = at.credit >= 0 ? parseMoney(r[at.credit]) : null;
      if (debit && Math.abs(debit) > 0) signed = -Math.abs(debit);
      else if (credit && Math.abs(credit) > 0) signed = Math.abs(credit);
    }
    if (!date || signed === null || signed === 0) {
      problems.push(`Row ${rowNo} skipped: ${!date ? "no readable date" : "no amount"}.`);
      return;
    }
    const get = (k: keyof typeof at) => (at[k] >= 0 ? clean(r[at[k]]) : null);
    const base = {
      txn_date: date,
      direction: signed < 0 ? ("out" as const) : ("in" as const),
      amount: Math.abs(signed),
      payee: payeeFromDescription ? get("description") : get("payee"),
      particulars: get("particulars"),
      code: get("code"),
      reference: get("reference"),
      description: get("description"),
      balance: at.balance >= 0 ? parseMoney(r[at.balance]) : null,
    };
    const k0 = lineKey(base, 0);
    const n = (seen.get(k0) ?? 0) + 1;
    seen.set(k0, n);
    lines.push({ ...base, line_key: lineKey(base, n) });
  });
  return { lines, problems, columns: rows[headerAt].map((h) => h.trim()) };
}

// ---------------------------------------------------------------------------
// Matching CSV lines to Xero transactions (the same money, never counted twice)

export type MatchableReceipt = { id: string; date: string; amount: number; direction: "in" | "out"; linked: boolean };
export type MatchableLine = { id: string; date: string; amount: number; direction: "in" | "out"; linked: boolean };

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}

/** Possible Xero matches for a line: same amount and direction, within 3 days. */
export function candidatesFor(line: MatchableLine, receipts: MatchableReceipt[]): MatchableReceipt[] {
  return receipts
    .filter((r) => !r.linked && r.direction === line.direction && Math.abs(r.amount - line.amount) < 0.005 && Math.abs(daysBetween(r.date, line.date)) <= 3)
    .sort((a, b) => Math.abs(daysBetween(a.date, line.date)) - Math.abs(daysBetween(b.date, line.date)));
}

/** Links made automatically: same date, amount and direction, and the only
 * such pair on both sides. Anything less certain is left for a person. */
export function autoLinks(lines: MatchableLine[], receipts: MatchableReceipt[]): Array<{ lineId: string; receiptId: string }> {
  const out: Array<{ lineId: string; receiptId: string }> = [];
  const free = lines.filter((l) => !l.linked);
  for (const l of free) {
    const exact = receipts.filter((r) => !r.linked && r.direction === l.direction && Math.abs(r.amount - l.amount) < 0.005 && r.date === l.date);
    if (exact.length !== 1) continue;
    const twins = free.filter((o) => o.direction === l.direction && Math.abs(o.amount - l.amount) < 0.005 && o.date === l.date);
    if (twins.length !== 1) continue;
    out.push({ lineId: l.id, receiptId: exact[0].id });
  }
  return out;
}
