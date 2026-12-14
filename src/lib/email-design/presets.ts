// Ready-made designs in the Earlydesk look. They hold layout and wording
// with personalisation fields only: never a real child's name or photos.
// The birthday design is also what migration 0109 saves as the "Birthday
// (design)" template, so the two must stay the same (a unit test checks).

import { EARLYDESK_BACKGROUND, EARLYDESK_HEADING, EARLYDESK_TEXT, emptyPhoto, type Design } from "@/lib/email-design/model";

export const BIRTHDAY_TEMPLATE_KEY = "birthday_design";
export const BIRTHDAY_TEMPLATE_LABEL = "Happy birthday (design)";
export const BIRTHDAY_SUBJECT = "Happy {{turning_age}} Birthday, {{child_name}}! 💜";
export const BIRTHDAY_PREVIEW = "A special birthday wish from all of us at Beach Kids.";

/** The birthday email: logo, the balloons-and-cake banner with live text,
 * the message, three photo spots (empty until someone adds that child's
 * photos to their own draft), the closing wish and sign-off. Fixed ids so
 * the template saved by the migration matches this exactly. */
export function birthdayDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "bday-logo", type: "logo", width: 120, align: "center" },
      { id: "bday-banner", type: "banner", art: { builtin: "birthday" }, tint: "#ece6f3", kicker: "Happy {{turning_age}} Birthday,", title: "{{child_name}}!" },
      { id: "bday-greeting", type: "heading", html: "Kia ora whānau,", style: { ...EARLYDESK_HEADING } },
      {
        id: "bday-message",
        type: "text",
        html: [
          "<p>From all of us here at Beach Kids, we want to wish {{child_name}} a very happy {{turning_age}} birthday!</p>",
          "<p>{{child_name}}, we absolutely love having you as part of our Beach Kids whānau. It’s been such a privilege watching you grow and seeing your wonderful personality shine through. We’re so lucky to be a part of your early years.</p>",
          "<p>We hope you have the most amazing day celebrating with your favourite people, filled with lots of laughter, fun and plenty of birthday cake!</p>",
        ].join(""),
        style: { ...EARLYDESK_TEXT },
      },
      { id: "bday-photos", type: "photos3", main: emptyPhoto(), top: emptyPhoto(), bottom: emptyPhoto() },
      { id: "bday-wish", type: "text", html: "<p><strong>Happy birthday, {{child_name}}! We think you’re pretty awesome! 💜</strong></p>", style: { ...EARLYDESK_TEXT } },
      { id: "bday-signoff", type: "text", html: "<p>Ngā mihi nui,<br><strong>The Beach Kids whānau</strong></p>", style: { ...EARLYDESK_TEXT } },
    ],
  };
}

// A staff member's birthday: the same look, written to them. {{parent_name}}
// is the recipient's first name (for staff, their own). No age and no
// photos: staff birthdays aren't about turning an age, and photo spots are
// for children with permission. Migration 0111 saves it as the "Staff
// birthday (design)" template; a unit test keeps the two the same.
export const STAFF_BIRTHDAY_TEMPLATE_KEY = "staff_birthday_design";
export const STAFF_BIRTHDAY_TEMPLATE_LABEL = "Staff birthday (design)";
export const STAFF_BIRTHDAY_SUBJECT = "Happy Birthday, {{parent_name}}! 💜";
export const STAFF_BIRTHDAY_PREVIEW = "Birthday wishes from all of us at Beach Kids.";

export function staffBirthdayDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "sbday-logo", type: "logo", width: 120, align: "center" },
      { id: "sbday-banner", type: "banner", art: { builtin: "birthday" }, tint: "#ece6f3", kicker: "Happy Birthday,", title: "{{parent_name}}!" },
      { id: "sbday-greeting", type: "heading", html: "Kia ora {{parent_name}},", style: { ...EARLYDESK_HEADING } },
      {
        id: "sbday-message",
        type: "text",
        html: [
          "<p>From all of us at Beach Kids, happy birthday!</p>",
          "<p>Thank you for everything you bring to our team and to the tamariki and whānau every day. We’re lucky to have you as part of the Beach Kids whānau.</p>",
          "<p>We hope you have a wonderful day celebrating with your favourite people, with plenty of laughter and cake!</p>",
        ].join(""),
        style: { ...EARLYDESK_TEXT },
      },
      { id: "sbday-signoff", type: "text", html: "<p>Ngā mihi nui,<br><strong>The Beach Kids team</strong></p>", style: { ...EARLYDESK_TEXT } },
    ],
  };
}
