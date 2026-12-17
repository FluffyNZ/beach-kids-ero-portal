// The signed safety check record (A4 PDF) saved to the person's profile when
// a checklist is completed. Drawn with the invoice PDF's pieces (DM Sans,
// Beach Kids logo), plus the drawn signature as a JPEG.

import { CHARCOAL, LEFT, LILAC_INK, LILAC_SOFT, MUTED, PAGE_H, Page, RIGHT, RULE, assemblePdf, fit, toBase64, wrapText } from "@/lib/invoices/pdf";
import { KIND_LABEL } from "@/lib/safety-checks/status";
import { DECISIONS, checkReference, concernsFrom, longDate, summarySections, type ChecklistAnswers, type ChecklistCtx } from "@/lib/safety-checks/checklist";

export type SafetyPdfInput = {
  checkId: string;
  centreName: string;
  personName: string;
  role: string | null;
  workerType: "core" | "non_core";
  ctx: ChecklistCtx;
  answers: ChecklistAnswers;
  completedOn: string;
  nextDue: string;
  /** The drawn signature as JPEG bytes (white background), if any. */
  signature: { jpeg: Uint8Array; width: number; height: number } | null;
};

/** Width and height from a JPEG's frame header, or null if it isn't a JPEG. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

/** "data:image/jpeg;base64,…" → bytes, or null. */
export function jpegFromDataUrl(url: unknown): Uint8Array | null {
  if (typeof url !== "string") return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return null;
  return decodeBase64(m[1]);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < clean.length ? B64.indexOf(clean[i + k]) : -1));
    const n = (c[0] << 18) | (Math.max(0, c[1]) << 12) | (Math.max(0, c[2]) << 6) | Math.max(0, c[3]);
    out[o++] = (n >> 16) & 255;
    if (c[2] >= 0 && o < out.length) out[o++] = (n >> 8) & 255;
    if (c[3] >= 0 && o < out.length) out[o++] = n & 255;
  }
  return out;
}

const LABEL_W = 214;
const VALUE_X = LEFT + LABEL_W + 14;
const VALUE_W = RIGHT - VALUE_X;
const BOTTOM = PAGE_H - 64;

export function safetyPdfName(personName: string, kind: "initial" | "periodic" | "early_recheck", completedOn: string): string {
  const who = personName.replace(/[^A-Za-z0-9 \-]/g, "").replace(/\s+/g, " ").trim() || "Staff";
  return `Safety check ${kind === "initial" ? "initial" : kind === "early_recheck" ? "early recheck" : "recheck"} ${who} ${completedOn}.pdf`;
}

export function buildSafetyCheckPdf(input: SafetyPdfInput): Uint8Array {
  const { ctx, answers } = input;
  const ref = checkReference(input.checkId, input.completedOn);
  const pages: Page[] = [];
  let p!: Page;
  let y = 0;
  const newPage = () => {
    p = new Page();
    pages.push(p);
    y = 52;
    if (pages.length > 1) {
      p.text(LEFT, y, fit(`${input.personName} · ${KIND_LABEL[ctx.kind]}`, 10, 330), 10, { color: MUTED });
      p.text(RIGHT, y, ref, 10, { color: MUTED, align: "right" });
      y += 22;
    }
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };

  newPage();
  // Header
  p.image("ImLogo", 34.9, 14, 78, 78);
  p.text(RIGHT, 50, ctx.kind === "initial" ? "Safety check" : ctx.kind === "early_recheck" ? "Early safety recheck" : "Safety recheck", 22, { font: "bold", align: "right", spacing: -0.5 });
  p.text(RIGHT, 70, `${ref}  ·  Completed ${longDate(input.completedOn)}`, 11, { color: MUTED, align: "right" });
  p.text(RIGHT, 86, "Children's Act 2014 · Safety Checks Regulations 2015", 9.5, { color: MUTED, align: "right" });
  p.line(LEFT, 100, RIGHT);
  y = 122;

  // Who
  const decision = answers.steps.risk?.decision as string | undefined;
  const who: Array<[string, string]> = [
    ["Name", input.personName],
    ["Role", input.role || "—"],
    ["Children's worker", input.workerType === "core" ? "Core" : "Non-core"],
    ["Check", KIND_LABEL[ctx.kind]],
  ];
  for (const [l, v] of who) {
    p.text(LEFT, y, l, 10.5, { color: MUTED });
    p.text(VALUE_X, y, fit(v, 11, VALUE_W, l === "Name" ? "bold" : "regular"), 11, { font: l === "Name" ? "bold" : "regular" });
    y += 17;
  }
  y += 8;

  // Decision panel
  const conditions = decision === "suitable_conditions" ? wrapText(`Conditions: ${String(answers.steps.risk?.conditions ?? "")}`, 10.5, RIGHT - LEFT - 40) : [];
  const panelH = 70 + (conditions.length ? conditions.length * 14 + 18 : 0);
  p.roundRect(LEFT, y, RIGHT - LEFT, panelH, 10, LILAC_SOFT);
  p.text(LEFT + 20, y + 24, "Decision", 10.5, { font: "bold", color: LILAC_INK });
  p.text(LEFT + 20, y + 46, fit(DECISIONS.find((d) => d.value === decision)?.label ?? "—", 15, RIGHT - LEFT - 200, "bold"), 15, { font: "bold" });
  p.text(RIGHT - 20, y + 24, "Next check due", 10.5, { font: "bold", color: LILAC_INK, align: "right" });
  p.text(RIGHT - 20, y + 46, decision === "not_suitable" ? "—" : longDate(input.nextDue), 13, { font: "bold", align: "right" });
  let cy = y + 70;
  if (conditions.length) {
    for (const line of conditions) {
      p.text(LEFT + 20, cy, line, 10.5);
      cy += 14;
    }
    p.text(LEFT + 20, cy + 2, `Review by ${longDate(String(answers.steps.risk?.reviewOn ?? ""))}`, 10.5, { color: MUTED });
  }
  y += panelH + 22;

  // Matters weighed in the risk assessment
  const concerns = concernsFrom(ctx, answers);
  if (concerns.length) {
    room(40);
    p.text(LEFT, y, "Matters weighed in the risk assessment", 12, { font: "bold" });
    y += 18;
    for (const c of concerns) {
      const lines = wrapText(c, 10.5, RIGHT - LEFT - 14);
      room(lines.length * 14 + 4);
      p.text(LEFT, y, "•", 10.5, { color: LILAC_INK });
      lines.forEach((l, i) => p.text(LEFT + 14, y + i * 14, l, 10.5));
      y += lines.length * 14 + 4;
    }
    y += 10;
  }

  // Every section of the checklist
  for (const s of summarySections(ctx, answers)) {
    room(48);
    p.text(LEFT, y, s.title, 12, { font: "bold" });
    y += 6;
    p.line(LEFT, y, RIGHT, RULE, 0.6);
    y += 16;
    if (s.info) {
      const lines = wrapText(s.info, 10.5, RIGHT - LEFT);
      room(lines.length * 14);
      lines.forEach((l) => {
        p.text(LEFT, y, l, 10.5, { color: MUTED });
        y += 14;
      });
    }
    for (const row of s.lines) {
      const labelLines = wrapText(row.label, 9.8, LABEL_W);
      const valueLines = row.value.split("\n").flatMap((part) => wrapText(part || " ", 10.5, VALUE_W));
      const h = Math.max(labelLines.length * 13, valueLines.length * 14) + 6;
      if (h <= BOTTOM - 80) {
        room(h);
        labelLines.forEach((l, i) => p.text(LEFT, y + i * 13, l, 9.8, { color: MUTED }));
        valueLines.forEach((l, i) => p.text(VALUE_X, y + i * 14, l, 10.5));
        y += h;
      } else {
        // Longer than a page: carry on over the page, line by line.
        room(Math.max(labelLines.length * 13, 3 * 14));
        labelLines.forEach((l, i) => p.text(LEFT, y + i * 13, l, 9.8, { color: MUTED }));
        for (const l of valueLines) {
          if (y + 14 > BOTTOM) {
            newPage();
            p.text(LEFT, y, fit(`${labelLines.join(" ")} (continued)`, 9.8, LABEL_W), 9.8, { color: MUTED });
          }
          p.text(VALUE_X, y, l, 10.5);
          y += 14;
        }
        y += 6;
      }
    }
    y += 12;
  }

  // Sign-off
  const so = answers.steps.signoff ?? {};
  room(190);
  p.text(LEFT, y, "Declaration and sign-off", 12, { font: "bold" });
  y += 6;
  p.line(LEFT, y, RIGHT, RULE, 0.6);
  y += 18;
  const decl = wrapText("I confirm the information above was gathered and reviewed as recorded, and this decision is mine.", 10.5, RIGHT - LEFT);
  decl.forEach((l) => {
    p.text(LEFT, y, l, 10.5);
    y += 14;
  });
  y += 8;
  const sigTop = y;
  const sigBoxW = 230;
  const sigBoxH = 74;
  if (input.signature) {
    const scale = Math.min(sigBoxW / input.signature.width, sigBoxH / input.signature.height);
    p.image("ImSig", LEFT, sigTop, input.signature.width * scale, input.signature.height * scale);
  }
  p.line(LEFT, sigTop + sigBoxH + 4, LEFT + sigBoxW, CHARCOAL, 0.6);
  p.text(LEFT, sigTop + sigBoxH + 18, "Signature", 9.5, { color: MUTED });
  const sx = LEFT + sigBoxW + 40;
  const signer: Array<[string, string]> = [
    ["Completed by", String(so.name ?? "—")],
    ["Role", String(so.role ?? "—")],
    ["Date", longDate(String(so.date ?? input.completedOn))],
  ];
  signer.forEach(([l, v], i) => {
    p.text(sx, sigTop + 12 + i * 28, l, 9.5, { color: MUTED });
    p.text(sx, sigTop + 26 + i * 28, fit(v, 11, RIGHT - sx, "bold"), 11, { font: "bold" });
  });

  // Footer on every page
  const n = pages.length;
  const footer = `${input.centreName} · Confidential: staff safety checking record. Keep securely and only as long as needed.`;
  pages.forEach((pg, i) => {
    pg.line(LEFT, PAGE_H - 44, RIGHT, RULE, 0.6);
    pg.text(LEFT, PAGE_H - 28, fit(footer, 8.6, RIGHT - LEFT - 80), 8.6, { color: MUTED });
    pg.text(RIGHT, PAGE_H - 28, `Page ${i + 1} of ${n}`, 8.6, { color: MUTED, align: "right" });
  });

  const extra = input.signature ? [{ name: "ImSig", width: input.signature.width, height: input.signature.height, jpegBase64: toBase64(input.signature.jpeg) }] : [];
  return assemblePdf(pages.map((pg) => pg.ops.join("\n")), `Safety check ${ref}`, input.centreName, extra);
}
