// The FamilyBoost Quarterly Statement as a PDF, in the Earlydesk invoice
// design (DM Sans, charcoal and lilac, the Beach Kids logo and coastline),
// laid out like Inland Revenue's example (IR1078): service and caregiver
// details, statement number, issue date and period, then each child's fees,
// subsidies and discounts, sub-total, and the total net fee for the period.
import { ART, EARLYDESK } from "@/lib/invoices/pdf-assets";
import { assemblePdf, fit, LEFT, LILAC_INK, LILAC_SOFT, longDate, MUTED, Page, PAGE_H, PAGE_W, pdfMoney as money, RIGHT, textWidth, wrapText } from "@/lib/invoices/pdf";
import type { CentreDetails, FamilyStatement } from "@/lib/familyboost/statement";

export type StatementMeta = {
  /** The statement number; null on a draft. */
  number: string | null;
  /** Issue date (YYYY-MM-DD); null on a draft. */
  issued: string | null;
  /** A corrected statement: the number of the one it replaces. */
  replaces?: string | null;
};

const cents = (n: number) => Math.round(n * 100);
const numericDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function statementPdfName(s: Pick<FamilyStatement, "quarter" | "caregiver">, meta: StatementMeta): string {
  const who = s.caregiver.name.replace(/[^\p{L}\p{N} .-]/gu, "").trim() || "Family";
  return `FamilyBoost statement ${s.quarter.key}${meta.number ? ` ${meta.number}` : " draft"} - ${who}.pdf`;
}

function draw(s: FamilyStatement, centre: CentreDetails, meta: StatementMeta): string[] {
  const pages: Page[] = [new Page()];
  let p = pages[0];
  const draft = !meta.number;
  const period = `${longDate(s.quarter.start)} to ${longDate(s.quarter.end)}`;

  // Header
  p.image("ImLogo", 34.9, 10.8, 101.9, 101.9);
  p.text(RIGHT, 55, "FamilyBoost Quarterly Statement", 21, { font: "bold", align: "right", spacing: -0.5 });
  p.text(RIGHT, 78, draft ? "Draft for checking  ·  Not issued yet" : `Statement ${meta.number}  ·  Issued ${longDate(meta.issued)}`, 12, { color: MUTED, align: "right" });
  p.line(LEFT, 109.5, RIGHT);

  // Caregiver (left) and early childhood service (right)
  let y = 132;
  const half = (RIGHT - LEFT) / 2 - 12;
  p.text(LEFT, y, "Caregiver", 11, { color: MUTED });
  p.text(RIGHT, y, "Early childhood service", 11, { color: MUTED, align: "right" });
  p.text(LEFT, y + 20, fit(s.caregiver.name, 14.3, half, "bold"), 14.3, { font: "bold", spacing: -0.2 });
  p.text(RIGHT, y + 20, fit(centre.name, 14.3, half, "bold"), 14.3, { font: "bold", align: "right", spacing: -0.2 });
  const leftLines = s.caregiver.address ? wrapText(s.caregiver.address, 11, half).slice(0, 2) : [];
  const rightLines = [
    ...(centre.address ? wrapText(centre.address, 11, half).slice(0, 2) : []),
    centre.licenceNumber ? `Licence number ${centre.licenceNumber}` : "",
    centre.gstNumber ? `GST number ${centre.gstNumber}` : "",
  ].filter(Boolean);
  leftLines.forEach((t, i) => p.text(LEFT, y + 37 + i * 14.5, t, 11, { color: MUTED }));
  rightLines.forEach((t, i) => p.text(RIGHT, y + 37 + i * 14.5, t, 11, { color: MUTED, align: "right" }));
  y += 37 + Math.max(leftLines.length, rightLines.length) * 14.5 + 10;

  // Statement details
  const facts: Array<[string, string]> = [
    ["Statement number", draft ? "Given when approved" : meta.number!],
    ["Issue date", draft ? "Not issued yet" : longDate(meta.issued)],
    ["Period", period],
    ...(s.caregiver.reference ? ([["Family reference", s.caregiver.reference]] as Array<[string, string]>) : []),
    ...(meta.replaces ? ([["Corrected statement", `Replaces ${meta.replaces}`]] as Array<[string, string]>) : []),
  ];
  p.line(LEFT, y, RIGHT);
  for (const [k, v] of facts) {
    p.text(LEFT, y + 17, k, 11.7, { color: MUTED });
    p.text(RIGHT, y + 17, fit(v, 12.6, RIGHT - LEFT - 150, "bold"), 12.6, { font: "bold", align: "right" });
    y += 24;
    p.line(LEFT, y, RIGHT);
  }
  y += 16;

  // The lilac panel: total net fees
  const panelH = 96;
  p.roundRect(LEFT, y, RIGHT - LEFT, panelH, 12, LILAC_SOFT);
  const artW = (panelH * ART.width) / ART.height;
  p.image("ImArt", RIGHT - artW, y, artW, panelH, { x: LEFT, y, w: RIGHT - LEFT, h: panelH, r: 12 });
  p.text(63, y + 25, "Total net fees for the quarter", 13.4, { font: "bold", color: LILAC_INK, spacing: -0.15 });
  const figure = money(s.net);
  p.text(61.4, y + 63, figure, 34, { font: "bold", spacing: -1.1 });
  p.text(61.4 + textWidth(figure, 34, "bold") - 1.1 * (figure.length - 1) + 8, y + 61, "NZD", 10.9, { font: "bold", color: LILAC_INK });
  p.text(63, y + 82, fit("After childcare subsidies and discounts", 11.7, RIGHT - artW - 40), 11.7);
  y += panelH + 28;

  const continued = () => {
    p = new Page();
    pages.push(p);
    p.text(LEFT, 44, `${centre.name}  ·  FamilyBoost Quarterly Statement${meta.number ? ` ${meta.number}` : ""} (continued)`, 11, { color: MUTED });
    p.line(LEFT, 58, RIGHT);
    y = 82;
  };

  // Fees by child
  p.text(LEFT, y, "Fees by child", 17.7, { font: "bold", spacing: -0.35 });
  p.text(RIGHT, y, "All amounts in NZD", 11.7, { color: MUTED, align: "right" });
  y += 12;
  for (const c of s.children) {
    const split = cents(c.winz) > 0 && cents(c.discounts) > 0;
    const blockH = 24 + 26 * 3 + (split ? 13 : 0);
    if (y + blockH > PAGE_H - 40) continued();
    y += 24;
    p.text(LEFT, y, fit(c.childName, 13.4, RIGHT - LEFT, "bold"), 13.4, { font: "bold" });
    y += 2;
    const row = (label: string, amount: string, bold = false, sub?: string) => {
      y += 19;
      p.text(LEFT + 14, y, label, 12.1, bold ? { font: "bold" } : {});
      p.text(RIGHT - 14, y, amount, 12.1, { align: "right", ...(bold ? { font: "bold" as const } : {}) });
      if (sub) {
        y += 13;
        p.text(LEFT + 14, y, sub, 9.4, { color: MUTED });
      }
      y += 7;
      p.line(LEFT, y, RIGHT);
    };
    row("Childcare fees", money(c.fees));
    row(
      "Childcare subsidies and discounts",
      cents(c.subsidies) > 0 ? `-${money(c.subsidies)}` : money(0),
      false,
      split ? `WINZ Childcare Subsidy -${money(c.winz)}  ·  Discounts -${money(c.discounts)}` : undefined
    );
    row("Sub-total", money(c.net), true);
  }
  if (!s.children.length) {
    y += 28;
    p.text(LEFT, y, "No childcare fees were charged in this period.", 12.1, { color: MUTED });
    y += 10;
  }

  // Total
  if (y + 18 + 48 + 16 + 28 > PAGE_H - 44) continued();
  y += 18;
  const bandH = 48;
  p.roundRect(LEFT, y, RIGHT - LEFT, bandH, 10, LILAC_SOFT);
  p.text(LEFT + 14, y + 20, "Total net fee payable for period", 12.6, { font: "bold", color: LILAC_INK });
  p.text(LEFT + 14, y + 36, `${numericDate(s.quarter.start)} to ${numericDate(s.quarter.end)}`, 11, { color: LILAC_INK });
  p.text(RIGHT - 14, y + 31, money(s.net), 18.5, { font: "bold", align: "right", spacing: -0.3 });
  y += bandH + 16;
  const note = `Childcare fees are charged after 20 Hours ECE, which is free. Subsidies are the Work and Income Childcare Subsidy (WINZ). Not included: earlier balances, payments, card payment fees and donations.${centre.gstNumber ? " Amounts include GST." : ""}`;
  wrapText(note, 9.4, RIGHT - LEFT).forEach((t, i) => p.text(LEFT, y + i * 13, t, 9.4, { color: MUTED }));

  // Contact line at the foot of the last page, with the Earlydesk mark.
  const f = PAGE_H - 40;
  p.line(LEFT, f - 14, RIGHT);
  const contact = [centre.name, centre.email, centre.phone].filter(Boolean).join("  ·  ");
  p.text(LEFT, f + 2, fit(contact, 10.5, RIGHT - LEFT - 80), 10.5, { color: MUTED });
  const markW = 54;
  p.image("ImApp", RIGHT - markW, f - 7, markW, (markW * EARLYDESK.height) / EARLYDESK.width);

  pages.forEach((pg, i) => {
    if (pages.length > 1) pg.text(PAGE_W / 2 + 22, PAGE_H - 14, `Page ${i + 1} of ${pages.length}`, 8.6, { color: MUTED, align: "right" });
  });
  return pages.map((pg) => pg.ops.join("\n"));
}

export function buildFamilyBoostPdf(s: FamilyStatement, centre: CentreDetails, meta: StatementMeta): Uint8Array {
  return assemblePdf(draw(s, centre, meta), `FamilyBoost Quarterly Statement ${s.quarter.label}`, centre.name);
}
