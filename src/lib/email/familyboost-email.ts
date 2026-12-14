// The email that goes with a FamilyBoost Quarterly Statement (Ethan's
// wording, 14 Dec 2026), in the Earlydesk design. The PDF is attached.
import { amountPanel, BRAND, button, esc, greeting, money, notice, para, plainText, renderEmailDocument, row, spacer } from "@/lib/email/brand";

export const MYIR_URL = "https://myir.ird.govt.nz/";

export type FamilyBoostEmailInput = {
  greeting: string;
  /** "1 October – 31 December 2026" */
  quarterLabel: string;
  net: number;
  phone: string;
  centreName: string;
  test?: boolean;
  assetBase?: string;
  /** A corrected statement: the number of the one it replaces. */
  replaces?: string | null;
};

export function renderFamilyBoostEmail(d: FamilyBoostEmailInput): { subject: string; preheader: string; html: string; text: string } {
  const name = d.greeting.trim() || "there";
  const subject = `${d.test ? "[Test] " : ""}Your FamilyBoost Quarterly Statement | Beach Kids`;
  const preheader = `Your FamilyBoost statement for ${d.quarterLabel} is attached, ready for myIR.`;
  const intro = `Attached is your FamilyBoost statement for ${d.quarterLabel}.`;
  const body1 = "You can use this statement when submitting your FamilyBoost claim through myIR. We’ve included a breakdown of your eligible childcare fees for the quarter.";
  const body2 = "If you have any questions or need a hand, please feel free to get in touch.";
  const correction = d.replaces ? `This is a corrected statement. It replaces statement ${d.replaces}, so please use this one for your claim.` : "";

  const text = plainText([
    `Kia ora ${name},`,
    d.test ? "TEST: sent to a test address only." : "",
    intro,
    correction,
    `Eligible childcare fees   ${money(d.net)} NZD\n${d.quarterLabel}, after subsidies and discounts`,
    body1,
    `Visit myIR\n${MYIR_URL}`,
    body2,
    "Ngā mihi,\nThe Beach Kids Team",
  ]);

  const html = renderEmailDocument({
    subject,
    preheader,
    title: "FamilyBoost statement",
    meta: [d.quarterLabel],
    centreName: d.centreName,
    assetBase: d.assetBase,
    body: [
      d.test ? `<tr><td style="font-size:1px;line-height:20px;height:20px;">&nbsp;</td></tr>${notice("<strong>Test.</strong> Sent to a test address only.")}` : "",
      greeting(name, esc(intro)),
      correction ? `${notice(esc(correction))}<tr><td style="font-size:1px;line-height:16px;height:16px;">&nbsp;</td></tr>` : "",
      amountPanel({ label: "Eligible childcare fees", figure: money(d.net), hint: "After subsidies and discounts", assetBase: d.assetBase }),
      row(para(esc(body1)), "padding:18px 0 0;"),
      button(MYIR_URL, "Visit myIR"),
      // Ethan's own close (no extra "Need a hand?" line).
      spacer(22),
      row(`${para(esc(body2), "font-size:15.5px;letter-spacing:-.1px;")}${para("Ngā mihi,<br><strong>The Beach Kids Team</strong>", "margin:15px 0 0;font-size:15.5px;line-height:23px;")}`, `padding:22px 0 0;border-top:1px solid ${BRAND.line};`),
    ].join("\n"),
  });
  return { subject, preheader, html, text };
}
