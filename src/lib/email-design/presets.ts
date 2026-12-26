// Ready-made designs in the Earlydesk look. They hold layout and wording
// with personalisation fields only: never a real child's name or photos.
// The birthday design is also what migration 0109 saves as the "Birthday
// (design)" template, so the two must stay the same (a unit test checks).

import { EARLYDESK_BACKGROUND, EARLYDESK_HEADING, EARLYDESK_TEXT, HANDBOOK_BLOCK_DEFAULTS, emptyPhoto, type Block, type Design } from "@/lib/email-design/model";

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

// First aid bookings (0152): one email to each person on a booking, in the
// pay parity look with its own first aid artwork. Every value is filled in
// from the booking when the emails are prepared; the "Add to calendar"
// address is that person's own link. Built in, not a stored template.
export function firstAidBookingDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "fab-logo", type: "logo", width: 120, align: "center" },
      { id: "fab-banner", type: "banner", art: { builtin: "firstAid" }, tint: "#ece3f3", kicker: "First aid training", title: "{{course_label}}" },
      { id: "fab-greeting", type: "heading", html: "Kia ora {{preferred_name}},", style: { ...EARLYDESK_HEADING } },
      { id: "fab-intro", type: "text", html: "<p>I’ve booked you in for your {{course_sentence}} with <strong>{{provider}}</strong>.</p>", style: { ...EARLYDESK_TEXT } },
      {
        id: "fab-details", type: "progress", title: "", value: "", percent: "", note: "",
        rows: [
          { label: "Date", value: "{{course_date}}" },
          { label: "Time", value: "{{course_time}}" },
          { label: "Venue", value: "{{venue}}" },
          { label: "{{attending_label}}", value: "{{attending_value}}" },
        ],
      },
      { id: "fab-calendar", type: "button", label: "Add to calendar", url: "{{calendar_url}}", color: "#292735", align: "left", icon: "calendar" },
      // Left out when the booking has no note for staff.
      { id: "fab-note", type: "text", html: "<p>{{staff_note}}</p>", style: { ...EARLYDESK_TEXT } },
      { id: "fab-certificate", type: "text", html: "<p>When your new certificate comes through, could you please send me a copy so I can update your staff file?</p>", style: { ...EARLYDESK_TEXT } },
      { id: "fab-thanks", type: "text", html: "<p>Thanks, {{preferred_name}}. If you have any questions, just sing out.</p>", style: { ...EARLYDESK_TEXT } },
      { id: "fab-signoff", type: "text", html: "<p>Ngā mihi nui,<br><strong>{{sender_name}}</strong><br>{{sender_role}} | {{centre_name}}</p>", style: { ...EARLYDESK_TEXT } },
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
// Welcome to Beach Kids: the email after a first visit, once enrolment is
// confirmed. One per family. The Earlydesk look (as invoices and pay parity
// emails) with the beach-walk banner. Every word here can be changed in the
// designer; the child cards, teachers and fees are filled in from each
// family's records when it's prepared. Paragraphs marked `when` come in two
// or three wordings and each family gets the one that fits. Nothing here is a
// real family's detail, and a sign-in code is never part of the template.
// Migration 0141 saved the first version; 0142 saves this one.
// ---------------------------------------------------------------------------
export const WELCOME_TEMPLATE_KEY = "welcome_design";
export const WELCOME_TEMPLATE_LABEL = "Welcome to Beach Kids (design)";
export const WELCOME_SUBJECT = "Welcome to Beach Kids, {{welcome_names}}!";
export const WELCOME_PREVIEW = "Your first days, a few familiar faces and what to pop in the bag.";
export const WELCOME_PREVIEW_V1 = "Everything you need to know before {{your_child}} {{starts_start}} with us.";
/** Deep green, to sit with the banner artwork. */
export const WELCOME_HEADING = { font: "dm_sans", size: 21, color: "#1d4a44", align: "left" } as const;

const wText = (id: string, html: string, extra: Partial<Extract<Block, { type: "text" }>> = {}): Block => ({ id, type: "text", html, style: { ...EARLYDESK_TEXT }, ...extra });
const wHead = (id: string, html: string, when?: Extract<Block, { type: "heading" }>["when"]): Block => ({ id, type: "heading", html, style: { ...WELCOME_HEADING }, ...(when ? { when } : {}) });
const wRule = (id: string): Block => ({ id, type: "divider", color: "#e8e5eb", keep: true });

/** The welcome as 0142 saved it, before the handbook section (21 Dec 2026):
 * a stored template still exactly like this hasn't been edited, so the
 * current wording is used for it. */
export function welcomeDesignBeforeHandbook(): Design {
  const d = welcomeDesign();
  return { ...d, blocks: d.blocks.map((b) => (b.type === "handbook" ? wText("wel-policies", "<p>We’re happy to go through our handbook and policies with you when you’re next in.</p>") : b)) };
}

export function welcomeDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "wel-logo", type: "logo", width: 96, align: "center" },
      { id: "wel-banner", type: "banner", art: { builtin: "welcome" }, tint: "#fde8c2", kicker: "Welcome to our whānau,", title: "{{welcome_names}}!" },
      { id: "wel-greeting", type: "heading", html: "Kia ora {{greeting_names}},", style: { ...EARLYDESK_HEADING } },
      wText(
        "wel-intro",
        "<p>It was so lovely to meet you all. Thanks for popping in for a visit! We’re really looking forward to having {{welcome_names}} with us at {{centre_name}}.</p>" +
          "<p>Before you come back, we’d love to know the little things. Is there a favourite song at sleep time, a special name for a cuddly, or something that makes saying goodbye a bit easier? Hit reply and let us know.</p>"
      ),
      // Left out unless a personal line is typed when the email is prepared.
      wText("wel-note", "<p>{{personal_note}}</p>"),

      wHead("wel-s-enrolment", "Your first few days"),
      { id: "wel-cards", type: "welcome", part: "cards" },
      wText("wel-settling", "<p><strong>Come back for a play.</strong> Our settling visits are free. You’re welcome to stay, have a cuppa and get to know the team. If you’d like another visit before the first day, just let us know.</p>", { panel: "apricot", when: "visit" }),
      wText("wel-settling-none", "<p><strong>Come back for a play.</strong> Our settling visits are free. You’re welcome to stay, have a cuppa and get to know the team. Just reply with a day that suits and we’ll find a time together.</p>", { panel: "apricot", when: "no_visit" }),

      wHead("wel-s-teachers", "Meet the {{team_room}} team", "one_room"),
      wHead("wel-s-teachers-many", "Meet your teachers", "many_rooms"),
      wText("wel-teachers-intro", "<p>Here are a few friendly faces to look out for when you come in. We’ll show you where the bags go and help {{welcome_names}} find something fun to get stuck into.</p>"),
      { id: "wel-teachers", type: "welcome", part: "teachers" },

      wHead("wel-s-pack", "What to pop in the bag"),
      wText(
        "wel-pack",
        "<p>We’re a lunchbox centre. Here’s what to bring each day:</p>" +
          "<ul><li>A drink bottle and a lunchbox with morning tea, lunch and a snack if you’re staying for the afternoon.</li>" +
          "<li>A sunhat, a couple of changes of clothes and a bag for wet things. We do get a bit messy!</li>" +
          "<li>A favourite cuddly or comforter, if that helps at rest time.</li></ul>" +
          "<p>If you can pop a name on everything, it makes getting it all home again much easier.</p>",
        { list: "ticks" }
      ),
      wText("wel-bottles", "<p>If you’re bringing bottles, milk or nappies, have a chat with us about what works at home so we can follow your routine here.</p>", { when: "bottles" }),
      wText("wel-eggnut", "<p><strong>Please keep lunchboxes egg-free and nut-free.</strong> We have children with serious allergies. If you’re unsure about something, give us a call before packing it.</p>", { panel: "allergy" }),

      wHead("wel-s-signin", "When you arrive"),
      wText("wel-signin", "<p>On the tablet in the foyer, tap <strong>Sign in</strong>, enter your code, choose who you’re dropping off and confirm. At pick-up, do the same using <strong>Sign out</strong>. We’ll show you the first time.</p>"),
      // The code is typed in when the email is approved and is only ever in that one person's own copy.
      wText("wel-pin", "<p><strong>{{pin_name}}, your personal sign-in code is</strong></p><p>{{pin_code}}</p><p>Please keep this code to yourself. If someone else will be doing drop-offs or pick-ups, talk to us so we can arrange their own code.</p>", { panel: "pin", when: "pin" }),
      wText("wel-nopin", "<p>If you don’t have your own code yet, come and see us in the foyer and we’ll help you get set up.</p>", { when: "no_pin" }),
      wRule("wel-rule-1"),

      wHead("wel-s-storypark", "How’s the day going?"),
      wText(
        "wel-storypark",
        "<p>It’s completely fine to ring us after drop-off, even if you’ve only just made it to the car. We know those first few goodbyes can be hard.</p>" +
          "<p>We use <strong>Storypark</strong> to share photos and stories about what the children are learning. If you haven’t had your invite, let us know. Our teachers also record sleeps, nappy changes and other care as needed. At pick-up, ask us how the day went.</p>"
      ),

      wHead("wel-s-absences", "If you’ll be away"),
      wText("wel-absences", "<p>If {{names_or}} will be away or coming in late, please give us a call in the morning. Planning a holiday? Send us the dates when you know them and we’ll talk you through how that affects your fees.</p>"),

      wHead("wel-s-contacts", "Before the first day"),
      wText(
        "wel-contacts",
        "<p>Could you check the emergency contacts and pick-up list on your enrolment form? If they’re still right, a quick reply saying “All correct” is perfect.</p>" +
          "<p>If anything needs updating, or there’s anything we should know about allergies, medication or permissions, give us a ring so we can go through it together.</p>"
      ),
      // The whānau handbook: a button to it while it's published, otherwise this fallback line.
      { id: "wel-policies", type: "handbook", ...HANDBOOK_BLOCK_DEFAULTS },
      wRule("wel-rule-2"),

      wHead("wel-s-fees", "Your weekly fees"),
      wText("wel-fees-intro", "<p>Here’s how your usual week works out.</p>", { when: "fees_one" }),
      wText("wel-fees-intro-steps", "<p>Here’s how your usual weekly amount changes as each child starts.</p>", { when: "fees_steps" }),
      { id: "wel-fees", type: "welcome", part: "fees" },
      wText("wel-invoicing", "<p>We’ll email your invoice each week. If you’re paying by bank transfer, please use <strong>{{payment_reference}}</strong> as your reference. If a figure doesn’t look right, just reply and we’ll check it with you.</p>", { when: "bill_invoices" }),
      wText("wel-invoicing-auto", "<p>You’ve chosen to pay by automatic payment. Please use <strong>{{payment_reference}}</strong> as your reference. If you’d like a copy of an invoice or a statement, just let us know.</p>", { when: "bill_auto" }),
      wText("wel-invoicing-other", "<p>You’re set up to pay {{payment_arrangement}}. Please use <strong>{{payment_reference}}</strong> as your reference. If a figure doesn’t look right, just reply and we’ll check it with you.</p>", { when: "bill_other" }),
      wText(
        "wel-winz",
        '<p>You can check whether the <a href="https://www.workandincome.govt.nz/products/a-z-benefits/childcare-subsidy.html">Work and Income Childcare Subsidy</a> or <a href="https://www.ird.govt.nz/familyboost">FamilyBoost</a> could help with fees. If you need a statement or a form filled in, we’re happy to help.</p>'
      ),

      wHead("wel-s-contact", "Need a hand?"),
      wText(
        "wel-contact",
        // The numbers are the ones saved for welcome emails (who to ring and the centre line); a number that isn't saved is left out.
        '<p>Give us a ring, reply here or grab us for a chat when you’re in.</p><p><a href="tel:{{phone_1_link}}">{{phone_1}}</a> &nbsp;·&nbsp; <a href="tel:{{phone_2_link}}">{{phone_2}}</a> &nbsp;·&nbsp; <a href="mailto:{{centre_email}}">{{centre_email}}</a></p><p>{{centre_name}} · {{centre_address}}</p>',
        { panel: "soft" }
      ),

      wText("wel-closing-visit", "<p>See you on {{next_visit_day}} for {{next_visit_names}} visit, {{greeting_names}}. We’re so glad you’re joining our Beach Kids whānau!</p>", { when: "visit", keep: true }),
      wText("wel-closing", "<p>We can’t wait to see you all again. We’re so glad you’re joining our Beach Kids whānau!</p>", { when: "no_visit", keep: true }),
      wText("wel-signoff", "<p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>", { keep: true }),
    ],
  };
}

// ---------------------------------------------------------------------------
// First visit invitation (p206, new look and words p207): for a family who's
// thinking about Beach Kids (an email, a call, or they popped in). One family
// at a time; no child record, booking or place is needed or created. Every
// word can be changed in the designer. Paragraphs marked `when` are chosen
// from how they got in touch and what's switched on. The visit is the main
// thing; enrolling is a quiet next step. The enrolment form's address is
// never here: it's saved once for the centre and filled in as {{enrol_url}}.
// Migration 0159 saves this as the shared template (0158 saved the first
// version); a unit test keeps the two the same.
// ---------------------------------------------------------------------------
export const FIRST_VISIT_TEMPLATE_KEY = "first_visit_design";
export const FIRST_VISIT_TEMPLATE_LABEL = "First visit invitation (design)";
/** {{visit_who}} is "and Isla", or "at Beach Kids" when there's no child's name. */
export const FIRST_VISIT_SUBJECT = "We’d love to meet you {{visit_who}}! 🌿";
export const FIRST_VISIT_PREVIEW = "Come in for a play, meet our kaiako and see what a morning at Beach Kids looks like.";

export function firstVisitDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    kind: "first_visit",
    edition: 2,
    blocks: [
      { id: "fv-logo", type: "logo", width: 120, align: "center" },
      { id: "fv-banner", type: "banner", art: { builtin: "firstVisit" }, tint: "#fde8c2", kicker: "", title: "Come in<br>for a play!" },
      { id: "fv-greeting", type: "heading", html: "Kia ora {{visit_parent}},", style: { ...EARLYDESK_HEADING } },

      // The opening: their own reply, or the one for how the family got in touch. Never both.
      wText("fv-reply", "<p>{{personal_reply}}</p>", { when: "fv_reply" }),
      wText("fv-open-email", "<p>Thanks so much for getting in touch! It’s lovely to hear you’re thinking about Beach Kids for {{visit_child}}. We’d love to have you both come in and spend a little time with us.</p>", { when: "fv_email" }),
      wText("fv-open-phone", "<p>It was so lovely chatting with you earlier! As promised, I’ve popped some information below {{visit_topics}}.</p>", { when: "fv_phone" }),
      wText("fv-open-phone-only", "<p>It was so lovely chatting with you earlier!</p>", { when: "fv_phone_only" }),
      wText("fv-open-popped", "<p>Thanks so much for popping in to see us! It was lovely to meet you. I’ve included a little more information below, and you’re welcome to come back for a play.</p>", { when: "fv_popped" }),
      wText("fv-open-popped-only", "<p>Thanks so much for popping in to see us! It was lovely to meet you, and you’re welcome to come back for a play.</p>", { when: "fv_popped_only" }),
      wText("fv-open-general", "<p>Thanks for your interest in Beach Kids! We’d love to have you come in and spend a little time with us.</p>", { when: "fv_general" }),
      // Its own paragraph, so it stays when a personal reply replaces the opening.
      wText("fv-welcome", "<p>If {{visit_child}} heads straight for the sandpit, we can chat there. If they’d rather sit on your knee and take it all in, that’s lovely too. We’ll follow their lead.</p>"),

      wText(
        "fv-visit",
        "<p>We usually arrange first visits between</p><p><strong>9.30am and 11.00am</strong></p>" +
          "<p><strong>Just reply with a day that suits you</strong> and we’ll find a time together.</p>" +
          "<p>Visits are free, and there’s nothing to bring or fill in beforehand.</p>",
        { panel: "visit", when: "fv_visit" }
      ),

      wHead("fv-s-about", "A little about Beach Kids"),
      wText("fv-about", "<p>We’re a family-owned centre here in Waihi. You’ll meet our kaiako and see what a morning at Beach Kids looks like. We’d love to hear what {{visit_child}} enjoys and what’s important to your whānau.</p>"),
      {
        id: "fv-handbook",
        type: "handbook",
        title: "",
        html: "<p>Our whānau handbook covers our rooms, daily routines and fees.</p>",
        label: "Read our whānau handbook",
        fallback: "",
        look: "link",
        when: "fv_handbook",
      },

      wHead("fv-s-fees", "Session times and fees", "fv_fees"),
      wText("fv-fees", "<p>{{visit_fees}}</p>", { when: "fv_fees" }),

      { id: "fv-enrol-rule", type: "divider", color: "#e8e5eb", when: "fv_enrol" },
      wHead("fv-s-enrol", "Ready when you are", "fv_enrol"),
      wText("fv-enrol", "<p>You’re welcome to visit before you decide. If you’d like to get started now, we’ll check your preferred days and get back to you once we receive your form.</p>", { when: "fv_enrol" }),
      { id: "fv-enrol-button", type: "button", label: "Start online enrolment", url: "{{enrol_url}}", color: "#1d4a44", align: "center", wide: true, when: "fv_enrol" },

      wText("fv-closing", "<p>We’re looking forward to meeting you and {{visit_child}}!</p>", { when: "fv_not_met", keep: true }),
      wText("fv-closing-met", "<p>We’re looking forward to seeing you and {{visit_child}} again!</p>", { when: "fv_met", keep: true }),
      // The staff name's line goes when no name is chosen.
      wText("fv-signoff", "<p>Ngā mihi,<br>{{visit_staff}}<br><strong>The Beach Kids Waihi Team</strong></p>", { keep: true }),
      { id: "fv-rule", type: "divider", color: "#e8e5eb", keep: true },
      { id: "fv-contact", type: "text", html: '<p><a href="tel:+6478639022">07 863 9022</a> &nbsp;·&nbsp; 4 Elliot Street, Waihi</p>', style: { ...EARLYDESK_TEXT, size: 14, color: "#625f6d" }, keep: true },
    ],
  };
}

// ---------------------------------------------------------------------------
// Christmas & New Year (p208): the greeting, holiday closures and shorter
// days, for all enrolled families. Built in (no stored template), so every
// "Use template" starts from this. The dates are December 2026 and January
// 2027 and never move by themselves: whoever sends it next year types the
// new ones. Ethan's exact wording.
// ---------------------------------------------------------------------------
export const CHRISTMAS_TEMPLATE_KEY = "christmas_holiday_hours_design";
export const CHRISTMAS_SUBJECT = "Merry Christmas from Beach Kids Waihi 🎄 Our holiday hours";
export const CHRISTMAS_PREVIEW = "We’re closed 24–28 December and 31 December–4 January. Pick-up is by 2.30pm on our shorter days.";
export const CHRISTMAS_NOTICE = "These are the December 2026 and January 2027 dates. Using it for another year? Change the dates in the subject, preview text, opening hours and pick-up line first.";

export function christmasDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    photoUse: "notices",
    blocks: [
      { id: "xmas-logo", type: "logo", width: 120, align: "center" },
      // The first line is large; anything after the line break is smaller and green.
      { id: "xmas-banner", type: "banner", art: { builtin: "christmas" }, tint: "#fde8c2", kicker: "", title: "Merry Christmas<br>and a Happy New Year!" },
      { id: "xmas-greeting", type: "heading", html: "Kia ora whānau,", style: { ...EARLYDESK_HEADING } },
      wText("xmas-opening", "<p>As we head into the festive season, we’re feeling very grateful for the wonderful little community we have here at Beach Kids. We get to spend our days surrounded by some pretty amazing little people and have the pleasure of getting to know their equally wonderful families.</p>"),
      {
        id: "xmas-hours",
        type: "hours",
        title: "Our holiday hours",
        rows: [
          { when: "Thu 24 – Mon 28 Dec", hours: "Closed", closed: true },
          { when: "Tue 29 & Wed 30 Dec", hours: "8.30am – 2.30pm" },
          { when: "Thu 31 Dec – Mon 4 Jan", hours: "Closed", closed: true },
          { when: "Tue 5 – Fri 8 Jan", hours: "8.30am – 2.30pm" },
        ],
        note: "Our usual hours resume at",
        noteBold: "8am on Monday 11 January 2027.",
        period: "December 2026 and January 2027",
      },
      wText("xmas-pickup", "<p>Please <strong>pick up by 2.30pm</strong> on our shorter days. If your holiday plans change, just reply to this email to let us know.</p>"),
      wText("xmas-wish", "<p>We hope you find some time over the coming weeks to enjoy the little things, make some wonderful memories and spend quality time with those who mean the most to you.</p>"),
      wText("xmas-closing", "<p>From our family to yours, we wish you a very Happy Christmas and a safe and Happy&nbsp;New&nbsp;Year!</p>"),
      wText("xmas-signoff", "<p>Ngā mihi nui,<br><strong>The Beach Kids Waihi Team</strong></p>"),
    ],
  };
}

/** Recorded on each sent "Updated settling visits" copy, so email history names it (there's no stored template for it). */
export const SETTLING_UPDATE_TEMPLATE_KEY = "settling_update_design";
/** Names for emails built into Earlydesk that have no row in email_templates. */
/** Recorded on each sent "Your sign-in code" email (one adult, one code; never a stored template). */
export const SIGN_IN_CODE_TEMPLATE_KEY = "sign_in_code_email";
export const BUILT_IN_EMAIL_LABELS: Record<string, string> = { [SETTLING_UPDATE_TEMPLATE_KEY]: "Updated settling visits", [SIGN_IN_CODE_TEMPLATE_KEY]: "Sign-in code", [FIRST_VISIT_TEMPLATE_KEY]: "First visit invitation", [CHRISTMAS_TEMPLATE_KEY]: "Christmas & New Year", statement: "Statement" };
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const SIGN_IN_CODE_SUBJECT = "Your sign-in code for Beach Kids";
export const SIGN_IN_CODE_PREVIEW = "Your own code for the tablet in the foyer.";
/** "Your sign-in code" (0145 follow-up): a short email to ONE adult with their own code. Built from facts only, no
 * tokens left to fill. `shown` is the code in the delivered email and dots everywhere else (preview, test, history). */
export function signInCodeDesign(input: { firstName: string; childNames: string; shown: string; centre: { name: string; phone: string | null; email: string | null; address: string | null } }): Design {
  const contact = [input.centre.phone ? `<a href="tel:${esc(input.centre.phone.replace(/[^0-9+]/g, ""))}">${esc(input.centre.phone)}</a>` : null, input.centre.email ? `<a href="mailto:${esc(input.centre.email)}">${esc(input.centre.email)}</a>` : null].filter(Boolean).join(" &nbsp;·&nbsp; ");
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "code-logo", type: "logo", width: 96, align: "center" },
      { id: "code-greeting", type: "heading", html: `Kia ora ${esc(input.firstName)},`, style: { ...EARLYDESK_HEADING } },
      wText("code-intro", `<p>Here’s your own code for signing ${esc(input.childNames)} in and out on the tablet in the foyer.</p>`),
      wText("code-pin", `<p><strong>Your personal sign-in code is</strong></p><p>${esc(input.shown)}</p><p>Please keep this code to yourself. If someone else will be doing drop-offs or pick-ups, talk to us so we can arrange their own code.</p>`, { panel: "pin" }),
      wText("code-how", "<p>On the tablet, tap <strong>Sign in</strong>, enter your code, choose who you’re dropping off and confirm. At pick-up, do the same using <strong>Sign out</strong>.</p>"),
      wText("code-contact", `<p>Questions? Give us a ring or reply to this email.</p>${contact ? `<p>${contact}</p>` : ""}<p>${esc(input.centre.name)}${input.centre.address ? ` · ${esc(input.centre.address)}` : ""}</p>`, { panel: "soft" }),
      wText("code-signoff", "<p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>", { keep: true }),
    ],
  };
}

export const SETTLING_UPDATE_SUBJECT = "Updated settling visits for {{welcome_names}}";
export const SETTLING_UPDATE_PREVIEW = "The latest days and times for your settling visits.";
/** "Updated settling visits" (0147): sent only when a manager prepares, checks and approves it. The visits
 * come from each child's Settling-in Plan, in the same green cards as the welcome. No fees, codes or teachers. */
export function settlingUpdateDesign(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "upd-logo", type: "logo", width: 96, align: "center" },
      { id: "upd-banner", type: "banner", art: { builtin: "welcome" }, tint: "#fde8c2", kicker: "Updated settling visits", title: "{{welcome_names}}" },
      { id: "upd-greeting", type: "heading", html: "Kia ora {{greeting_names}},", style: { ...EARLYDESK_HEADING } },
      wText("upd-intro", "<p>Here are the latest days and times for {{welcome_names}}’s settling visits. They replace the ones we sent you before.</p>"),
      wText("upd-note", "<p>{{personal_note}}</p>"),
      wHead("upd-s-visits", "Your settling visits"),
      { id: "upd-cards", type: "welcome", part: "cards" },
      wText("upd-change", "<p>If a time doesn’t suit, just reply and we’ll find another that does.</p>", { panel: "apricot" }),
      wHead("upd-s-contact", "Need a hand?"),
      wText(
        "upd-contact",
        '<p>Give us a ring, reply here or grab us for a chat when you’re in.</p><p><a href="tel:{{phone_1_link}}">{{phone_1}}</a> &nbsp;·&nbsp; <a href="tel:{{phone_2_link}}">{{phone_2}}</a> &nbsp;·&nbsp; <a href="mailto:{{centre_email}}">{{centre_email}}</a></p><p>{{centre_name}} · {{centre_address}}</p>',
        { panel: "soft" }
      ),
      wText("upd-closing-visit", "<p>See you on {{next_visit_day}} for {{next_visit_names}} visit, {{greeting_names}}.</p>", { when: "visit", keep: true }),
      wText("upd-signoff", "<p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>", { keep: true }),
    ],
  };
}

/** Sections of the first version that were folded together in this one: a
 * draft saved against the old layout keeps a combined section switched off
 * only when every part of it was. */
export const WELCOME_FOLDED: Record<string, string[]> = {
  "wel-s-enrolment": ["wel-s-enrolment", "wel-s-settling"],
  "wel-s-pack": ["wel-s-pack", "wel-s-lunch", "wel-s-eggnut"],
  "wel-s-storypark": ["wel-s-storypark", "wel-s-records"],
  "wel-s-fees": ["wel-s-fees", "wel-s-winz"],
  "wel-s-contacts": ["wel-s-contacts", "wel-s-medical", "wel-s-policies"],
};
export const WELCOME_LAYOUT = 2;

// The first version (0141), kept so a stored template that's still exactly
// this can be recognised as untouched and safely brought up to date.
const todo = (what: string) => `<p><em>[Wording to come: ${what}.]</em></p>`;
const v1Text = (id: string, html: string): Block => ({ id, type: "text", html, style: { ...EARLYDESK_TEXT } });
const v1Head = (id: string, html: string): Block => ({ id, type: "heading", html, style: { ...EARLYDESK_HEADING } });
export function welcomeDesignV1(): Design {
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: "earlydesk",
    blocks: [
      { id: "wel-logo", type: "logo", width: 120, align: "center" },
      { id: "wel-banner", type: "banner", art: { builtin: "sunrise" }, tint: "#ece6f3", kicker: "Welcome to Beach Kids", title: "{{welcome_names}}!" },
      v1Head("wel-greeting", "Kia ora {{greeting_names}},"),
      v1Text("wel-intro", "<p>We’re so happy {{welcome_names}} {{is_are}} joining us at {{centre_name}}. Here’s everything you need to know before {{your_child}} {{starts_start}}.</p>"),
      v1Head("wel-s-enrolment", "Starting at Beach Kids"),
      { id: "wel-cards", type: "welcome", part: "cards" },
      v1Head("wel-s-teachers", "Meet your teachers"),
      { id: "wel-teachers", type: "welcome", part: "teachers" },
      v1Head("wel-s-settling", "Settling in and free visits"),
      v1Text("wel-settling", todo("settling in and free visits")),
      v1Head("wel-s-pack", "What to pack"),
      v1Text("wel-pack", todo("what to pack")),
      v1Head("wel-s-lunch", "Lunchboxes"),
      v1Text("wel-lunch", todo("lunchbox requirements")),
      v1Head("wel-s-eggnut", "An egg-free and nut-free centre"),
      v1Text("wel-eggnut", todo("the egg-free and nut-free reminder")),
      v1Head("wel-s-signin", "Signing in and out"),
      v1Text("wel-signin", "<p>Please sign {{your_child}} in and out on the tablet in the foyer each day. Every adult who drops off or collects will have their own personal code. We’ll give you yours separately, and it’s never sent in a shared email.</p>"),
      v1Head("wel-s-storypark", "Storypark and daily care updates"),
      v1Text("wel-storypark", todo("Storypark and daily care updates")),
      v1Head("wel-s-records", "How we record learning, sleeps and routine care"),
      v1Text("wel-records", todo("how learning, sleeps and routine care are recorded")),
      v1Head("wel-s-fees", "Fees and invoicing"),
      { id: "wel-fees", type: "welcome", part: "fees" },
      v1Text("wel-invoicing", todo("how invoicing works")),
      v1Head("wel-s-winz", "Work and Income and FamilyBoost"),
      v1Text("wel-winz", todo("Work and Income and FamilyBoost")),
      v1Head("wel-s-absences", "Absences and holidays"),
      v1Text("wel-absences", todo("reporting absences and holidays")),
      v1Head("wel-s-contacts", "Emergency contacts and collection"),
      v1Text("wel-contacts", todo("emergency contacts and authorised collection")),
      v1Head("wel-s-medical", "Medical information, allergies and permissions"),
      v1Text("wel-medical", todo("medical information, allergies and permissions")),
      v1Head("wel-s-policies", "Parent handbook and policies"),
      v1Text("wel-policies", todo("the parent handbook and policies")),
      v1Head("wel-s-contact", "Contact us"),
      v1Text("wel-contact", todo("centre contact details")),
      v1Text("wel-closing", "<p>We can’t wait to meet {{welcome_names}}.</p><p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>"),
    ],
  };
}
