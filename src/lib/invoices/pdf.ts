// The weekly invoice PDF, written by hand so no extra package is needed.
// It follows the Beach Kids invoice design: coloured top bar, logo, serif
// headings, the sand "amount due" panel with the Waihi coast illustration,
// the fee table and bank details. It uses the PDF viewer's built-in Times,
// Helvetica and Courier, with te reo Māori macrons mapped into each font,
// and three small embedded pictures. The same file goes to the family, to
// a test address and to the preview, so a test shows exactly what the
// family gets.

import type { Invoice, InvoiceLineItem } from "@/lib/types";
import { ART, EARLYDESK, LOGO } from "@/lib/invoices/pdf-assets";

export type InvoicePdfInput = Pick<
  Invoice,
  "invoice_number" | "bill_payer_name" | "week_start_date" | "issued_date" | "due_date" | "total_due" | "subtotal" | "winz_total" | "notes" | "line_items"
> & {
  /** Payments and credits already applied to this invoice when the PDF is made. */
  paid_amount?: number;
  status?: Invoice["status"];
};

/** Who is being paid, and the centre details an invoice needs (FamilyBoost asks for the provider's name, address and numbers). */
export type PaymentInfo = {
  accountName: string;
  accountNumber: string;
  reference: string;
  phone: string;
  centreName: string;
  address?: string | null;
  licenceNumber?: string | null;
  gstNumber?: string | null;
  email?: string | null;
  /** Card payments are offered from the invoice email. */
  cardPayments?: boolean;
};

// ---------------------------------------------------------------------------
// Text encoding: WinAnsi, with ten unused or rarely used codes given the
// macron vowels. Anything the font can't show becomes "?".
// ---------------------------------------------------------------------------

const MACRONS: Array<[string, number, string]> = [
  ["Ā", 129, "Amacron"],
  ["ā", 141, "amacron"],
  ["Ē", 143, "Emacron"],
  ["ē", 144, "emacron"],
  ["Ī", 157, "Imacron"],
  ["ī", 131, "imacron"],
  ["Ō", 134, "Omacron"],
  ["ō", 135, "omacron"],
  ["Ū", 136, "Umacron"],
  ["ū", 137, "umacron"],
];
const WIN_ANSI_EXTRA: Record<string, number> = { "–": 150, "—": 151, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "…": 133, "€": 128 };
const CODE_OF = new Map<string, number>([...MACRONS.map(([ch, code]) => [ch, code] as [string, number]), ...Object.entries(WIN_ANSI_EXTRA)]);
const DIFFERENCES = MACRONS.map(([, code, name]) => `${code} /${name}`).join(" ");

export function encodeText(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize("NFC")) {
    const c = ch.codePointAt(0) as number;
    if (c >= 32 && c < 127) out.push(c);
    else if (CODE_OF.has(ch)) out.push(CODE_OF.get(ch) as number);
    else if (c >= 160 && c <= 255) out.push(c);
    else if (ch === "\n" || ch === "\t") out.push(32);
    else out.push(63);
  }
  return out;
}

function pdfString(codes: number[]): string {
  let s = "(";
  for (const c of codes) {
    if (c === 40 || c === 41 || c === 92) s += "\\" + String.fromCharCode(c);
    else if (c < 32 || c > 126) s += "\\" + c.toString(8).padStart(3, "0");
    else s += String.fromCharCode(c);
  }
  return s + ")";
}

// Helvetica and Helvetica-Bold widths (per 1000) for characters 32–126.
const W_REG = "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584".split(",").map(Number);
const W_BOLD = "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584".split(",").map(Number);

const W_TIMES = "250,333,408,500,500,833,778,180,333,333,500,564,250,333,250,278,500,500,500,500,500,500,500,500,500,500,278,278,564,564,564,444,921,722,667,667,722,611,556,722,722,333,389,722,611,889,722,722,556,722,667,556,611,722,722,944,722,722,611,333,278,333,469,500,333,444,500,444,500,444,333,500,500,278,278,500,278,778,500,500,500,500,333,389,278,500,500,722,500,500,444,480,200,480,541".split(",").map(Number);

export type PdfFont = "regular" | "bold" | "serif" | "mono";

function charWidth(code: number, font: boolean | PdfFont): number {
  const kind: PdfFont = font === true ? "bold" : font === false ? "regular" : font;
  if (kind === "mono") return 600;
  const bold = kind === "bold";
  const table = kind === "serif" ? W_TIMES : bold ? W_BOLD : W_REG;
  if (code >= 32 && code < 127) return table[code - 32];
  const macron = MACRONS.find(([, c]) => c === code);
  if (macron) return table[macron[0].normalize("NFD").charCodeAt(0) - 32];
  if (code === 150) return 556;
  if (code === 151 || code === 133) return 1000;
  if (code >= 145 && code <= 148) return bold ? 500 : 333;
  if (code >= 192) {
    const base = String.fromCharCode(code).normalize("NFD").charCodeAt(0);
    if (base >= 32 && base < 127) return table[base - 32];
  }
  return 556;
}

export function textWidth(s: string, size: number, bold: boolean | PdfFont = false): number {
  return (encodeText(s).reduce((w, c) => w + charWidth(c, bold), 0) * size) / 1000;
}

/** Splits text into lines no wider than maxWidth. */
export function wrapText(s: string, size: number, maxWidth: number, bold: boolean | PdfFont = false): string[] {
  const lines: string[] = [];
  for (const para of s.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxWidth || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Page drawing. Positions are in points from the TOP-left of an A4 page,
// taken from the approved design.
// ---------------------------------------------------------------------------

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 46;
const RIGHT = 549.3;
const NAVY = "0.082 0.220 0.286";
const TEAL = "0 0.412 0.392";
const MUTED = "0.282 0.380 0.439";
const BROWN = "0.475 0.325 0.216";
const SAND = "1 0.961 0.875";
const PALE = "0.933 0.957 0.953";
const RULE = "0.863 0.906 0.902";
const BAR = ["0.898 0.451 0.341", "0.957 0.718 0.275", "0.420 0.659 0.537", "0.145 0.553 0.576"];
const FONT_NAME: Record<PdfFont, string> = { regular: "F1", bold: "F2", serif: "F3", mono: "F4" };

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "19 December 2026" for a YYYY-MM-DD date. */
export function longDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** "7–11 December 2026" for the Monday of a billing week. */
export function billingPeriod(weekStart: string): string {
  const d = new Date(`${weekStart}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4);
  const end = d.toISOString().slice(0, 10);
  const a = longDate(weekStart);
  const b = longDate(end);
  if (weekStart.slice(0, 7) === end.slice(0, 7)) return `${a.split(" ")[0]}–${b}`;
  if (weekStart.slice(0, 4) === end.slice(0, 4)) return `${a.slice(0, -5)} – ${b}`;
  return `${a} – ${b}`;
}
/** 020466034537700 or "BNZ 02 0466 0345377 000" as 02-0466-0345377-000. */
export function formatBankAccount(s: string): string {
  const n = s.replace(/\D/g, "");
  if (n.length < 15 || n.length > 16) return s.trim();
  return [n.slice(0, 2), n.slice(2, 6), n.slice(6, 13), n.slice(13)].join("-");
}

type TextOpts = { font?: PdfFont; color?: string; align?: "left" | "right"; spacing?: number };

class Page {
  ops: string[] = [];
  /** Text with its baseline at `y` (from the top of the page). */
  text(x: number, y: number, s: string, size: number, o: TextOpts = {}) {
    const font = o.font ?? "regular";
    const spacing = o.spacing ?? 0;
    const w = o.align === "right" ? textWidth(s, size, font) + spacing * Math.max(0, encodeText(s).length - 1) : 0;
    this.ops.push(`BT /${FONT_NAME[font]} ${size} Tf ${spacing ? `${spacing} Tc ` : "0 Tc "}${o.color ?? NAVY} rg ${(x - w).toFixed(2)} ${(PAGE_H - y).toFixed(2)} Td ${pdfString(encodeText(s))} Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, fill: string) {
    this.ops.push(`${fill} rg ${x.toFixed(2)} ${(PAGE_H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  private roundPath(x: number, y: number, w: number, h: number, r: number): string {
    const k = 0.5523 * r;
    const [x0, x1, y0, y1] = [x, x + w, PAGE_H - y - h, PAGE_H - y];
    const n = (v: number) => v.toFixed(2);
    return [
      `${n(x0 + r)} ${n(y0)} m`,
      `${n(x1 - r)} ${n(y0)} l ${n(x1 - r + k)} ${n(y0)} ${n(x1)} ${n(y0 + r - k)} ${n(x1)} ${n(y0 + r)} c`,
      `${n(x1)} ${n(y1 - r)} l ${n(x1)} ${n(y1 - r + k)} ${n(x1 - r + k)} ${n(y1)} ${n(x1 - r)} ${n(y1)} c`,
      `${n(x0 + r)} ${n(y1)} l ${n(x0 + r - k)} ${n(y1)} ${n(x0)} ${n(y1 - r + k)} ${n(x0)} ${n(y1 - r)} c`,
      `${n(x0)} ${n(y0 + r)} l ${n(x0)} ${n(y0 + r - k)} ${n(x0 + r - k)} ${n(y0)} ${n(x0 + r)} ${n(y0)} c h`,
    ].join(" ");
  }
  roundRect(x: number, y: number, w: number, h: number, r: number, fill: string) {
    this.ops.push(`${fill} rg ${this.roundPath(x, y, w, h, r)} f`);
  }
  line(x1: number, y: number, x2: number, color = RULE, width = 0.75) {
    this.ops.push(`${color} RG ${width} w ${x1.toFixed(2)} ${(PAGE_H - y).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_H - y).toFixed(2)} l S`);
  }
  /** A picture, optionally clipped to a rounded box. */
  image(name: string, x: number, y: number, w: number, h: number, clip?: { x: number; y: number; w: number; h: number; r: number }) {
    this.ops.push(`q ${clip ? `${this.roundPath(clip.x, clip.y, clip.w, clip.h, clip.r)} W n ` : ""}${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(PAGE_H - y - h).toFixed(2)} cm /${name} Do Q`);
  }
  topBar() {
    BAR.forEach((c, i) => this.rect((PAGE_W / 4) * i, 0, PAGE_W / 4 + 0.5, 4.5, c));
  }
}

/** Shortens text with "…" so it fits a column. */
const hrs = (n: number) => `${Math.round(n * 100) / 100} h`;

/** "22.5 h booked · 20 h 20 Hours ECE · 2.5 h at $7.50 an hour · sibling
 * discount -$1.88": how a child's fee was worked out, from what was saved
 * with the line. Left out when nothing was saved (older invoices) or when
 * the fee has since been changed by hand, so it can never disagree with
 * the amount beside it. */
export function feeDetailText(li: Pick<InvoiceLineItem, "fee_total" | "is_estimated" | "fee_detail">): string {
  const parts: string[] = [];
  if (li.is_estimated) parts.push("Estimated from booked hours");
  const d = li.fee_detail;
  if (d && d.v === 1 && cents(d.fee_total) === cents(li.fee_total)) {
    if (d.basis === "fixed") {
      parts.push("Fixed weekly fee");
      if (d.booked_hours > 0) parts.push(`${hrs(d.booked_hours)} booked`);
      if (d.ece_hours > 0) parts.push(`${hrs(d.ece_hours)} 20 Hours ECE`);
    } else {
      parts.push(`${hrs(d.booked_hours)} booked`);
      parts.push(d.ece_hours > 0 ? `${hrs(d.ece_hours)} 20 Hours ECE (free)` : "no 20 Hours ECE");
      parts.push(`${hrs(d.charged_hours)} at ${money(d.hourly_rate)} an hour`);
      if (d.sibling_discount > 0) parts.push(`sibling discount -${money(d.sibling_discount)}`);
    }
    if (d.other_discounts > 0) parts.push(`discount -${money(d.other_discounts)}`);
  }
  return parts.join("  ·  ");
}

function fit(s: string, size: number, maxWidth: number, font: PdfFont = "regular"): string {
  if (textWidth(s, size, font) <= maxWidth) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}…`, size, font) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

const cents = (n: number) => Math.round(n * 100);

function drawInvoice(inv: InvoicePdfInput, pay: PaymentInfo): string[] {
  const pages: Page[] = [new Page()];
  let p = pages[0];
  const net = Math.round(inv.total_due * 100) / 100;
  const applied = inv.status === "paid" ? net : Math.min(net, Math.max(0, Math.round((inv.paid_amount ?? 0) * 100) / 100));
  const due = Math.max(0, (cents(net) - cents(applied)) / 100);
  const settled = cents(due) === 0;
  const voided = inv.status === "void";

  // Spacing follows the design when everything fits on one page; with more
  // children or a note it tightens a little so the invoice stays on one page.
  const noteLines = inv.notes && inv.notes.trim() ? wrapText(inv.notes.trim(), 10.3, RIGHT - LEFT) : [];
  const bankBlock = voided ? 0 : settled ? 82 : 151;
  // The small line(s) under a child's name: how the fee was worked out.
  const subLines = new Map(inv.line_items.map((li) => [li, feeDetailText(li) ? wrapText(feeDetailText(li), 8, RIGHT - LEFT - 24) : []] as const));
  const extra = (li: (typeof inv.line_items)[number]) => { const n = subLines.get(li)?.length ?? 0; return n ? 9 + (n - 1) * 10 : 0; };
  const heightWith = (rowH: number, _estH: number, totals: number, bank: number, footer: number, gaps: number) =>
    150 + (voided ? 42 : 0) + 52 + 114 + gaps + 30 + inv.line_items.reduce((n, l) => n + rowH + extra(l), inv.line_items.length ? 0 : rowH) + totals + (noteLines.length ? 30 + noteLines.length * 14 : 0) + bank + 12 + footer;
  const tight = heightWith(35, 44, 83, bankBlock, 112, 59) > PAGE_H;
  const S = tight
    ? { rowH: 27, estH: 36, totals: 72, bank: voided ? 0 : settled ? 66 : 128, footer: 98, gapPanel: 32, gapHead: 14, bankStep: 18 }
    : { rowH: 35, estH: 44, totals: 83, bank: bankBlock, footer: 112, gapPanel: 41, gapHead: 18, bankStep: 21 };

  // Header
  p.topBar();
  p.image("ImLogo", 37.5, 16.5, 118, 118);
  p.text(RIGHT, 51, "Weekly invoice", 29, { font: "serif", align: "right" });
  p.text(RIGHT, 73, inv.invoice_number, 11.4, { font: "bold", color: TEAL, align: "right" });
  p.text(RIGHT, 94, `Issued ${longDate(inv.issued_date)}`, 10, { color: MUTED, align: "right" });

  let y = 150;
  if (voided) {
    const msg = "VOID   /   This invoice has been cancelled and is not payable.";
    p.roundRect(LEFT, y - 13, RIGHT - LEFT, 28, 6, SAND);
    p.text((LEFT + RIGHT) / 2 + textWidth(msg, 9.4, "bold") / 2, y + 5, msg, 9.4, { font: "bold", color: BROWN, align: "right" });
    y += 42;
  }

  // Billed to / billing period
  p.text(LEFT, y + 9, "BILLED TO", 8.6, { font: "bold", color: TEAL, spacing: 0.6 });
  p.text(RIGHT, y + 9, "BILLING PERIOD", 8.6, { font: "bold", color: TEAL, spacing: 0.6, align: "right" });
  p.text(LEFT, y + 30, fit(inv.bill_payer_name, 13.5, 290, "bold"), 13.5, { font: "bold" });
  p.text(RIGHT, y + 30, billingPeriod(inv.week_start_date), 13.5, { font: "bold", align: "right" });
  y += 52;

  // Amount panel with the coast illustration
  const panelH = 114;
  p.roundRect(LEFT, y, RIGHT - LEFT, panelH, 9, SAND);
  const artW = (panelH * ART.width) / ART.height;
  p.image("ImArt", RIGHT - artW, y, artW, panelH, { x: LEFT, y, w: RIGHT - LEFT, h: panelH, r: 9 });
  p.text(65, y + 25.5, settled ? "NOTHING TO PAY ON THIS INVOICE" : cents(applied) > 0 ? "LEFT TO PAY ON THIS INVOICE" : "AMOUNT DUE ON THIS INVOICE", 9, { font: "bold", color: BROWN, spacing: 0.7 });
  p.text(64, y + 69, money(due), 34, { font: "bold" });
  p.text(65, y + 93.5, settled ? "Paid in full — thank you" : inv.due_date ? `Due ${longDate(inv.due_date)}` : "Due within 7 days", 11.4);
  y += panelH + S.gapPanel;

  // Fee table
  const cols = { child: 56, room: 192, fee: 376.3, winz: 460.3, net: 539.3 };
  const tableHead = () => {
    p.roundRect(LEFT, y, RIGHT - LEFT, 30, 5, PALE);
    p.text(cols.child, y + 18.5, "Child", 10, { font: "bold", color: MUTED });
    p.text(cols.room, y + 18.5, "Room", 10, { font: "bold", color: MUTED });
    p.text(cols.fee, y + 18.5, "Fees", 10, { font: "bold", color: MUTED, align: "right" });
    p.text(cols.winz, y + 18.5, "WINZ", 10, { font: "bold", color: MUTED, align: "right" });
    p.text(cols.net, y + 18.5, "Net fees", 10, { font: "bold", color: MUTED, align: "right" });
    y += 30;
  };
  const continued = () => {
    p = new Page();
    pages.push(p);
    p.topBar();
    p.text(LEFT, 40, `${pay.centreName} · Invoice ${inv.invoice_number} (continued)`, 10, { color: MUTED });
    y = 60;
  };
  p.text(LEFT, y, "This week’s fees", 19, { font: "serif" });
  p.text(RIGHT, y - 2, "All amounts in NZD", 10, { color: MUTED, align: "right" });
  y += S.gapHead;
  tableHead();
  const base = S.rowH * 0.6;
  for (const li of inv.line_items) {
    const rowH = S.rowH + extra(li);
    if (y + rowH > PAGE_H - 70) {
      continued();
      tableHead();
    }
    p.text(cols.child, y + base, fit(li.child_name, 10.8, cols.room - cols.child - 10), 10.8);
    (subLines.get(li) ?? []).forEach((t, i) => p.text(cols.child, y + base + 12 + i * 10, t, 8, { color: MUTED }));
    p.text(cols.room, y + base, fit(li.room_name ?? "—", 10.8, 110), 10.8);
    p.text(cols.fee, y + base, money(li.fee_total), 10.8, { align: "right" });
    p.text(cols.winz, y + base, li.winz_payment > 0 ? `-${money(li.winz_payment)}` : money(0), 10.8, { align: "right" });
    p.text(cols.net, y + base, money(li.parent_pays), 10.8, { align: "right" });
    y += rowH;
    p.line(LEFT, y, RIGHT);
  }
  if (inv.line_items.length === 0) {
    p.text(cols.child, y + base, "No charges this week.", 10.8, { color: MUTED });
    y += S.rowH;
    p.line(LEFT, y, RIGHT);
  }

  // Totals
  if (y + S.totals > PAGE_H - 40) continued();
  const tStep = (S.totals - 16) / 3;
  p.text(cols.child, y + tStep - 0.8, "Total net fees for this period", 10.8, { font: "bold" });
  p.text(cols.net, y + tStep - 0.8, money(net), 10.8, { font: "bold", align: "right" });
  p.text(cols.child, y + tStep * 2 - 0.2, "Payments and credits applied", 10.8);
  p.text(cols.net, y + tStep * 2 - 0.2, cents(applied) > 0 ? `-${money(applied)}` : money(0), 10.8, { align: "right" });
  p.text(cols.child, y + tStep * 3 + 0.5, "Amount due on this invoice", 13, { font: "bold", color: TEAL });
  p.text(cols.net, y + tStep * 3 + 0.5, money(due), 13, { font: "bold", color: TEAL, align: "right" });
  y += S.totals;
  p.line(LEFT, y, RIGHT);

  // A note to the family, if there is one
  if (noteLines.length) {
    if (y + 30 + noteLines.length * 14 > PAGE_H - 40) continued();
    p.text(LEFT, y + 22, "NOTE", 8.6, { font: "bold", color: TEAL, spacing: 0.6 });
    y += 24;
    for (const l of noteLines) {
      y += 14;
      p.text(LEFT, y, l, 10.3);
    }
    y += 6;
  }

  // How to pay
  if (y + S.bank + 8 + S.footer > PAGE_H && y + S.bank > PAGE_H - 30) continued();
  if (!settled && !voided) {
    const head = tight ? 30 : 35;
    p.text(LEFT, y + head, "Bank transfer", 19, { font: "serif" });
    const rows: Array<[string, string, PdfFont, number]> = [
      ["Account name", pay.accountName, "bold", 10.8],
      ["Account number", formatBankAccount(pay.accountNumber), "mono", 11],
      ["Your reference", pay.reference || inv.invoice_number, "mono", 11],
    ];
    rows.forEach(([k, v, font, size], i) => {
      p.text(LEFT, y + head + 25.5 + i * S.bankStep, k, 10.5, { color: MUTED });
      p.text(183, y + head + 25.5 + i * S.bankStep, fit(v, size, RIGHT - 183, font), size, { font });
    });
    p.text(LEFT, y + head + 25.5 + 2 * S.bankStep + (tight ? 20 : 25), pay.cardPayments ? "For card payments, use the button in your invoice email. If you’ve paid in full, you’re all sorted." : "If you’ve already paid in full, or your automatic payment covers this, you’re all sorted.", 10.3, { color: MUTED });
    y += S.bank;
  } else if (settled && !voided) {
    p.text(LEFT, y + (tight ? 30 : 35), "Thank you", 19, { font: "serif" });
    p.text(LEFT, y + (tight ? 52 : 58), "This invoice is paid in full. There’s nothing more to pay.", 10.5, { color: MUTED });
    y += S.bank;
  }

  // Centre details (the provider details a FamilyBoost claim needs)
  let f = Math.max(y + (tight ? 6 : 12), PAGE_H - S.footer - (tight ? 8 : 22));
  if (f + S.footer > PAGE_H) {
    continued();
    f = 90;
  }
  const fs = tight ? 0.86 : 1;
  p.line(LEFT, f, RIGHT);
  p.text(LEFT, f + 27.5 * fs, pay.centreName, 12, { font: "bold" });
  if (pay.address) p.text(LEFT, f + 47.5 * fs, fit(pay.address, 10.3, 300), 10.3);
  const numbers = [pay.licenceNumber ? `ECE licence ${pay.licenceNumber}` : null, pay.gstNumber ? `GST no. ${pay.gstNumber}` : null].filter(Boolean).join("     ");
  if (numbers) p.text(LEFT, f + (pay.address ? 68.5 : 47.5) * fs, numbers, 10, { color: NAVY });
  p.text(RIGHT, f + 27.5 * fs, "Questions about your invoice?", 10.3, { font: "bold", align: "right" });
  if (pay.email) p.text(RIGHT, f + 47.5 * fs, pay.email, 10.3, { color: TEAL, align: "right" });
  p.text(RIGHT, f + (pay.email ? 68.5 : 47.5) * fs, pay.phone, 10.3, { color: TEAL, align: "right" });
  const small = wrapText(`Fees are shown after 20 Hours ECE and any discounts. WINZ is the Work and Income childcare subsidy.${pay.gstNumber ? " Amounts include GST." : ""}`, 8.2, RIGHT - LEFT - 80);
  small.forEach((l, i) => p.text(LEFT, f + S.footer - 8 - (small.length - 1 - i) * 10.5, l, 8.2, { color: MUTED }));
  p.image("ImApp", RIGHT - 62, f + S.footer - 20, 62, (62 * EARLYDESK.height) / EARLYDESK.width);

  pages.forEach((pg, i) => {
    if (pages.length > 1) pg.text(PAGE_W / 2 + 20, PAGE_H - 14, `Page ${i + 1} of ${pages.length}`, 8, { color: MUTED, align: "right" });
  });
  return pages.map((pg) => pg.ops.join("\n"));
}

const decoded = new Map<string, string>();
/** The bytes of a base64 picture as a binary string (works on the server and in tests, no Buffer needed). */
function fromBase64(b64: string): string {
  const hit = decoded.get(b64);
  if (hit) return hit;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const value = new Map(Array.from(B64).map((ch, i) => [ch, i] as [string, number]));
  let out = "";
  for (let i = 0; i < clean.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < clean.length ? value.get(clean[i + k]) ?? 0 : -1));
    const n = (c[0] << 18) | (Math.max(0, c[1]) << 12) | (Math.max(0, c[2]) << 6) | Math.max(0, c[3]);
    out += String.fromCharCode((n >> 16) & 255);
    if (c[2] >= 0) out += String.fromCharCode((n >> 8) & 255);
    if (c[3] >= 0) out += String.fromCharCode(n & 255);
  }
  decoded.set(b64, out);
  return out;
}

/** The invoice as PDF bytes. */
export function buildInvoicePdf(inv: InvoicePdfInput, pay: PaymentInfo): Uint8Array {
  const contents = drawInvoice(inv, pay);
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  // 1 catalog, 2 pages, 3-6 fonts, 7 info, then per page: page + content, then the three pictures last.
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const first = 8;
  const pageIds = contents.map((_, i) => first + i * 2);
  const imageIds = [0, 1, 2].map((i) => first + contents.length * 2 + i);
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${contents.length} >>`);
  const enc = `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [${DIFFERENCES}] >>`;
  for (const base of ["Helvetica", "Helvetica-Bold", "Times-Roman", "Courier-Bold"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding ${enc} >>`);
  add(`<< /Title ${pdfString(encodeText(`Invoice ${inv.invoice_number}`))} /Author ${pdfString(encodeText(pay.centreName))} /Producer (Earlydesk) >>`);
  contents.forEach((c, i) => {
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> /XObject << /ImLogo ${imageIds[0]} 0 R /ImArt ${imageIds[1]} 0 R /ImApp ${imageIds[2]} 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`
    );
    add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  for (const img of [LOGO, ART, EARLYDESK]) {
    const data = fromBase64(img.jpegBase64);
    add(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n${data}\nendstream`);
  }
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 for an email attachment (works on the server and in tests). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? "=" : B64[(n >> 6) & 63]) + (c === undefined ? "=" : B64[n & 63]);
  }
  return s;
}

/** The attachment's file name, e.g. "Invoice BK-INV-0123.pdf". */
export function invoicePdfName(invoiceNumber: string): string {
  return `Invoice ${invoiceNumber.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
}
