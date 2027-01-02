// The email that goes with a FamilyBoost Quarterly Statement: what the PDF is
// for and how to claim with it in myIR (wording from the approved design,
// January 2027). The fee amount stays in the PDF, where it's explained.
// Steps and links checked against Inland Revenue's own pages.
import { assetBaseOf, BRAND, button, esc, FONT_STACK, greeting, link, notice, para, plainText, renderEmailDocument, row, spacer, tb } from "@/lib/email/brand";
import { quarterName } from "@/lib/familyboost/season";
import type { Quarter } from "@/lib/familyboost/quarters";

const IRD = "https://www.ird.govt.nz/familyboost";
export const IRD_LINKS = {
  claim: `${IRD}/claim-your-familyboost`,
  eligibility: `${IRD}/can-you-get-familyboost`,
  register: `${IRD}/register-for-familyboost`,
  update: `${IRD}/update-a-claim`,
} as const;

export type FamilyBoostEmailInput = {
  /** The caregiver's name as it is on the family account. */
  caregiver: string;
  quarter: Quarter;
  /** Not the quarter that has just finished, so it's found under FamilyBoost periods. */
  older?: boolean;
  centreName: string;
  test?: boolean;
  assetBase?: string;
  /** A corrected statement: the number of the one it replaces. */
  replaces?: string | null;
};

/** "Sam Ellis" → "Sam"; "Sam & Alex Ellis" → "Sam and Alex"; an account name that isn't a person → "". */
export function greetingName(caregiver: string): string {
  const words = caregiver.replace(/\(.*?\)/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length || /\b(family|wh\u0101nau|whanau|household|account|trust|ltd|limited)\b/i.test(words.join(" ")) || /^(the|mr|mrs|ms|miss|mx|dr)\.?$/i.test(words[0])) return "";
  const and = words.findIndex((w) => /^(&|and|\+)$/i.test(w));
  return and > 0 && words[and + 1] ? `${words[0]} and ${words[and + 1]}` : words[0];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
// The coastline steps back on a phone so the words keep their room.
const CSS = "@media(max-width:480px){.fbcoast{width:23%!important}.cta{font-size:15px!important}}@media(max-width:359px){.fbcoast{display:none}.cta{font-size:14px!important}}";

export function renderFamilyBoostEmail(d: FamilyBoostEmailInput): { subject: string; preheader: string; html: string; text: string } {
  const name = greetingName(d.caregiver);
  const quarter = quarterName(d.quarter);
  const dates = `${dayMonth(d.quarter.start)} to ${dayMonth(d.quarter.end)} ${d.quarter.end.slice(0, 4)}`;
  const subject = `${d.test ? "[Test] " : ""}Your ${d.replaces ? "corrected " : ""}FamilyBoost statement | ${quarter} | ${d.centreName}`;
  const preheader = d.replaces ? `This PDF replaces statement ${d.replaces}. Here\u2019s what to do.` : "Save the attached PDF for myIR. Here\u2019s how to claim.";
  const intro = `We\u2019ve attached your ${d.replaces ? "corrected " : ""}statement for ${dates}. If you\u2019re eligible, you can use it to claim back some of your childcare fees.`;
  const correction = d.replaces ? `This PDF replaces statement ${d.replaces}. If you\u2019ve already claimed these fees, contact Inland Revenue about the correction. Please don\u2019t claim the same fees twice.` : "";
  const nothing = "There\u2019s nothing to pay from this email.";
  const shows = "The PDF shows fees after subsidies and discounts. Inland Revenue works out any refund.";
  const firstTime = d.replaces ? "" : "First time claiming?";
  const register = ["Sign in to myIR at ird.govt.nz and choose ", "I want to\u2026", " \u2192 ", "Register for FamilyBoost", ". Submit your details. If you have a partner, only one of you can register. Once your FamilyBoost account appears, follow the steps below."];
  const how = d.replaces ? "If you haven\u2019t claimed yet" : "How to claim";
  // Bold parts are every second piece.
  const steps = [
    ["Save the attached PDF and sign in to ", "myIR", " at ird.govt.nz."],
    d.older ? ["Open ", "FamilyBoost", " \u2192 ", "FamilyBoost periods", ` and select the quarter you need (${quarter}).`] : ["Open ", "FamilyBoost", " \u2192 ", "Claim FamilyBoost", ` and check the quarter (${quarter}).`],
    ["Upload the PDF, check your details and submit. Leave out any weekly invoices for the same fees."],
  ];
  const wrong = "If a name or fee looks wrong, just reply and we\u2019ll check it for you. Please keep IRD numbers and bank details in myIR.";
  const html = (parts: string[]) => parts.map((p, i) => (i % 2 ? `<strong>${esc(p)}</strong>` : esc(p))).join("");

  const text = plainText([
    name ? `Kia ora ${name},` : "Kia ora,",
    d.test ? "TEST: sent to a test address only." : "",
    intro,
    correction ? `${correction}\nUpdating a claim: ${IRD_LINKS.update}` : "",
    `${nothing} ${shows}`,
    firstTime ? `${firstTime}\n${register.join("")}` : "",
    `${how}\n${steps.map((s, i) => `${i + 1}. ${s.join("")}`).join("\n")}`,
    `Inland Revenue\u2019s claim guide: ${IRD_LINKS.claim}\nCheck eligibility: ${IRD_LINKS.eligibility}\nHow to register: ${IRD_LINKS.register}`,
    wrong,
    `Ng\u0101 mihi,\n${d.centreName}`,
  ]);

  const heading = (t: string, top = 20) => row(`<h2 style="margin:0;font-family:${FONT_STACK};font-size:19px;line-height:24px;font-weight:700;letter-spacing:-.3px;color:${BRAND.charcoal};">${esc(t)}</h2>`, `padding:${top}px 0 0;`);
  const step = (n: number, inner: string) =>
    row(
      `${tb()}<tr><td width="32" style="width:32px;vertical-align:top;padding-top:1px;"><span style="display:block;background:#efebf7;color:#58438f;font-family:${FONT_STACK};font-size:14px;line-height:24px;font-weight:bold;border-radius:12px;width:24px;text-align:center;">${n}</span></td><td>${para(inner)}</td></tr></table>`,
      "padding-top:11px;"
    );
  const quiet = (href: string, t: string) => link(href, t, "text-decoration:underline;");

  const document = renderEmailDocument({
    subject,
    preheader,
    title: "FamilyBoost statement",
    meta: [quarter],
    centreName: d.centreName,
    assetBase: d.assetBase,
    css: CSS,
    body: [
      d.test ? `${spacer(20)}${notice("<strong>Test.</strong> Sent to a test address only.")}` : "",
      greeting(name, esc(intro), { generic: true }),
      correction ? `${notice(`${esc(correction)} ${quiet(IRD_LINKS.update, "Updating a claim")}`, "canvas")}${spacer(16)}` : "",
      row(
        `${tb(`border-radius:14px;background:${BRAND.lilacSoft};table-layout:fixed;`, `bgcolor="${BRAND.lilacSoft}"`)}<tr><td style="padding:15px 0 15px 17px;vertical-align:middle">${para(`<strong>${esc(nothing)}</strong> ${esc(shows)}`, "font-size:15px;line-height:21px;")}</td><td class="fbcoast" valign="bottom" width="33%" style="width:33%;vertical-align:bottom"><img src="${esc(assetBaseOf(d.assetBase))}/coast-lilac.png" width="179" alt="" style="width:100%;height:auto;display:block;border:0;border-radius:0 14px 14px 0;"></td></tr></table>`
      ),
      firstTime ? `${heading(firstTime)}${row(para(html(register)), "padding-top:9px;")}` : "",
      heading(how),
      ...steps.map((s, i) => step(i + 1, html(s))),
      button(IRD_LINKS.claim, "Inland Revenue\u2019s claim guide", `${quiet(IRD_LINKS.eligibility, "Check eligibility")} &nbsp; \u00b7 &nbsp; ${quiet(IRD_LINKS.register, "How to register")}`),
      spacer(20),
      row(`${para(esc(wrong), "font-size:15px;line-height:22px;")}${para(`Ng\u0101 mihi,<br><strong>${esc(d.centreName)}</strong>`, "margin:14px 0 0;font-size:15px;line-height:22px;")}`, `padding:18px 0 0;border-top:1px solid ${BRAND.line};`),
    ].join("\n"),
  });
  return { subject, preheader, html: document, text };
}
