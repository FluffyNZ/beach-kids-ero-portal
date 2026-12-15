// Smartly "Employee Pay (Detailed)" report, exported as CSV (0119). Pure and
// client-safe. Reads the pay lines exactly as reported: the pay period end
// date, hours paid, leave hours, days paid, normal pay and gross pay. Hours
// are only ever taken from the hours columns — never worked out from pay.
//
// Two layouts are read:
//   - one row per pay line with an employee name (and maybe code) column;
//   - Smartly's grouped layout: a row with just the employee's name, then
//     their pay lines, then "Totals for Employee" (which is skipped).
import { parseCsv, parseNumber, parseNzDate } from "@/lib/payroll/leave-csv";

export type PayLine = {
  name: string;
  code: string | null;
  periodEnd: string;
  hoursPaid: number;
  leaveHours: number;
  daysPaid: number | null;
  normalPay: number | null;
  grossPay: number | null;
  /** 1-based line in the file, for messages. */
  line: number;
};

export type PayHistoryRead = { lines: PayLine[]; errors: string[]; layout: "flat" | "grouped" | null };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS: Record<string, (h: string) => boolean> = {
  periodEnd: (h) => ["ppedate", "payperiodend", "payperiodenddate", "periodend", "periodenddate", "ppe"].includes(norm(h)),
  hoursPaid: (h) => norm(h) === "hourspaid",
  leaveHours: (h) => norm(h) === "leavehours",
  daysPaid: (h) => norm(h) === "dayspaid",
  normalPay: (h) => norm(h) === "normalpay",
  grossPay: (h) => norm(h) === "grosspay",
  name: (h) => ["employee", "employeename", "name"].includes(norm(h)),
  code: (h) => ["employeecode", "code", "employeeid"].includes(norm(h)),
};

const money = (v: string | undefined) => {
  const n = parseNumber((v ?? "").replace(/\$/g, ""));
  return n === "bad" ? "bad" : n;
};

export function readPayHistory(text: string): PayHistoryRead {
  let table = parseCsv(text);
  const errors: string[] = [];
  const isHead = (r: string[]) => r.some(COLS.periodEnd) && r.some(COLS.hoursPaid);
  let headerAt = table.findIndex(isHead);
  if (headerAt === -1) {
    // Smartly sometimes splits headings over two rows ("Hours" / "Paid").
    const two = table.findIndex((r, i) => i + 1 < table.length && isHead(r.map((c, j) => `${c} ${table[i + 1][j] ?? ""}`.trim())));
    if (two !== -1) {
      const merged = table[two].map((c, j) => `${c} ${table[two + 1][j] ?? ""}`.trim());
      table = [...table.slice(0, two), merged, ...table.slice(two + 2)];
      headerAt = two;
    }
  }
  if (headerAt === -1) return { lines: [], errors: ["This doesn't look like Smartly's Employee Pay (Detailed) report: there's no PPE Date and Hours Paid heading."], layout: null };
  const head = table[headerAt];
  const at = (k: keyof typeof COLS) => head.findIndex(COLS[k]);
  const idx = { periodEnd: at("periodEnd"), hoursPaid: at("hoursPaid"), leaveHours: at("leaveHours"), daysPaid: at("daysPaid"), normalPay: at("normalPay"), grossPay: at("grossPay"), name: at("name"), code: at("code") };
  if (idx.leaveHours === -1) errors.push("There's no Leave Hours column, so paid leave can't be counted. Export the report with leave hours.");
  const layout: "flat" | "grouped" = idx.name !== -1 ? "flat" : "grouped";
  const lines: PayLine[] = [];
  const body = table.slice(headerAt + 1);
  const dateIn = (r: string[]) => (idx.periodEnd >= 0 && r[idx.periodEnd] ? parseNzDate(r[idx.periodEnd]) : null);
  let current: string | null = null;

  body.forEach((r, i) => {
    const lineNo = headerAt + 2 + i;
    const filled = r.filter((c) => c !== "");
    if (/^totals?\b/i.test(filled[0] ?? "") || filled.some((c) => /^totals for/i.test(c))) return;
    const date = dateIn(r);
    if (layout === "grouped" && !date) {
      // A label row: the employee's name if pay lines follow it, else a pay group or department.
      const next = body.slice(i + 1).find((x) => x.some((c) => c !== ""));
      if (filled.length >= 1 && next && dateIn(next)) current = filled[0].replace(/\s+/g, " ").trim();
      return;
    }
    if (!date) {
      if (filled.length) errors.push(`Line ${lineNo}: no pay period end date.`);
      return;
    }
    const name = layout === "flat" ? (r[idx.name] ?? "").replace(/\s+/g, " ").trim() : current;
    if (!name) {
      errors.push(`Line ${lineNo}: pay line with no employee.`);
      return;
    }
    const hp = parseNumber(r[idx.hoursPaid]);
    const lh = idx.leaveHours >= 0 ? parseNumber(r[idx.leaveHours]) : null;
    const dp = idx.daysPaid >= 0 ? parseNumber(r[idx.daysPaid]) : null;
    const np = idx.normalPay >= 0 ? money(r[idx.normalPay]) : null;
    const gp = idx.grossPay >= 0 ? money(r[idx.grossPay]) : null;
    if ([hp, lh, dp, np, gp].includes("bad")) {
      errors.push(`Line ${lineNo} (${name}, ${date}): a figure couldn't be read.`);
      return;
    }
    lines.push({
      name,
      code: idx.code >= 0 ? r[idx.code] || null : null,
      periodEnd: date,
      hoursPaid: (hp as number | null) ?? 0,
      leaveHours: (lh as number | null) ?? 0,
      daysPaid: dp as number | null,
      normalPay: np as number | null,
      grossPay: gp as number | null,
      line: lineNo,
    });
  });
  if (!lines.length && !errors.length) errors.push("No pay lines were found in the file.");
  return { lines, errors: errors.slice(0, 40), layout };
}
