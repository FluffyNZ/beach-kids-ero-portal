// The Teaching Council registrations register as an A4 PDF, for ERO and
// management. Same rows and wording as the on-screen view (register.ts).
import { LEFT, LILAC_INK, LILAC_SOFT, MUTED, PAGE_H, Page, RIGHT, RULE, TABLE_HEAD, assemblePdf, fit, wrapText } from "@/lib/invoices/pdf";
import { longDateNz } from "@/lib/registration/rules";
import type { RegisterFilter, RegistrationRow } from "@/lib/registration/register";

export type RegistrationPdfInput = {
  rows: RegistrationRow[];
  counts: Record<RegisterFilter, number>;
  /** "Expiring soon", "matching “Smith”"…; empty for everyone. */
  showing: string;
  today: string;
  centreName: string;
  preparedBy: string;
};

const SIZE = 8.4;
const LINE = 10.6;
const BOTTOM = PAGE_H - 60;
// 511 pt between the margins.
const COLS = [
  { key: "who", title: "Staff member", w: 118 },
  { key: "number", title: "Registration", w: 58 },
  { key: "cert", title: "Practising certificate", w: 112 },
  { key: "expires", title: "Expires", w: 70 },
  { key: "status", title: "Status", w: 63 },
  { key: "verified", title: "Verification", w: 90 },
] as const;

type Cell = Array<{ text: string; bold?: boolean; muted?: boolean }>;

function cells(r: RegistrationRow): Record<(typeof COLS)[number]["key"], Cell> {
  return {
    who: [{ text: r.name, bold: true }, ...(r.registeredName ? [{ text: `Registered as ${r.registeredName}`, muted: true }] : []), ...(r.role ? [{ text: r.role, muted: true }] : [])],
    number: [{ text: r.number ?? "—", muted: !r.number }],
    cert: [{ text: r.certificate, muted: r.missing }],
    expires: [{ text: r.expiry ? longDateNz(r.expiry) : "—", muted: !r.expiry }],
    status: [{ text: r.stateText, bold: r.state === "expired" || r.missing }],
    verified: [{ text: r.verification, muted: r.verification === "—" }],
  };
}

export function buildRegistrationPdf(input: RegistrationPdfInput): Uint8Array {
  const pages: Page[] = [];
  let p!: Page;
  let y = 0;
  const xs: number[] = [];
  COLS.reduce((x, c) => (xs.push(x), x + c.w), LEFT);
  const title = "Teaching Council registrations";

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
      p.text(LEFT, y, fit(`${input.centreName} · ${title} · as at ${longDateNz(input.today)}`, 9, RIGHT - LEFT), 9, { color: MUTED });
      y += 16;
      tableHead();
    }
  };

  newPage();
  p.image("ImLogo", 34.9, 12, 70, 70);
  p.text(RIGHT, 44, title, 20, { font: "bold", align: "right", spacing: -0.4 });
  p.text(RIGHT, 62, `${input.centreName} · as at ${longDateNz(input.today)}`, 10.5, { color: MUTED, align: "right" });
  p.text(RIGHT, 76, fit(`Prepared by ${input.preparedBy || "—"}${input.showing ? ` · Showing: ${input.showing}` : ""}`, 9, 380), 9, { color: MUTED, align: "right" });
  p.line(LEFT, 90, RIGHT);
  y = 104;

  const c = input.counts;
  const stats: Array<[string, number]> = [
    ["Listed", c.all],
    ["Current", c.current],
    ["Expiring soon", c.expiring],
    ["Expired", c.expired],
    ["Missing", c.missing],
    ["To verify", c.awaiting],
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
    "Expiring soon means within 90 days. A certificate is only shown as checked once someone has recorded a matching Teaching Council register check for it as it now stands; a date on its own never counts.",
    "“From notes, not checked” means the details are still read from Qualifications notes and haven't been moved to registration records.",
  ];
  for (const n of notes) {
    for (const l of wrapText(n, 9, RIGHT - LEFT)) {
      p.text(LEFT, y, l, 9);
      y += 12;
    }
  }
  y += 8;
  tableHead();

  if (input.rows.length === 0) p.text(LEFT + 5, y + 10, "Nobody to list.", SIZE, { color: MUTED });
  for (const r of input.rows) {
    const cl = cells(r);
    const wrapped = COLS.map((col) => cl[col.key].flatMap((part) => wrapText(part.text, SIZE, col.w - 10, part.bold ? "bold" : "regular").map((t) => ({ ...part, text: t }))));
    const h = Math.max(...wrapped.map((lines) => lines.length)) * LINE + 10;
    if (y + h > BOTTOM) newPage();
    wrapped.forEach((lines, i) => lines.forEach((ln, k) => p.text(xs[i] + 5, y + 9 + k * LINE, ln.text, SIZE, { font: ln.bold ? "bold" : "regular", color: ln.muted ? MUTED : undefined })));
    y += h;
    p.line(LEFT, y - 3, RIGHT, RULE, 0.5);
  }

  const n = pages.length;
  pages.forEach((pg, i) => {
    pg.line(LEFT, PAGE_H - 42, RIGHT, RULE, 0.6);
    pg.text(LEFT, PAGE_H - 27, fit(`${input.centreName} · Confidential staff records. The public register at teachingcouncil.nz has the latest details.`, 8, RIGHT - LEFT - 70), 8, { color: MUTED });
    pg.text(RIGHT, PAGE_H - 27, `Page ${i + 1} of ${n}`, 8, { color: MUTED, align: "right" });
  });
  return assemblePdf(pages.map((pg) => pg.ops.join("\n")), `${title} ${input.today}`, input.centreName);
}
