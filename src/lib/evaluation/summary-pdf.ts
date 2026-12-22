// The approved ERO summary as an A4 PDF, for the Evidence Library. Drawn
// with the invoice PDF's pieces (DM Sans with te reo macrons, the logo). It
// holds only the exact approved, de-identified wording.

import { CHARCOAL, LEFT, LILAC_INK, LILAC_SOFT, MUTED, PAGE_H, Page, RIGHT, RULE, assemblePdf, wrapText } from "@/lib/invoices/pdf";
import { ERO_FIELDS, type EroSummary } from "./outputs";

export type SummaryPdfInput = { content: Partial<EroSummary>; interim: boolean; version: number; approvedBy: string; approvedAt: string };

export function summaryPdfName(focus: string, version: number, interim: boolean): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9 \-]/g, "").replace(/\s+/g, " ").trim();
  return `Internal evaluation summary ${clean(focus) || "Focus"}${interim ? " interim" : ""} v${version}.pdf`;
}

export function buildSummaryPdf(input: SummaryPdfInput): Uint8Array {
  const pages: Page[] = [];
  let p!: Page;
  let y = 0;
  const BOTTOM = PAGE_H - 64;
  const newPage = () => {
    p = new Page();
    pages.push(p);
    y = 52;
    if (pages.length > 1) {
      p.text(LEFT, y, "Internal evaluation summary", 10, { color: MUTED });
      p.text(RIGHT, y, `Version ${input.version}`, 10, { color: MUTED, align: "right" });
      y += 22;
    }
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  newPage();
  p.image("ImLogo", 34.9, 14, 78, 78);
  p.text(RIGHT, 50, "Internal evaluation summary", 20, { font: "bold", align: "right", spacing: -0.5 });
  p.text(RIGHT, 70, `${input.interim ? "Interim report  ·  " : ""}Version ${input.version}  ·  Approved by ${input.approvedBy}, ${input.approvedAt}`, 10, { color: MUTED, align: "right" });
  p.line(LEFT, 100, RIGHT);
  y = 124;
  if (input.interim) {
    p.roundRect(LEFT, y - 14, RIGHT - LEFT, 30, 8, LILAC_SOFT);
    p.text(LEFT + 14, y + 5, "Interim: this evaluation is still in progress.", 10.5, { font: "bold", color: LILAC_INK });
    y += 34;
  }
  for (const f of ERO_FIELDS) {
    const text = String(input.content[f.key] ?? "").trim();
    if (!text) continue;
    room(48);
    p.text(LEFT, y, f.label, 12, { font: "bold" });
    y += 6;
    p.line(LEFT, y, RIGHT, RULE, 0.6);
    y += 18;
    for (const part of text.split("\n")) {
      for (const line of wrapText(part || " ", 10.5, RIGHT - LEFT)) {
        room(15);
        p.text(LEFT, y, line, 10.5, { color: CHARCOAL });
        y += 15;
      }
    }
    y += 10;
  }
  pages.forEach((pg, i) => pg.text(RIGHT, PAGE_H - 34, `Page ${i + 1} of ${pages.length}`, 9, { color: MUTED, align: "right" }));
  return assemblePdf(pages.map((pg) => pg.ops.join("\n")), "Internal evaluation summary", "Beach Kids Waihī");
}
