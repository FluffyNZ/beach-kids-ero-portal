// Ready-made designs in the Earlydesk look. They hold layout and wording
// with personalisation fields only: never a real child's name or photos.
// The birthday design is also what migration 0109 saves as the "Birthday
// (design)" template, so the two must stay the same (a unit test checks).

import { EARLYDESK_BACKGROUND, EARLYDESK_HEADING, EARLYDESK_TEXT, emptyPhoto, type Block, type Design } from "@/lib/email-design/model";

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

// Pay parity (stage 4): two templates for payroll admins only, written to
// one teacher. The figures, steps and dates are {{fields}} filled in from
// their pay parity records each time the email is previewed, approved or
// sent; nothing here is a real person's details. The fern artwork is
// decorative: the heading and every number are live text. Migration 0122
// saves these as admin-only templates; a unit test keeps the two the same.
export const PAY_PARITY_PROGRESS_TEMPLATE_KEY = "pay_parity_progress_design";
export const PAY_PARITY_PROGRESS_TEMPLATE_LABEL = "Pay parity progress (design)";
export const PAY_PARITY_PROGRESS_SUBJECT = "A quick update on your pay parity hours";
export const PAY_PARITY_PROGRESS_PREVIEW = "Where you're up to towards your next pay parity step.";

export function payParityProgressDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "ppp-logo", type: "logo", width: 120, align: "center" },
      { id: "ppp-banner", type: "banner", art: { builtin: "fern" }, tint: "#ece6f3", kicker: "Pay parity update", title: "{{hours_remaining}} hours to go" },
      { id: "ppp-greeting", type: "heading", html: "Kia ora {{preferred_name}},", style: { ...EARLYDESK_HEADING } },
      {
        id: "ppp-intro",
        type: "text",
        html: "<p>Just a quick update on your pay parity hours. You’re getting close to <strong>Step {{next_step}}</strong>, so I thought you’d like to know where you’re up to.</p>",
        style: { ...EARLYDESK_TEXT },
      },
      { id: "ppp-progress", type: "progress", title: "Step {{current_step}} to Step {{next_step}}", value: "{{qualifying_hours}} of {{required_hours}} hours", percent: "{{progress_percent}}", note: "Hours recorded to {{as_at_date}}" },
      // Left out of the email when there isn't a reliable estimate.
      { id: "ppp-estimate", type: "text", html: "<p>Based on your recent hours, that’s about {{estimated_weeks}} away.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "ppp-review", type: "text", html: "<p>I’ll check everything and confirm the date with you once your review is complete.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "ppp-thanks", type: "text", html: "<p>Thanks for all your mahi here at {{centre_name}}, {{preferred_name}}. Sing out if you’d like to go through the hours together.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "ppp-signoff", type: "text", html: "<p>Ngā mihi nui,<br><strong>{{sender_name}}</strong><br>{{sender_role}} | {{centre_name}}</p>", style: { ...EARLYDESK_TEXT } },
    ],
  };
}

export const PAY_PARITY_STEP_TEMPLATE_KEY = "pay_parity_step_design";
export const PAY_PARITY_STEP_TEMPLATE_LABEL = "Pay parity step confirmed (design)";
export const PAY_PARITY_STEP_SUBJECT = "Your pay parity step confirmation";
export const PAY_PARITY_STEP_PREVIEW = "Confirming your move to Step {{new_step}}.";

export function payParityStepDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "pps-logo", type: "logo", width: 120, align: "center" },
      { id: "pps-banner", type: "banner", art: { builtin: "fern" }, tint: "#ece6f3", kicker: "Pay parity update", title: "Step {{new_step}} confirmed" },
      { id: "pps-greeting", type: "heading", html: "Kia ora {{preferred_name}},", style: { ...EARLYDESK_HEADING } },
      {
        id: "pps-intro",
        type: "text",
        html: "<p>I’m pleased to confirm you’ve moved from <strong>Step {{old_step}} to Step {{new_step}}</strong> on the pay parity scale, effective {{effective_date}}.</p>",
        style: { ...EARLYDESK_TEXT },
      },
      {
        id: "pps-steps",
        type: "progress",
        title: "",
        value: "",
        percent: "",
        note: "",
        rows: [
          { label: "Previous step", value: "Step {{old_step}}" },
          { label: "New step", value: "Step {{new_step}}" },
          { label: "Effective from", value: "{{effective_date}}" },
        ],
      },
      { id: "pps-letter", type: "text", html: "<p>I’ve attached your letter confirming the change. Give me a shout if you’d like to go through it together.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "pps-thanks", type: "text", html: "<p>Thanks for all the care you put into your work with our tamariki, {{preferred_name}}. We’re lucky to have you on the team.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "pps-signoff", type: "text", html: "<p>Ngā mihi nui,<br><strong>{{sender_name}}</strong><br>{{sender_role}} | {{centre_name}}</p>", style: { ...EARLYDESK_TEXT } },
    ],
  };
}

/** Which built-in design a template key is, for opening it before the
 * migration saves it (and so it's always there for admins). */
export const PAY_PARITY_TEMPLATES = {
  [PAY_PARITY_PROGRESS_TEMPLATE_KEY]: { key: PAY_PARITY_PROGRESS_TEMPLATE_KEY, label: PAY_PARITY_PROGRESS_TEMPLATE_LABEL, subject: PAY_PARITY_PROGRESS_SUBJECT, preview_text: PAY_PARITY_PROGRESS_PREVIEW, design: payParityProgressDesign },
  [PAY_PARITY_STEP_TEMPLATE_KEY]: { key: PAY_PARITY_STEP_TEMPLATE_KEY, label: PAY_PARITY_STEP_TEMPLATE_LABEL, subject: PAY_PARITY_STEP_SUBJECT, preview_text: PAY_PARITY_STEP_PREVIEW, design: payParityStepDesign },
} as const;

// ---------------------------------------------------------------------------
// Welcome to Beach Kids (0141): the enrolment-confirmed email, one per family.
// The Earlydesk look (as invoices and pay parity emails). Placeholder wording
// until Ethan's final text; the three welcome sections are filled from each
// family's records when it's prepared. Migration 0141 saves this template.
// ---------------------------------------------------------------------------
export const WELCOME_TEMPLATE_KEY = "welcome_design";
export const WELCOME_TEMPLATE_LABEL = "Welcome to Beach Kids (design)";
export const WELCOME_SUBJECT = "Welcome to Beach Kids, {{welcome_names}}!";
export const WELCOME_PREVIEW = "Everything you need to know before {{your_child}} {{starts_start}} with us.";

const wText = (id: string, html: string): Block => ({ id, type: "text", html, style: { ...EARLYDESK_TEXT } });
const wHead = (id: string, html: string): Block => ({ id, type: "heading", html, style: { ...EARLYDESK_HEADING } });
const todo = (what: string) => `<p><em>[Wording to come: ${what}.]</em></p>`;

export function welcomeDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "wel-logo", type: "logo", width: 120, align: "center" },
      { id: "wel-banner", type: "banner", art: { builtin: "sunrise" }, tint: "#ece6f3", kicker: "Welcome to Beach Kids", title: "{{welcome_names}}!" },
      wHead("wel-greeting", "Kia ora {{greeting_names}},"),
      wText("wel-intro", "<p>We’re so happy {{welcome_names}} {{is_are}} joining us at {{centre_name}}. Here’s everything you need to know before {{your_child}} {{starts_start}}.</p>"),
      wHead("wel-s-enrolment", "Starting at Beach Kids"),
      { id: "wel-cards", type: "welcome", part: "cards" },
      wHead("wel-s-teachers", "Meet your teachers"),
      { id: "wel-teachers", type: "welcome", part: "teachers" },
      wHead("wel-s-settling", "Settling in and free visits"),
      wText("wel-settling", todo("settling in and free visits")),
      wHead("wel-s-pack", "What to pack"),
      wText("wel-pack", todo("what to pack")),
      wHead("wel-s-lunch", "Lunchboxes"),
      wText("wel-lunch", todo("lunchbox requirements")),
      wHead("wel-s-eggnut", "An egg-free and nut-free centre"),
      wText("wel-eggnut", todo("the egg-free and nut-free reminder")),
      wHead("wel-s-signin", "Signing in and out"),
      wText("wel-signin", "<p>Please sign {{your_child}} in and out on the tablet in the foyer each day. Every adult who drops off or collects will have their own personal code. We’ll give you yours separately, and it’s never sent in a shared email.</p>"),
      wHead("wel-s-storypark", "Storypark and daily care updates"),
      wText("wel-storypark", todo("Storypark and daily care updates")),
      wHead("wel-s-records", "How we record learning, sleeps and routine care"),
      wText("wel-records", todo("how learning, sleeps and routine care are recorded")),
      wHead("wel-s-fees", "Fees and invoicing"),
      { id: "wel-fees", type: "welcome", part: "fees" },
      wText("wel-invoicing", todo("how invoicing works")),
      wHead("wel-s-winz", "Work and Income and FamilyBoost"),
      wText("wel-winz", todo("Work and Income and FamilyBoost")),
      wHead("wel-s-absences", "Absences and holidays"),
      wText("wel-absences", todo("reporting absences and holidays")),
      wHead("wel-s-contacts", "Emergency contacts and collection"),
      wText("wel-contacts", todo("emergency contacts and authorised collection")),
      wHead("wel-s-medical", "Medical information, allergies and permissions"),
      wText("wel-medical", todo("medical information, allergies and permissions")),
      wHead("wel-s-policies", "Parent handbook and policies"),
      wText("wel-policies", todo("the parent handbook and policies")),
      wHead("wel-s-contact", "Contact us"),
      wText("wel-contact", todo("centre contact details")),
      wText("wel-closing", "<p>We can’t wait to meet {{welcome_names}}.</p><p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>"),
    ],
  };
}
