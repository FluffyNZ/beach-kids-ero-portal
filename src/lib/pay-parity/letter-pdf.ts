// Pay parity step confirmation letter (stage 4). A formal one-page PDF in
// the Earlydesk look, drawn with the same hand-written PDF code as invoices
// (DM Sans with macrons, the Beach Kids logo, no extra package). Pure: the
// same input always gives the same file. The figures come from the recorded
// step change; a pay rate is only mentioned as it is on file, never guessed,
// and a pay rise is never claimed.
import { assemblePdf, CHARCOAL, LEFT, LILAC_INK, LILAC_SOFT, MUTED, Page, RIGHT, RULE, wrapText } from "@/lib/invoices/pdf";
import { longDate, hoursText } from "./email-values";

export type LetterInput = {
  centreName: string;
  centreAddress: string | null;
  /** The day the letter is dated (NZ). */
  date: string;
  teacherName: string;
  scaleLabel: string;
  fromStep: number;
  toStep: number;
  eligibleFrom: string;
  effectiveFrom: string;
  /** Why it applies after eligibility (their agreement), if it does. */
  agreementNote: string | null;
  hoursPerStep: number;
  hoursReachedPeriodEnd: string;
  standardsConfirmedOn: string;
  /** The Ministry minimum for the new step, if the scale has one on file. */
  newStepMinimum: { hourly: number; annual: number } | null;
  /** Their pay rate as on file in Earlydesk (from Smartly), if any. */
  currentRate: number | null;
  topStep: boolean;
  signatory: { name: string; role: string };
};

const money = (n: number) => `$${n.toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const wholeMoney = (n: number) => `$${n.toLocaleString("en-NZ", { maximumFractionDigits: 0 })}`;

/** What the letter says about pay: facts only. */
export function payTermsText(i: Pick<LetterInput, "newStepMinimum" | "currentRate" | "toStep" | "scaleLabel">): string {
  if (!i.newStepMinimum) return "Your pay will be confirmed separately and shown on your payslip.";
  const min = `The minimum for Step ${i.toStep} on the ${i.scaleLabel} scale is ${money(i.newStepMinimum.hourly)} an hour (${wholeMoney(i.newStepMinimum.annual)} a year for a 40-hour week).`;
  if (i.currentRate !== null && i.currentRate + 0.005 >= i.newStepMinimum.hourly) return `${min} Your current rate of ${money(i.currentRate)} an hour already meets this, so your rate stays the same.`;
  return `${min} Any change to your pay will be confirmed separately and shown on your payslip.`;
}

export function letterParagraphs(i: LetterInput): string[] {
  const first = i.teacherName.trim().split(/\s+/)[0] ?? i.teacherName;
  const when =
    i.effectiveFrom === i.eligibleFrom
      ? `effective ${longDate(i.effectiveFrom)}.`
      : `effective ${longDate(i.effectiveFrom)}. You became eligible on ${longDate(i.eligibleFrom)}; under your employment agreement (${i.agreementNote ?? "see your agreement"}) the new step applies from ${longDate(i.effectiveFrom)}.`;
  return [
    `Kia ora ${first},`,
    `I'm pleased to confirm that you have progressed from Step ${i.fromStep} to Step ${i.toStep} on the ${i.scaleLabel} salary scale, ${when}`,
    `This follows you completing ${hoursText(i.hoursPerStep)} hours of work (reached in the pay period ending ${longDate(i.hoursReachedPeriodEnd)}) and being assessed on ${longDate(i.standardsConfirmedOn)} as meeting the Teaching Council of Aotearoa New Zealand standards.`,
    payTermsText(i),
    i.topStep
      ? `Step ${i.toStep} is the top step for your qualification group.`
      : `Your next step will be considered once you have completed a further ${hoursText(i.hoursPerStep)} hours and been assessed as meeting the standards again.`,
    "If you have any questions, please come and talk to me.",
  ];
}

export function letterFileName(teacherName: string, toStep: number): string {
  return `Pay parity Step ${toStep} confirmation - ${teacherName.replace(/[^A-Za-z0-9 Ā-ſ'-]/g, "").trim()}.pdf`;
}

export function buildLetterPdf(i: LetterInput): Uint8Array {
  const p = new Page();
  const W = RIGHT - LEFT;
  // Header: logo left, centre and date right.
  p.image("ImLogo", LEFT - 4, 34, 84, 84);
  p.text(RIGHT, 62, i.centreName, 11, { font: "bold", align: "right" });
  if (i.centreAddress) {
    let y = 77;
    for (const line of wrapText(i.centreAddress, 9.5, 220)) {
      p.text(RIGHT, y, line, 9.5, { color: MUTED, align: "right" });
      y += 13;
    }
  }
  p.line(LEFT, 134, RIGHT, RULE);
  p.text(LEFT, 162, longDate(i.date), 10.5, { color: MUTED });
  p.text(RIGHT, 162, "PRIVATE AND CONFIDENTIAL", 8.5, { font: "bold", color: LILAC_INK, align: "right", spacing: 0.6 });
  p.text(LEFT, 186, i.teacherName, 11, { font: "bold" });
  p.text(LEFT, 228, "Pay parity step confirmation", 22, { font: "bold" });

  // Summary panel.
  const top = 248;
  const rows: Array<[string, string]> = [
    ["Previous step", `Step ${i.fromStep}`],
    ["New step", `Step ${i.toStep}`],
    ["Effective from", longDate(i.effectiveFrom)],
    ["Scale", i.scaleLabel],
  ];
  const panelH = 22 + rows.length * 22;
  p.roundRect(LEFT, top, W, panelH, 12, LILAC_SOFT);
  rows.forEach(([k, v], n) => {
    const y = top + 26 + n * 22;
    p.text(LEFT + 18, y, k, 10.5, { color: MUTED });
    p.text(RIGHT - 18, y, v, 10.5, { font: "bold", align: "right" });
  });

  // Body.
  let y = top + panelH + 34;
  for (const para of letterParagraphs(i)) {
    for (const line of wrapText(para, 10.5, W)) {
      p.text(LEFT, y, line, 10.5, { color: CHARCOAL });
      y += 15.5;
    }
    y += 8;
  }
  y += 6;
  p.text(LEFT, y, "Ngā mihi nui,", 10.5);
  p.text(LEFT, y + 30, i.signatory.name, 11, { font: "bold" });
  p.text(LEFT, y + 45, `${i.signatory.role} | ${i.centreName}`, 10, { color: MUTED });

  // Footer.
  p.line(LEFT, 790, RIGHT, RULE);
  p.text(LEFT, 806, "A copy of this letter is kept with your pay parity record.", 8.5, { color: MUTED });
  p.image("ImApp", RIGHT - 62, 798, 62, 12.6);
  return assemblePdf([p.ops.join("\n")], `Pay parity Step ${i.toStep} confirmation`, i.centreName);
}
