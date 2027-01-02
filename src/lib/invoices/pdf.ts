// The weekly invoice PDF, written by hand so no extra package is needed.
// It follows the Earlydesk invoice design: Beach Kids logo, DM Sans (embedded,
// with te reo Maori macrons), charcoal and lilac, the lilac "amount due"
// panel with the coastline illustration, the fee table, bank details with a
// "No fee" pill, and the centre's details a FamilyBoost claim needs. The same
// file goes to the family, to a test address and to the preview, so a test
// shows exactly what the family gets.

import type { Invoice, InvoiceLineItem } from "@/lib/types";
import { waivedView, noFeeWeeksSentence } from "@/lib/fees/pause";
import { ART, EARLYDESK, LOGO } from "@/lib/invoices/pdf-assets";
import { DM_SANS_BOLD, DM_SANS_REGULAR, type PdfFontData } from "@/lib/invoices/pdf-fonts";
import { accountHeadline, accountSummaryRows, summaryMoney, type AccountSummary } from "@/lib/invoices/account-summary";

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

/** A document property (title, author). These use PDF's own character set, not the page font's, so anything past plain letters goes in as Unicode. */
function infoString(s: string): string {
  const n = s.normalize("NFC");
  if (/^[\x20-\x7e]*$/.test(n)) return pdfString(encodeText(n));
  return `<FEFF${Array.from({ length: n.length }, (_, i) => n.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase()}>`;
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

export type PdfFont = "regular" | "bold" | "serif" | "mono";

/** Everything is DM Sans: headings ("serif") and account numbers ("mono") use the bold weight, as in the design. */
const fontData = (font: boolean | PdfFont): PdfFontData => {
  const kind: PdfFont = font === true ? "bold" : font === false ? "regular" : font;
  return kind === "regular" ? DM_SANS_REGULAR : DM_SANS_BOLD;
};

function charWidth(code: number, font: boolean | PdfFont): number {
  const w = code >= 32 && code <= 255 ? fontData(font).widths[code - 32] : 0;
  return w || fontData(font).widths[63 - 32];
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

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const LEFT = 42;
export const RIGHT = 553.2;
// The Earlydesk palette (RGB 0-1).
const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
export const CHARCOAL = rgb("#292735");
export const MUTED = rgb("#625F6D");
export const LILAC_INK = rgb("#62527E");
export const LILAC_SOFT = rgb("#EEE9F5");
export const TABLE_HEAD = rgb("#F6F4F9");
export const RULE = rgb("#E8E5EB");
export const GREEN_SOFT = rgb("#E9F3EC");
export const GREEN_INK = rgb("#365A45");
const FONT_NAME: Record<PdfFont, string> = { regular: "F1", bold: "F2", serif: "F2", mono: "F2" };

export const pdfMoney = (n: number) => money(n);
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

export class Page {
  ops: string[] = [];
  /** Text with its baseline at `y` (from the top of the page). */
  text(x: number, y: number, s: string, size: number, o: TextOpts = {}) {
    const font = o.font ?? "regular";
    const spacing = o.spacing ?? 0;
    const w = o.align === "right" ? textWidth(s, size, font) + spacing * Math.max(0, encodeText(s).length - 1) : 0;
    this.ops.push(`BT /${FONT_NAME[font]} ${size} Tf ${spacing ? `${spacing} Tc ` : "0 Tc "}${o.color ?? CHARCOAL} rg ${(x - w).toFixed(2)} ${(PAGE_H - y).toFixed(2)} Td ${pdfString(encodeText(s))} Tj ET`);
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
}

/** Shortens text with "…" so it fits a column. */
const hrs = (n: number) => `${Math.round(n * 100) / 100} h`;

const DAY_SHORT = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" } as const;

/** "Booked hours: Mon 7.5 h, Wed 7.5 h", or null when the days weren't saved with the line. */
export function bookedDaysText(days: Partial<Record<keyof typeof DAY_SHORT, number>> | undefined | null): string | null {
  if (!days) return null;
  const parts = (Object.keys(DAY_SHORT) as Array<keyof typeof DAY_SHORT>).filter((k) => (Number(days[k]) || 0) > 0).map((k) => `${DAY_SHORT[k]} ${hrs(Number(days[k]))}`);
  return parts.length ? `Booked hours: ${parts.join(", ")}` : null;
}

/** "22.5 h booked · 20 h 20 Hours ECE · 2.5 h at $7.50 an hour · sibling
 * discount -$1.88": how a child's fee was worked out, from what was saved
 * with the line. Left out when nothing was saved (older invoices) or when
 * the fee has since been changed by hand, so it can never disagree with
 * the amount beside it. */
export function feeDetailText(li: Pick<InvoiceLineItem, "fee_total" | "is_estimated" | "fee_detail">): string {
  const parts: string[] = [];
  const d = li.fee_detail;
  // No fees this week for this child: the reason families were given, and the usual fee it replaced.
  const waived = waivedView(li);
  if (waived) return [waived.reason, "No charge", ...(waived.usual > 0 ? [`Usual fee ${money(waived.usual)}`, `Waived -${money(waived.usual)}`] : [])].join("  ·  ");
  // Charged on the child's booking (no hours were entered for the week).
  const current = Boolean(d && d.v === 1 && cents(d.fee_total) === cents(li.fee_total));
  if (li.is_estimated) parts.push((current ? bookedDaysText(d?.days) : null) ?? "Booked hours");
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

export function fit(s: string, size: number, maxWidth: number, font: PdfFont = "regular"): string {
  if (textWidth(s, size, font) <= maxWidth) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}…`, size, font) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

const cents = (n: number) => Math.round(n * 100);

function drawInvoice(inv: InvoicePdfInput, pay: PaymentInfo, sum: AccountSummary | null = null): string[] {
  const pages: Page[] = [new Page()];
  let p = pages[0];
  const net = Math.round(inv.total_due * 100) / 100;
  const applied = inv.status === "paid" ? net : Math.min(net, Math.max(0, Math.round((inv.paid_amount ?? 0) * 100) / 100));
  const due = Math.max(0, (cents(net) - cents(applied)) / 100);
  const voided = inv.status === "void";
  // With an account summary (invoices sent from 0103 on), the big figure is
  // the total outstanding balance — unless the invoice has since been paid
  // or cancelled, which the panel says instead.
  const summary = voided ? null : sum;
  const head = summary && inv.status !== "paid" ? accountHeadline(summary, inv.due_date ? `Due ${longDate(inv.due_date)}` : "Due within 7 days") : null;
  const settled = head ? head.nothingToPay : cents(due) === 0;

  // Spacing follows the design (measured in points on A4). With more
  // children, a breakdown under each name or a note, it tightens so the
  // invoice stays on one page; past that it carries on over the page.
  // The note to the family, and under it any earlier no-fee weeks to mention (0160).
  const noFeeNote = sum?.noFeeWeeks?.length && inv.status !== "void" ? noFeeWeeksSentence(sum.noFeeWeeks) : "";
  const ownNote = inv.notes && inv.notes.trim() ? wrapText(inv.notes.trim(), 11, RIGHT - LEFT) : [];
  const noteLines = [...ownNote, ...(ownNote.length && noFeeNote ? [""] : []), ...(noFeeNote ? wrapText(noFeeNote, 11, RIGHT - LEFT) : [])];
  const subLines = new Map(inv.line_items.map((li) => [li, feeDetailText(li) ? wrapText(feeDetailText(li), 8.6, cols().net - cols().child) : []] as const));
  const extra = (li: (typeof inv.line_items)[number]) => { const n = subLines.get(li)?.length ?? 0; return n ? 4 + n * 11 : 0; };
  const roomy = { row: 38.1, rowBase: 24.5, totals: 93.4, tStep: 25.2, bankHead: 35.1, bankFirst: 35.3, bankStep: 35.4, bankNote: 29.3, gapPanel: 37.8, footGap: 20.8, footer: 123.2, foot: [28.7, 49.8, 69.2, 101.1], sumHead: 34, sumStep: 24, sumTotal: 44 };
  // Invoices with an account summary have more to fit, so their compact spacing is a little tighter;
  // invoices without one keep exactly the spacing they were sent with.
  const snug = summary
    ? { row: 26, rowBase: 17.5, totals: 72, tStep: 19.5, bankHead: 25, bankFirst: 26, bankStep: 22.5, bankNote: 20, gapPanel: 20, footGap: 12, footer: 92, foot: [24, 41, 57, 79], sumHead: 25, sumStep: 17.5, sumTotal: 33 }
    : { row: 28, rowBase: 18.5, totals: 72, tStep: 19.5, bankHead: 28, bankFirst: 30, bankStep: 26, bankNote: 22, gapPanel: 26, footGap: 16, footer: 98, foot: [25, 43, 60, 84], sumHead: 26, sumStep: 18, sumTotal: 34 };
  // The account summary table: only when something was owing (or in credit) before this invoice.
  const summaryRows = summary ? accountSummaryRows(summary) : [];
  const showSummary = summaryRows.length > 0;
  const summaryH = (S: typeof roomy) => S.sumHead + S.sumStep * (summaryRows.length - 1) + S.sumTotal;
  // From the divider above "Bank transfer" to the line under the bank details.
  const bankH = (S: typeof roomy) => (voided ? 0 : settled ? 55 : S.bankHead + S.bankFirst + S.bankStep * 2 + S.bankNote);
  const heightWith = (S: typeof roomy) =>
    310.4 + (voided ? 40 : 0) + S.gapPanel + 47.7 + inv.line_items.reduce((n, l) => n + S.row + extra(l), inv.line_items.length ? 0 : S.row) + (showSummary ? summaryH(S) : S.totals) + (noteLines.length ? 34 + noteLines.length * 15 : 0) + bankH(S) + S.footGap + S.footer;
  // Tighten only as much as this invoice needs: anywhere from the design's spacing (roomy) to the compact one (snug).
  const need = heightWith(roomy) - PAGE_H;
  const t = need <= 0 ? 0 : Math.min(1, need / Math.max(1, heightWith(roomy) - heightWith(snug)));
  const S = mixLayout(roomy, snug, t);

  // Header: logo, title, invoice number and date, a divider.
  p.image("ImLogo", 34.9, 10.8, 101.9, 101.9);
  p.text(RIGHT, 57.2, "Weekly invoice", 23.6, { font: "bold", align: "right", spacing: -0.55 });
  p.text(RIGHT, 79.9, `${inv.invoice_number}  ·  Issued ${shortDate(inv.issued_date)}`, 12, { color: MUTED, align: "right" });
  p.line(LEFT, 109.5, RIGHT);

  let y = 126.2;
  if (voided) {
    const msg = "Cancelled  ·  This invoice is not payable";
    p.roundRect(LEFT, y - 4, RIGHT - LEFT, 28, 14, LILAC_SOFT);
    p.text((LEFT + RIGHT) / 2 + textWidth(msg, 11, "bold") / 2, y + 14, msg, 11, { font: "bold", color: LILAC_INK, align: "right" });
    y += 40;
  }

  // Billed to / billing period
  p.text(LEFT, y + 11.7, "Billed to", 11.7, { color: MUTED });
  p.text(RIGHT, y + 11.7, "Billing period", 11.7, { color: MUTED, align: "right" });
  p.text(LEFT, y + 33.5, fit(inv.bill_payer_name, 15.1, 300, "bold"), 15.1, { font: "bold", spacing: -0.2 });
  p.text(RIGHT, y + 33.5, billingPeriod(inv.week_start_date), 15.1, { font: "bold", align: "right", spacing: -0.2 });
  y += 55.2;

  // The lilac panel with the coastline
  const panelH = 129;
  p.roundRect(LEFT, y, RIGHT - LEFT, panelH, 12, LILAC_SOFT);
  const artW = (panelH * ART.width) / ART.height;
  p.image("ImArt", RIGHT - artW, y, artW, panelH, { x: LEFT, y, w: RIGHT - LEFT, h: panelH, r: 12 });
  const label = head ? head.label : voided ? "Not payable" : settled ? "Balance remaining" : cents(applied) > 0 ? "Left to pay" : "Amount due";
  p.text(63.1, y + 31.3, label, 13.4, { font: "bold", color: LILAC_INK, spacing: -0.15 });
  const figure = money(head ? head.figure : voided ? 0 : due);
  const figSize = textWidth(figure, 41.2, "bold") > 240 ? 32 : 41.2;
  p.text(61.4, y + 79.3, figure, figSize, { font: "bold", spacing: -1.3 });
  p.text(61.4 + textWidth(figure, figSize, "bold") - 1.3 * (figure.length - 1) + 8, y + 77.5, "NZD", 10.9, { font: "bold", color: LILAC_INK });
  const textRoom = RIGHT - artW - 63.1 + 40;
  if (head && head.hint.includes(" · ")) {
    // "Includes $90.00 of previous outstanding fees" / "Due …" on two lines.
    head.hint.split(" · ").slice(0, 2).forEach((t, i) => p.text(63.1, y + 100.5 + i * 15.2, fit(t, 11.7, textRoom), 11.7));
  } else {
    p.text(63.1, y + 106.1, fit(head ? head.hint : voided ? "This invoice was cancelled" : settled ? "Paid in full. Thank you" : inv.due_date ? `Due ${longDate(inv.due_date)}` : "Due within 7 days", 13.4, textRoom), 13.4);
  }
  y += panelH + S.gapPanel;

  // Fee table
  const c = cols();
  const tableHead = () => {
    p.roundRect(LEFT, y, RIGHT - LEFT, 30, 6, TABLE_HEAD);
    p.text(c.child, y + 20, "Child", 10.9, { font: "bold", color: LILAC_INK });
    p.text(c.room, y + 20, "Room", 10.9, { font: "bold", color: LILAC_INK });
    p.text(c.fee, y + 20, "Fees", 10.9, { font: "bold", color: LILAC_INK, align: "right" });
    p.text(c.winz, y + 20, "WINZ", 10.9, { font: "bold", color: LILAC_INK, align: "right" });
    p.text(c.net, y + 20, "Net fees", 10.9, { font: "bold", color: LILAC_INK, align: "right" });
    y += 30;
  };
  const continued = () => {
    p = new Page();
    pages.push(p);
    p.text(LEFT, 44, `${pay.centreName}  ·  Invoice ${inv.invoice_number} (continued)`, 11, { color: MUTED });
    p.line(LEFT, 58, RIGHT);
    y = 78;
  };
  p.text(LEFT, y, "This week’s fees", 17.7, { font: "bold", spacing: -0.35 });
  p.text(RIGHT, y, "All amounts in NZD", 11.7, { color: MUTED, align: "right" });
  y += 17.7;
  tableHead();
  for (const li of inv.line_items) {
    const rowH = S.row + extra(li);
    if (y + rowH > PAGE_H - 70) {
      continued();
      tableHead();
    }
    p.text(c.child, y + S.rowBase, fit(li.child_name, 12.6, c.room - c.child - 10), 12.6);
    (subLines.get(li) ?? []).forEach((t, i) => p.text(c.child, y + S.rowBase + 13 + i * 11, t, 8.6, { color: MUTED }));
    p.text(c.room, y + S.rowBase, fit(li.room_name ?? "—", 12.6, 120), 12.6);
    p.text(c.fee, y + S.rowBase, money(li.fee_total), 12.6, { align: "right" });
    p.text(c.winz, y + S.rowBase, li.winz_payment > 0 ? `-${money(li.winz_payment)}` : money(0), 12.6, { align: "right" });
    p.text(c.net, y + S.rowBase, money(li.parent_pays), 12.6, { align: "right" });
    y += rowH;
    p.line(LEFT, y, RIGHT);
  }
  if (inv.line_items.length === 0) {
    p.text(c.child, y + S.rowBase, "No charges this week.", 12.6, { color: MUTED });
    y += S.row;
    p.line(LEFT, y, RIGHT);
  }

  // Account summary: previous outstanding fees (or credit), this week's fees, and the total amount owing.
  if (showSummary && summary) {
    if (y + summaryH(S) > PAGE_H - 40) continued();
    p.text(LEFT, y + S.sumHead - 8, "Account summary", 14.3, { font: "bold", spacing: -0.3 });
    p.text(RIGHT, y + S.sumHead - 8, `As at ${shortDate(summary.asAt)}`, 10.9, { color: MUTED, align: "right" });
    const top = y + S.sumHead;
    const lines = summaryRows.filter((r) => r.emphasis !== "total");
    lines.forEach((r, i) => {
      const base = top + S.sumStep * (i + 1) - S.sumStep * 0.32;
      p.text(LEFT + 14, base, r.label, 12.6);
      p.text(RIGHT - 14, base, summaryMoney(r.amount, r.minus).replace("−", "-"), 12.6, { align: "right" });
      if (i < lines.length - 1) p.line(LEFT, top + S.sumStep * (i + 1), RIGHT);
    });
    const total = summaryRows[summaryRows.length - 1];
    const bandY = top + S.sumStep * lines.length + 6;
    const bandH = S.sumTotal - 8;
    p.roundRect(LEFT, bandY, RIGHT - LEFT, bandH, 10, LILAC_SOFT);
    p.text(LEFT + 14, bandY + bandH / 2 + 4.6, total.label, 13.4, { font: "bold", color: LILAC_INK, spacing: -0.15 });
    p.text(RIGHT - 14, bandY + bandH / 2 + 6, summaryMoney(total.amount), 17.7, { font: "bold", align: "right", spacing: -0.3 });
    y += summaryH(S);
  }

  // Totals
  if (!showSummary && y + S.totals > PAGE_H - 40) continued();
  if (!showSummary) {
  p.text(c.child, y + S.tStep - 1, "Net fees for this period", 12.6, { font: "bold" });
  p.text(c.net, y + S.tStep - 1, money(net), 12.6, { font: "bold", align: "right" });
  p.text(c.child, y + S.tStep * 2 - 0.8, "Payments and credits applied", 12.6);
  p.text(c.net, y + S.tStep * 2 - 0.8, cents(applied) > 0 ? `-${money(applied)}` : money(0), 12.6, { align: "right" });
  p.text(c.child, y + S.tStep * 3 - 0.9, voided ? "Not payable" : "Amount due", 14.3, { font: "bold", color: LILAC_INK });
  p.text(c.net, y + S.tStep * 3 - 0.9, money(voided ? 0 : due), 14.3, { font: "bold", color: LILAC_INK, align: "right" });
  y += S.totals;
  p.line(LEFT, y, RIGHT);
  }

  // A note to the family, if there is one
  if (noteLines.length) {
    if (y + 34 + noteLines.length * 15 > PAGE_H - 40) continued();
    p.text(LEFT, y + 24, "Note", 11, { font: "bold", color: LILAC_INK });
    y += 26;
    for (const l of noteLines) {
      y += 15;
      p.text(LEFT, y, l, 11);
    }
    y += 8;
  }

  // How to pay
  if (y + bankH(S) + S.footGap + S.footer > PAGE_H + 0.5 && y + bankH(S) > PAGE_H - 30) continued();
  if (!settled && !voided) {
    const head = y + S.bankHead;
    p.text(LEFT, head, "Bank transfer", 16.8, { font: "bold", spacing: -0.35 });
    const pillX = LEFT + textWidth("Bank transfer", 16.8, "bold") - 0.35 * 12 + 12;
    p.roundRect(pillX, head - 14.3, 50.5, 18.5, 9.25, GREEN_SOFT);
    p.text(pillX + 9.2, head - 1.4, "No fee", 10.5, { font: "bold", color: GREEN_INK });
    const rows: Array<[string, string]> = [
      ["Account name", pay.accountName],
      ["Account number", formatBankAccount(pay.accountNumber)],
      ["Reference", pay.reference || inv.invoice_number],
    ];
    rows.forEach(([k, v], i) => {
      const b = head + S.bankFirst + i * S.bankStep;
      p.text(LEFT, b, k, 12.6, { color: MUTED });
      p.text(RIGHT, b, fit(v, 13.4, RIGHT - LEFT - 140, "bold"), 13.4, { font: "bold", align: "right" });
      if (i < rows.length - 1) p.line(LEFT, b + 11.5, RIGHT);
    });
    const last = head + S.bankFirst + 2 * S.bankStep;
    const bankNote = pay.cardPayments
      ? "To pay by card, use the link in your invoice email. A card fee applies."
      : summary && summary.broughtForward > 0
      ? "If you’ve already paid the total amount owing, thank you — there’s nothing more to do."
      : "If you’ve paid in full or your automatic payment covers this invoice, you’re all sorted.";
    p.text(LEFT, last + S.bankNote, fit(bankNote, 11.7, RIGHT - LEFT), 11.7, { color: MUTED });
    y = last + S.bankNote;
  } else if (settled && !voided) {
    p.text(LEFT, y + 34, "Thank you", 16.8, { font: "bold", spacing: -0.35 });
    p.text(LEFT, y + 55, head ? (summary && summary.totalOutstanding < 0 ? "Your account is in credit. There’s nothing to pay this week." : "There’s nothing to pay this week.") : "This invoice is paid in full. There’s nothing more to pay.", 11.7, { color: MUTED });
    y += 55;
  }

  // Centre details (the provider details a FamilyBoost claim needs)
  let f = Math.max(y + S.footGap, PAGE_H - S.footer);
  if (f + S.footer > PAGE_H + 0.5) {
    continued();
    f = 90;
  }
  p.line(LEFT, f, RIGHT);
  const [r1, r2, r3, r4] = S.foot;
  p.text(LEFT, f + r1, pay.centreName, 13.4, { font: "bold" });
  if (pay.email) p.text(RIGHT, f + r1, pay.email, 12.6, { font: "bold", color: LILAC_INK, align: "right" });
  if (pay.address) p.text(LEFT, f + r2, fit(pay.address, 11.7, 300), 11.7, { color: MUTED });
  p.text(RIGHT, f + (pay.email ? r2 : r1), pay.phone, 11.7, { color: MUTED, align: "right" });
  const numbers = [pay.licenceNumber ? `ECE licence ${pay.licenceNumber}` : null, pay.gstNumber ? `GST no. ${pay.gstNumber}` : null].filter(Boolean).join("  ·  ");
  if (numbers) p.text(LEFT, f + (pay.address ? r3 : r2), numbers, 11.4, { color: MUTED });
  // A small Earlydesk mark, opposite the licence and GST numbers.
  const markW = 54;
  p.image("ImApp", RIGHT - markW, f + r3 - 9.5, markW, (markW * EARLYDESK.height) / EARLYDESK.width);
  p.text(LEFT, f + r4, fit(`Fees are shown after 20 Hours ECE and any discounts. WINZ is the Work and Income childcare subsidy.${pay.gstNumber ? " Amounts include GST." : ""}`, 8.6, RIGHT - LEFT, "regular"), 8.6, { color: LILAC_INK });

  pages.forEach((pg, i) => {
    if (pages.length > 1) pg.text(PAGE_W / 2 + 22, PAGE_H - 14, `Page ${i + 1} of ${pages.length}`, 8.6, { color: MUTED, align: "right" });
  });
  return pages.map((pg) => pg.ops.join("\n"));
}

/** A spacing in between two others: t = 0 gives `a`, t = 1 gives `b`. */
function mixLayout<T extends Record<string, number | number[]>>(a: T, b: T, t: number): T {
  const out: Record<string, number | number[]> = {};
  for (const k of Object.keys(a)) {
    const x = a[k];
    const y = b[k];
    out[k] = Array.isArray(x) ? x.map((v, i) => v + ((y as number[])[i] - v) * t) : x + ((y as number) - x) * t;
  }
  return out as T;
}

/** Table columns: where each starts (left-aligned) or ends (right-aligned). */
function cols() {
  return { child: 51.3, room: 193.4, fee: 375, winz: 456.5, net: 544.8 };
}

/** "12 Dec 2026" */
export function shortDate(iso: string | null | undefined): string {
  const l = longDate(iso);
  return l ? l.replace(/ ([A-Z][a-z]+) /, (_, m: string) => ` ${m.slice(0, 3)} `) : "";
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
export function buildInvoicePdf(inv: InvoicePdfInput, pay: PaymentInfo, summary: AccountSummary | null = null): Uint8Array {
  return assemblePdf(drawInvoice(inv, pay, summary), `Invoice ${inv.invoice_number}`, pay.centreName);
}

/** Pages drawn with `Page` (their content streams) as a PDF file, with DM Sans and the Beach Kids pictures. */
export type ExtraImage = { name: string; width: number; height: number; jpegBase64: string };

export function assemblePdf(contents: string[], title: string, author: string, extraImages: ExtraImage[] = []): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  // 1 catalog, 2 pages, 3-4 fonts, 5-6 font descriptors, 7 info, then per
  // page: page + content, then the two font files and three pictures last
  // (so the readable text comes first in the file).
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const first = 8;
  const pageIds = contents.map((_, i) => first + i * 2);
  const fileIds = [0, 1].map((i) => first + contents.length * 2 + i);
  const imageIds = [0, 1, 2].map((i) => first + contents.length * 2 + 2 + i);
  const extraIds = extraImages.map((_, i) => first + contents.length * 2 + 5 + i);
  const extraRes = extraImages.map((img, i) => ` /${img.name} ${extraIds[i]} 0 R`).join("");
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${contents.length} >>`);
  const enc = `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [${DIFFERENCES}] >>`;
  const fonts: Array<[PdfFontData, string]> = [[DM_SANS_REGULAR, "EDSUBA"], [DM_SANS_BOLD, "EDSUBB"]];
  fonts.forEach(([font, tag], i) => add(`<< /Type /Font /Subtype /TrueType /BaseFont /${tag}+${font.name} /FirstChar 32 /LastChar 255 /Widths [${font.widths.join(" ")}] /FontDescriptor ${5 + i} 0 R /Encoding ${enc} >>`));
  fonts.forEach(([font, tag], i) =>
    add(`<< /Type /FontDescriptor /FontName /${tag}+${font.name} /Flags 32 /FontBBox [${font.bbox.join(" ")}] /ItalicAngle 0 /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.capHeight} /StemV ${i ? 140 : 80} /FontFile2 ${fileIds[i]} 0 R >>`)
  );
  add(`<< /Title ${infoString(title)} /Author ${infoString(author)} /Producer (Earlydesk) >>`);
  contents.forEach((c, i) => {
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /ImLogo ${imageIds[0]} 0 R /ImArt ${imageIds[1]} 0 R /ImApp ${imageIds[2]} 0 R${extraRes} >> >> /Contents ${pageIds[i] + 1} 0 R >>`
    );
    add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  for (const [font] of fonts) {
    const data = fromBase64(font.deflatedBase64);
    add(`<< /Length ${data.length} /Length1 ${font.length1} /Filter /FlateDecode >>\nstream\n${data}\nendstream`);
  }
  for (const img of [LOGO, ART, EARLYDESK, ...extraImages]) {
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
