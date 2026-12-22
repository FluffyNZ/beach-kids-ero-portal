// The annual statement (A4 PDF) given to the staff member when a review is
// issued (stage 4). Drawn with the invoice PDF's pieces (DM Sans with te reo
// macrons, the Beach Kids logo). It holds the decisions, the reviewer, the
// date and the titles of the work selected — never attachments, drafts or
// anything that wasn't shared for review.

import { CHARCOAL, LEFT, LILAC_INK, LILAC_SOFT, MUTED, PAGE_H, Page, RIGHT, RULE, assemblePdf, fit, wrapText } from "@/lib/invoices/pdf";
import { CERTIFICATES, JUDGEMENTS, PARTICIPATION, WORK_TYPE_LABEL, labelOf, nzDateLong } from "@/lib/growth/constants";

export type StatementInput = {
  centreName: string;
  staffName: string;
  roomName: string | null;
  cycleTitle: string;
  reviewerName: string;
  issuedOn: string;
  review: {
    id: string;
    statement_version: number;
    framework: string;
    certificate_type: string | null;
    participation: string | null;
    judgement: string | null;
    changes_text: string | null;
    te_reo_progress: string | null;
    next_steps: string | null;
    support_plan: string | null;
    follow_up_on: string | null;
    correction_reason: string | null;
  };
  items: Array<{ title: string; work_type: string; work_date: string }>;
  previous: { version: number; issuedOn: string | null } | null;
};

const BOTTOM = PAGE_H - 64;
const LABEL_W = 170;
const VALUE_X = LEFT + LABEL_W + 14;
const VALUE_W = RIGHT - VALUE_X;

export function statementPdfName(staffName: string, cycleTitle: string, version: number): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9 \-]/g, "").replace(/\s+/g, " ").trim();
  return `Annual statement ${clean(staffName) || "Staff"} ${clean(cycleTitle)}${version > 1 ? ` v${version}` : ""}.pdf`;
}

export function buildStatementPdf(input: StatementInput): Uint8Array {
  const r = input.review;
  const pages: Page[] = [];
  let p!: Page;
  let y = 0;
  const newPage = () => {
    p = new Page();
    pages.push(p);
    y = 52;
    if (pages.length > 1) {
      p.text(LEFT, y, fit(`${input.staffName} · ${input.cycleTitle}`, 10, 330), 10, { color: MUTED });
      p.text(RIGHT, y, `Version ${r.statement_version}`, 10, { color: MUTED, align: "right" });
      y += 22;
    }
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const paragraph = (text: string, size = 10.5, color = CHARCOAL) => {
    for (const part of text.split("\n")) {
      for (const line of wrapText(part || " ", size, RIGHT - LEFT)) {
        room(15);
        p.text(LEFT, y, line, size, { color });
        y += 15;
      }
    }
  };
  const section = (title: string) => {
    room(48);
    p.text(LEFT, y, title, 12, { font: "bold" });
    y += 6;
    p.line(LEFT, y, RIGHT, RULE, 0.6);
    y += 18;
  };

  newPage();
  p.image("ImLogo", 34.9, 14, 78, 78);
  p.text(RIGHT, 50, "Annual statement", 22, { font: "bold", align: "right", spacing: -0.5 });
  p.text(RIGHT, 70, `${input.cycleTitle}  ·  Version ${r.statement_version}  ·  Issued ${nzDateLong(input.issuedOn)}`, 11, { color: MUTED, align: "right" });
  p.text(RIGHT, 86, `Professional growth cycle · ${r.framework} Standards for the Teaching Profession`, 9.5, { color: MUTED, align: "right" });
  p.line(LEFT, 100, RIGHT);
  y = 122;

  const who: Array<[string, string]> = [
    ["Teacher", input.staffName],
    ["Room", input.roomName ?? "—"],
    ["Certificate pathway", r.certificate_type ? `${labelOf(CERTIFICATES, r.certificate_type)} (confirmed by the reviewer)` : "Not recorded"],
    ["Reviewer", input.reviewerName],
  ];
  for (const [l, v] of who) {
    p.text(LEFT, y, l, 10.5, { color: MUTED });
    p.text(VALUE_X, y, fit(v, 11, VALUE_W, l === "Teacher" ? "bold" : "regular"), 11, { font: l === "Teacher" ? "bold" : "regular" });
    y += 17;
  }
  y += 8;

  // The two decisions, side by side.
  const panelH = 74;
  p.roundRect(LEFT, y, RIGHT - LEFT, panelH, 10, LILAC_SOFT);
  const mid = LEFT + (RIGHT - LEFT) / 2;
  p.text(LEFT + 20, y + 24, "Participation in the agreed cycle", 10, { font: "bold", color: LILAC_INK });
  p.text(LEFT + 20, y + 48, fit(labelOf(PARTICIPATION, r.participation), 13.5, mid - LEFT - 30, "bold"), 13.5, { font: "bold" });
  p.text(mid + 10, y + 24, `Professional judgement (${r.framework} Standards)`, 10, { font: "bold", color: LILAC_INK });
  const judgementLines = wrapText(labelOf(JUDGEMENTS, r.judgement), 12, RIGHT - mid - 30, "bold");
  judgementLines.slice(0, 2).forEach((l, i) => p.text(mid + 10, y + 46 + i * 15, l, 12, { font: "bold" }));
  y += panelH + 24;

  if (input.previous) {
    section("Correction");
    paragraph(`This version corrects version ${input.previous.version}${input.previous.issuedOn ? `, issued ${nzDateLong(input.previous.issuedOn)}` : ""}. The earlier version is kept unchanged.`);
    if (r.correction_reason) paragraph(`Reason: ${r.correction_reason}`, 10.5, MUTED);
    y += 10;
  }

  section("What changed for tamariki");
  paragraph(r.changes_text || "Not recorded.");
  y += 10;
  if (r.te_reo_progress) {
    section("Progress in te reo me ngā tikanga Māori");
    paragraph(r.te_reo_progress);
    y += 10;
  }
  if (r.next_steps) {
    section("Next steps");
    paragraph(r.next_steps);
    y += 10;
  }
  if (r.judgement === "unresolved" || r.support_plan || r.follow_up_on) {
    section("Support and review date");
    if (r.support_plan) paragraph(r.support_plan);
    if (r.follow_up_on) paragraph(`To be reviewed by ${nzDateLong(r.follow_up_on)}. This statement doesn't record a final outcome.`, 10.5, MUTED);
    y += 10;
  }

  section("Work selected for review");
  if (!input.items.length) paragraph("No work was selected.", 10.5, MUTED);
  for (const it of [...input.items].sort((a, b) => a.work_date.localeCompare(b.work_date) || a.title.localeCompare(b.title))) {
    room(17);
    p.text(LEFT, y, fit(it.title, 10.5, 300, "bold"), 10.5, { font: "bold" });
    p.text(LEFT + 312, y, fit(WORK_TYPE_LABEL[it.work_type] ?? "Work", 10, 120), 10, { color: MUTED });
    p.text(RIGHT, y, nzDateLong(it.work_date), 10, { color: MUTED, align: "right" });
    y += 17;
  }
  y += 14;

  section("About this statement");
  paragraph(
    "Issued by the reviewer named above, who confirmed their eligibility and that they have no conflict of interest. " +
      "The teacher acknowledges receipt in Earlydesk, separately from whether they agree, and can add a response. " +
      "This statement isn't sent to the Teaching Council by Earlydesk.",
    9.8,
    MUTED,
  );

  const n = pages.length;
  const footer = `${input.centreName} · Confidential: professional growth record for the teacher and their reviewer.`;
  pages.forEach((pg, i) => {
    pg.line(LEFT, PAGE_H - 44, RIGHT, RULE, 0.6);
    pg.text(LEFT, PAGE_H - 28, fit(footer, 8.6, RIGHT - LEFT - 80), 8.6, { color: MUTED });
    pg.text(RIGHT, PAGE_H - 28, `Page ${i + 1} of ${n}`, 8.6, { color: MUTED, align: "right" });
  });
  return assemblePdf(pages.map((pg) => pg.ops.join("\n")), `Annual statement · ${input.staffName}`, input.centreName);
}
