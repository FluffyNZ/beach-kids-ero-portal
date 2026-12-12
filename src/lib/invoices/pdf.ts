// A one-page invoice PDF, written by hand so no extra package is needed.
// Uses the PDF viewer's built-in Helvetica, with te reo Māori macrons
// (ā ē ī ō ū and capitals) mapped into the font's encoding so names and
// words like whānau print correctly. The same file goes to the family and
// to a test address, so a test shows exactly what the family will get.

import type { Invoice } from "@/lib/types";
import { fmtDate, fmtWeek } from "@/lib/finance-format";
import { formatCurrency } from "@/lib/utils";

export type InvoicePdfInput = Pick<
  Invoice,
  "invoice_number" | "bill_payer_name" | "week_start_date" | "issued_date" | "due_date" | "total_due" | "subtotal" | "winz_total" | "notes" | "line_items"
>;

export type PaymentInfo = { accountName: string; accountNumber: string; reference: string; phone: string; centreName: string };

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

function charWidth(code: number, bold: boolean): number {
  const table = bold ? W_BOLD : W_REG;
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

export function textWidth(s: string, size: number, bold = false): number {
  return (encodeText(s).reduce((w, c) => w + charWidth(c, bold), 0) * size) / 1000;
}

/** Splits text into lines no wider than maxWidth. */
export function wrapText(s: string, size: number, maxWidth: number, bold = false): string[] {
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
// Page drawing.
// ---------------------------------------------------------------------------

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 48;
const CHARCOAL = "0.161 0.153 0.208";
const MUTED = "0.42 0.41 0.47";
const LILAC = "0.957 0.941 0.984";
const RULE = "0.86 0.85 0.89";

class Page {
  ops: string[] = [];
  text(x: number, y: number, s: string, size: number, opts: { bold?: boolean; color?: string; align?: "left" | "right" } = {}) {
    const w = opts.align === "right" ? textWidth(s, size, opts.bold) : 0;
    this.ops.push(`BT /${opts.bold ? "F2" : "F1"} ${size} Tf ${opts.color ?? CHARCOAL} rg ${(x - w).toFixed(2)} ${y.toFixed(2)} Td ${pdfString(encodeText(s))} Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, fill: string) {
    this.ops.push(`${fill} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  line(x1: number, y: number, x2: number, color = RULE, width = 0.75) {
    this.ops.push(`${color} RG ${width} w ${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`);
  }
}

/** Shortens text with "…" so it fits a column. */
function fit(s: string, size: number, maxWidth: number, bold = false): string {
  if (textWidth(s, size, bold) <= maxWidth) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}…`, size, bold) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function drawInvoice(inv: InvoicePdfInput, pay: PaymentInfo): string[] {
  const pages: Page[] = [new Page()];
  let p = pages[0];
  let y = PAGE_H - M;
  const right = PAGE_W - M;
  const newPage = () => {
    p = new Page();
    pages.push(p);
    y = PAGE_H - M;
    p.text(M, y - 12, `${pay.centreName} · Invoice ${inv.invoice_number} (continued)`, 10, { color: MUTED });
    y -= 36;
  };

  // Header
  p.text(M, y - 20, pay.centreName, 20, { bold: true });
  p.text(right, y - 20, "INVOICE", 20, { bold: true, align: "right" });
  p.text(right, y - 38, inv.invoice_number, 11, { align: "right", color: MUTED });
  y -= 70;

  // Bill to + dates
  p.text(M, y, "BILL TO", 8, { bold: true, color: MUTED });
  p.text(M, y - 16, fit(inv.bill_payer_name, 12, 250, true), 12, { bold: true });
  const facts: Array<[string, string]> = [
    ["Billing week", fmtWeek(inv.week_start_date)],
    ["Issued", fmtDate(inv.issued_date)],
    ["Due", inv.due_date ? fmtDate(inv.due_date) : "Within 7 days"],
  ];
  facts.forEach(([k, v], i) => {
    p.text(right - 120, y - i * 16, k, 9, { color: MUTED, align: "right" });
    p.text(right, y - i * 16, v, 10, { bold: k === "Due", align: "right" });
  });
  y -= 64;

  // Line items
  const cols = { child: M + 8, room: M + 200, fee: right - 170, winz: right - 90, pays: right - 8 };
  const header = () => {
    p.rect(M, y - 8, right - M, 24, LILAC);
    p.text(cols.child, y, "CHILD", 8, { bold: true, color: MUTED });
    p.text(cols.room, y, "ROOM", 8, { bold: true, color: MUTED });
    p.text(cols.fee, y, "FEE", 8, { bold: true, color: MUTED, align: "right" });
    p.text(cols.winz, y, "WINZ", 8, { bold: true, color: MUTED, align: "right" });
    p.text(cols.pays, y, "FAMILY PAYS", 8, { bold: true, color: MUTED, align: "right" });
    y -= 28;
  };
  header();
  const lines = inv.line_items.length ? inv.line_items : [];
  for (const li of lines) {
    if (y < M + 200) {
      newPage();
      header();
    }
    p.text(cols.child, y, fit(li.child_name, 10, cols.room - cols.child - 10), 10, { bold: true });
    if (li.is_estimated) p.text(cols.child, y - 12, "Estimated from booked hours", 8, { color: MUTED });
    p.text(cols.room, y, fit(li.room_name ?? "—", 10, cols.fee - cols.room - 70), 10);
    p.text(cols.fee, y, formatCurrency(li.fee_total), 10, { align: "right" });
    p.text(cols.winz, y, li.winz_payment > 0 ? `-${formatCurrency(li.winz_payment)}` : "—", 10, { align: "right" });
    p.text(cols.pays, y, formatCurrency(li.parent_pays), 10, { align: "right" });
    y -= li.is_estimated ? 26 : 20;
    p.line(M, y + 8, right);
  }
  if (!lines.length) {
    p.text(cols.child, y, "No charges this week.", 10, { color: MUTED });
    y -= 20;
  }
  y -= 8;
  p.text(cols.winz, y, "Total due", 12, { bold: true, align: "right" });
  p.text(cols.pays, y, formatCurrency(inv.total_due), 14, { bold: true, align: "right" });
  y -= 30;

  // Note
  if (inv.notes && inv.notes.trim()) {
    const noteLines = wrapText(inv.notes.trim(), 10, right - M - 16);
    if (y - noteLines.length * 14 < M + 150) newPage();
    p.text(M, y, "NOTE", 8, { bold: true, color: MUTED });
    y -= 16;
    for (const l of noteLines) {
      p.text(M, y, l, 10);
      y -= 14;
    }
    y -= 12;
  }

  // How to pay
  if (y < M + 140) newPage();
  const boxH = 104;
  p.rect(M, y - boxH + 12, right - M, boxH, LILAC);
  p.text(M + 14, y - 6, "How to pay", 11, { bold: true });
  const payRows: Array<[string, string]> = [
    ["Account name", pay.accountName],
    ["Account number", pay.accountNumber],
    ["Reference", pay.reference || inv.invoice_number],
    ["Due", inv.due_date ? fmtDate(inv.due_date) : "Within 7 days of this invoice"],
  ];
  payRows.forEach(([k, v], i) => {
    p.text(M + 14, y - 26 - i * 16, k, 9, { color: MUTED });
    p.text(M + 120, y - 26 - i * 16, fit(v, 10, right - M - 140, k === "Reference"), 10, { bold: k === "Reference" });
  });
  y -= boxH + 16;

  p.text(M, Math.max(y, M + 10), `Questions? Call or text Administration on ${pay.phone}, or reply to the invoice email.`, 9, { color: MUTED });
  pages.forEach((pg, i) => {
    if (pages.length > 1) pg.text(right, M - 20, `Page ${i + 1} of ${pages.length}`, 8, { color: MUTED, align: "right" });
  });
  return pages.map((pg) => pg.ops.join("\n"));
}

/** The invoice as PDF bytes. */
export function buildInvoicePdf(inv: InvoicePdfInput, pay: PaymentInfo): Uint8Array {
  const contents = drawInvoice(inv, pay);
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) ;
  // 1 catalog, 2 pages, 3 font regular, 4 font bold, 5 info, then per page: page + content.
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const pageIds = contents.map((_, i) => 6 + i * 2);
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${contents.length} >>`);
  const enc = `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [${DIFFERENCES}] >>`;
  add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding ${enc} >>`);
  add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding ${enc} >>`);
  add(`<< /Title ${pdfString(encodeText(`Invoice ${inv.invoice_number}`))} /Author ${pdfString(encodeText(pay.centreName))} /Producer (Earlydesk) >>`);
  contents.forEach((c, i) => {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`);
    add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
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
