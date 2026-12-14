// Smartly "Leave Balances" CSV for the regular refresh (0113). Earlydesk
// doesn't assume Smartly's column names: the person picks, once, which
// column holds the employee code and each figure; the choice is remembered
// for next time. Columns not chosen are ignored and the file is never kept.
// Pure and client-safe.

import { isIsoDate, type BalanceFigures, type RefreshRow } from "@/lib/payroll/smartly";

export type LeaveField =
  | "code"
  | "period_end"
  | "annual_balance_weeks"
  | "annual_equivalent_hours"
  | "annual_earned_weeks"
  | "annual_accrued_weeks"
  | "annual_taken_weeks"
  | "sick_balance_days"
  | "sick_earned_days"
  | "sick_taken_days";

export const LEAVE_FIELDS: Array<{ key: LeaveField; label: string; required?: boolean; group: "id" | "annual" | "sick" }> = [
  { key: "code", label: "Employee code", required: true, group: "id" },
  { key: "period_end", label: "Pay-period end (if the report has it)", group: "id" },
  { key: "annual_balance_weeks", label: "Annual leave balance (weeks)", group: "annual" },
  { key: "annual_equivalent_hours", label: "Annual leave balance (hours)", group: "annual" },
  { key: "annual_earned_weeks", label: "Annual leave earned (weeks)", group: "annual" },
  { key: "annual_accrued_weeks", label: "Annual leave accrued (weeks)", group: "annual" },
  { key: "annual_taken_weeks", label: "Annual leave taken (weeks)", group: "annual" },
  { key: "sick_balance_days", label: "Sick leave balance (days)", group: "sick" },
  { key: "sick_earned_days", label: "Sick leave earned (days)", group: "sick" },
  { key: "sick_taken_days", label: "Sick leave taken (days)", group: "sick" },
];

export type ColumnMap = Partial<Record<LeaveField, string>>;

/** Rows of a CSV file (quotes, commas and line breaks inside quotes, CRLF, BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

/** A starting suggestion from the header names (the person confirms it). */
export function suggestColumns(headers: string[]): ColumnMap {
  const out: ColumnMap = {};
  const find = (re: RegExp, not?: RegExp) => headers.find((h) => re.test(h) && !(not && not.test(h)));
  out.code = find(/(employee|emp)\s*(code|no\.?|number|id)\b|^code$/i);
  out.period_end = find(/period\s*end|as\s*at|pay\s*period/i);
  out.annual_balance_weeks = find(/annual.*balance.*week|annual.*week.*balance/i);
  out.annual_equivalent_hours = find(/annual.*(balance.*hour|hour.*balance|equivalent)/i);
  out.sick_balance_days = find(/sick.*balance.*day|sick.*day.*balance|^sick.*balance$/i);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as ColumnMap;
}

/** "1,234.50" → 1234.5; "(1.25)" → -1.25; blank or a dash → null (not reported). */
export function parseNumber(v: string | undefined): number | null | "bad" {
  const s = (v ?? "").trim().replace(/,/g, "");
  if (s === "" || /^[-–—]$/.test(s)) return null;
  const neg = /^\((.*)\)$/.exec(s);
  const n = Number(neg ? neg[1] : s);
  if (!Number.isFinite(n)) return "bad";
  return Math.round((neg ? -n : n) * 100) / 100;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** NZ dates as Smartly or Excel might write them: 2026-12-06, 6/12/2026, 06-12-2026, 6 Dec 2026. */
export function parseNzDate(v: string): string | null {
  const s = v.trim();
  if (isIsoDate(s)) return s;
  let y: number, m: number, d: number;
  let mm = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (mm) [d, m, y] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
  else if ((mm = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(s)) && MONTHS[mm[2].toLowerCase()]) [d, m, y] = [Number(mm[1]), MONTHS[mm[2].toLowerCase()], Number(mm[3])];
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

export type CsvReadResult = { rows: RefreshRow[]; errors: string[]; periodFromFile: string | null; noFigures: string[] };

/** The figures in each row, by the chosen columns. */
export function rowsFromCsv(table: string[][], map: ColumnMap): CsvReadResult {
  const errors: string[] = [];
  if (table.length < 2) return { rows: [], errors: ["The file has no rows under the headings."], periodFromFile: null, noFigures: [] };
  if (table.length > 2001) return { rows: [], errors: ["The file has more than 2,000 rows."], periodFromFile: null, noFigures: [] };
  const headers = table[0];
  const col = (f: LeaveField) => (map[f] ? headers.indexOf(map[f]!) : -1);
  if (col("code") < 0) return { rows: [], errors: ["Choose which column holds the employee code."], periodFromFile: null, noFigures: [] };
  const figureCols = LEAVE_FIELDS.filter((f) => f.group !== "id" && col(f.key) >= 0);
  if (!figureCols.length) return { rows: [], errors: ["Choose at least one column with a leave balance."], periodFromFile: null, noFigures: [] };
  for (const f of LEAVE_FIELDS) if (map[f.key] && col(f.key) < 0) errors.push(`The column “${map[f.key]}” isn't in this file.`);

  const periods = new Set<string>();
  const rows: RefreshRow[] = [];
  const noFigures: string[] = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const code = (cells[col("code")] ?? "").trim();
    if (!code) return;
    if (!/^[A-Za-z0-9]{1,20}$/.test(code)) return void errors.push(`Row ${line}: “${code.slice(0, 20)}” isn't an employee code.`);
    if (col("period_end") >= 0) {
      const raw = cells[col("period_end")] ?? "";
      const d = parseNzDate(raw);
      if (raw.trim() && !d) errors.push(`Row ${line}: the pay-period end “${raw.slice(0, 20)}” isn't a date.`);
      if (d) periods.add(d);
    }
    const v: Record<string, number | null> = {};
    for (const f of figureCols) {
      const n = parseNumber(cells[col(f.key)]);
      if (n === "bad") errors.push(`Row ${line} (code ${code}): “${(cells[col(f.key)] ?? "").slice(0, 20)}” in ${f.label} isn't a number.`);
      v[f.key] = n === "bad" ? null : n;
    }
    const has = (g: "annual" | "sick") => figureCols.some((f) => f.group === g && v[f.key] !== null && v[f.key] !== undefined);
    const annual = has("annual");
    const sick = has("sick");
    if (!annual && !sick) return void noFigures.push(code);
    const pick = (k: LeaveField, on: boolean) => (on && v[k] !== undefined ? v[k] : null);
    const figures: BalanceFigures = {
      annual_reported: annual,
      annual_earned_weeks: pick("annual_earned_weeks", annual),
      annual_accrued_weeks: pick("annual_accrued_weeks", annual),
      annual_taken_weeks: pick("annual_taken_weeks", annual),
      annual_balance_weeks: pick("annual_balance_weeks", annual),
      annual_equivalent_hours: pick("annual_equivalent_hours", annual),
      annual_reported_anniversary: null,
      sick_reported: sick,
      sick_earned_days: pick("sick_earned_days", sick),
      sick_taken_days: pick("sick_taken_days", sick),
      sick_balance_days: pick("sick_balance_days", sick),
      sick_reported_anniversary: null,
    };
    rows.push({ code, figures });
  });
  if (periods.size > 1) errors.push(`The file covers more than one pay-period end (${Array.from(periods).sort().join(", ")}). Export one pay period at a time.`);
  return { rows, errors: errors.slice(0, 30), periodFromFile: periods.size === 1 ? Array.from(periods)[0] : null, noFigures };
}

/** SHA-256 of the file's text, as hex: recognises a file imported before without keeping it. */
export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const msg = new Uint8Array(total);
  msg.set(bytes);
  msg[len] = 0x80;
  const bits = len * 8;
  const view = new DataView(msg.buffer);
  view.setUint32(total - 4, bits >>> 0);
  view.setUint32(total - 8, Math.floor(bits / 0x100000000));
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) >>> 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, "0")).join("");
}
