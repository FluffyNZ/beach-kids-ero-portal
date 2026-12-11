// The built-in "Beach Kids Newsletter" design template. Placeholder photos
// and wording only — every section can be changed. Migration 0094 stores
// this same design in email_templates (key "beach_kids_newsletter").

import { emptyPhoto, HEADING_STYLE, TEXT_STYLE, type Design } from "@/lib/email-design/model";

export const NEWSLETTER_TEMPLATE_KEY = "beach_kids_newsletter";
export const NEWSLETTER_SUBJECT = "Beach Kids Newsletter";
export const NEWSLETTER_PREVIEW = "News, photos and notices from Beach Kids this month";

export function beachKidsNewsletter(): Design {
  return {
    version: 1,
    background: "#ffffff",
    blocks: [
      { id: "nl-logo", type: "logo", width: 200, align: "center" },
      { id: "nl-feature", type: "photo", photo: emptyPhoto() },
      { id: "nl-title", type: "heading", html: "Beach Kids Newsletter", style: { ...HEADING_STYLE, size: 30 } },
      {
        id: "nl-intro",
        type: "text",
        html: "<p>Kia ora {{parent_name}},</p><p>Welcome to this month's newsletter. Here's a look at what the tamariki have been learning and exploring, and a few things coming up at the centre.</p>",
        style: { ...TEXT_STYLE, align: "center" },
      },
      { id: "nl-photos-title", type: "heading", html: "What we've been up to", style: { ...HEADING_STYLE, size: 24 } },
      { id: "nl-photos", type: "photos2", left: emptyPhoto(), right: emptyPhoto() },
      { id: "nl-photos-text", type: "text", html: "<p>Write a few lines about the photos above.</p>", style: { ...TEXT_STYLE } },
      { id: "nl-notice-title", type: "heading", html: "Notices", style: { ...HEADING_STYLE, size: 24 } },
      {
        id: "nl-notice",
        type: "text",
        html: "<p>A few reminders for whānau:</p><ul><li><strong>First notice:</strong> add the details here.</li><li><strong>Second notice:</strong> add the details here.</li><li><strong>Third notice:</strong> add the details here.</li></ul>",
        style: { ...TEXT_STYLE },
      },
      { id: "nl-divider", type: "divider", color: "#dddddd" },
      { id: "nl-signoff", type: "text", html: "<p>Ngā mihi nui,<br>The Beach Kids team</p>", style: { ...TEXT_STYLE, align: "center" } },
    ],
  };
}
