// The centre safety checking register as an A4 PDF, for ERO and management.
// Same rows and wording as the on-screen register (register.ts).

import { LEFT, LILAC_INK, LILAC_SOFT, MUTED, PAGE_H, Page, RIGHT, RULE, TABLE_HEAD, assemblePdf, fit, wrapText } from "@/lib/invoices/pdf";
import { OVERSEAS_EXISTING_DEADLINE } from "@/lib/safety-checks/status";
import { shortDate, type RegisterRow } from "@/lib/safety-checks/register";

export type RegisterPdfInput = {
  rows: RegisterRow[];
  summary: { total: number; current: number; dueSoon: number; overdue: number; missing: number; review: number; inProgress: number; overseasOutstanding: number };
  today: string;
  centreName: string;
  preparedBy: string;
};

const SIZE = 8.4;
const LINE = 10.6;
const BOTTOM = PAGE_H - 60;
// Column x positions and widths (A4 portrait, 511 pt between the margins).
const COLS = [
  { key: "who", title: "Staff member", w: 118 },
  { key: "status", title: "Status", w: 92 },
  { key: "last", title: "Last completed", w: 100 },
  { key: "next", title: "Next due", w: 56 },
  { key: "overseas", title: "Overseas convictions", w: 88 },
  { key: "decision", title: "Decision", w: 57 },
] as const;

export function registerPdfName(today: string): string {
  return `Safety checking register ${today}.pdf`;
}

type Cell = Array<{ text: string; bold?: boolean; muted?: boolean }>;

function cells(r: RegisterRow): Record<(typeof COLS)[number]["key"], Cell> {
  return {
    who: [{ text: r.name, bold: true }, ...(r.role ? [{ text: r.role, muted: true }] : []), { text: r.worker, muted: true }],
    status: [{ text: r.statusText, bold: true }, ...(r.statusNote ? [{ text: r.statusNote, muted: true }] : [])],
    last: r.lastCompleted === "—" ? [{ text: "None recorded", muted: true }] : [{ text: r.lastCompleted }, { text: r.checkType, muted: true }, { text: `by ${r.completedBy}`, muted: true }, { text: `Record: ${r.record}`, muted: true }],
    next: [{ text: r.nextDue }],
    overseas: [{ text: r.overseas }],
    decision: [{ text: r.decision }],
  };
}

export function buildSafetyRegisterPdf(input: RegisterPdfInput): Uint8Array {
  const pages: Page[] = [];
  let p!: Page;
  let y = 0;
  const xs: number[] = [];
  COLS.reduce((x, c) => (xs.push(x), x + c.w), LEFT);

  const tableHead = () => {
    p.rect(LEFT, y, RIGHT - LEFT, 20, TABLE_HEAD);
    COLS.forEach((c, i) => p.text(xs[i] + 5, y + 13.5, c.title, 8, { font: "bold", color: MUTED }));
    y += 24;
  };
  const newPage = () => {
    p = new Page();
    pages.push(p);
    y = 48;
    if (pages.length > 1) {
      p.text(LEFT, y, `${input.centreName} · Safety checking register · as at ${shortDate(input.today)}`, 9, { color: MUTED });
      y += 16;
      tableHead();
    }
  };

  newPage();
  p.image("ImLogo", 34.9, 12, 70, 70);
  p.text(RIGHT, 44, "Safety checking register", 20, { font: "bold", align: "right", spacing: -0.4 });
  p.text(RIGHT, 62, `${input.centreName} · as at ${shortDate(input.today)}`, 10.5, { color: MUTED, align: "right" });
  p.text(RIGHT, 76, fit(`Prepared by ${input.preparedBy || "—"} · Children's Act 2014 · Safety Checks Regulations 2015`, 9, 380), 9, { color: MUTED, align: "right" });
  p.line(LEFT, 90, RIGHT);
  y = 104;

  // Summary strip
  const s = input.summary;
  const stats: Array<[string, number]> = [
    ["Current staff", s.total],
    ["Current", s.current],
    ["Due soon", s.dueSoon],
    ["Overdue", s.overdue],
    ["Missing", s.missing],
    ["Needs review", s.review],
  ];
  const boxW = (RIGHT - LEFT - 5 * 6) / 6;
  stats.forEach(([label, n], i) => {
    const x = LEFT + i * (boxW + 6);
    p.roundRect(x, y, boxW, 44, 8, LILAC_SOFT);
    p.text(x + 10, y + 22, String(n), 15, { font: "bold" });
    p.text(x + 10, y + 36, fit(label, 8, boxW - 16), 8, { color: LILAC_INK });
  });
  y += 58;
  const notes = [
    s.overseasOutstanding > 0
      ? `${s.overseasOutstanding} core ${s.overseasOutstanding === 1 ? "worker's" : "workers'"} overseas convictions not yet considered: required for existing core workers by ${shortDate(OVERSEAS_EXISTING_DEADLINE)}.`
      : "Overseas convictions have been considered for every core worker who needs it.",
    s.inProgress > 0 ? `${s.inProgress} ${s.inProgress === 1 ? "check is" : "checks are"} in progress and not yet complete.` : null,
    "A check is only listed as completed once it has been recorded with its date. An uploaded document alone is shown as Needs review.",
  ].filter(Boolean) as string[];
  for (const n of notes) {
    for (const l of wrapText(n, 9, RIGHT - LEFT)) {
      p.text(LEFT, y, l, 9);
      y += 12;
    }
  }
  y += 8;
  tableHead();

  if (input.rows.length === 0) {
    p.text(LEFT + 5, y + 10, "No current staff.", SIZE, { color: MUTED });
  }
  for (const r of input.rows) {
    const c = cells(r);
    const wrapped = COLS.map((col) => c[col.key].flatMap((part) => wrapText(part.text, SIZE, col.w - 10, part.bold ? "bold" : "regular").map((t) => ({ ...part, text: t }))));
    const h = Math.max(...wrapped.map((lines) => lines.length)) * LINE + 10;
    if (y + h > BOTTOM) newPage();
    wrapped.forEach((lines, i) => lines.forEach((ln, k) => p.text(xs[i] + 5, y + 9 + k * LINE, ln.text, SIZE, { font: ln.bold ? "bold" : "regular", color: ln.muted ? MUTED : undefined })));
    y += h;
    p.line(LEFT, y - 3, RIGHT, RULE, 0.5);
  }

  const n = pages.length;
  pages.forEach((pg, i) => {
    pg.line(LEFT, PAGE_H - 42, RIGHT, RULE, 0.6);
    pg.text(LEFT, PAGE_H - 27, fit(`${input.centreName} · Confidential: staff safety checking records. Keep securely and only as long as needed.`, 8, RIGHT - LEFT - 70), 8, { color: MUTED });
    pg.text(RIGHT, PAGE_H - 27, `Page ${i + 1} of ${n}`, 8, { color: MUTED, align: "right" });
  });
  return assemblePdf(pages.map((pg) => pg.ops.join("\n")), `Safety checking register ${input.today}`, input.centreName);
}
