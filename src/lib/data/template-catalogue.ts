import "server-only";
// Email → Templates (redesign): one list of the emails the centre actually
// has, each with the one way in that's right for it. Built-in workflows
// (certificate renewals, first aid bookings, invoices, welcomes, birthdays,
// pay parity, statements, sign-in codes) open their own chooser or
// preparation step; saved designs and the centre's own text templates open
// a new copy. Only what this login may use is listed. Nothing is sent,
// scheduled or created by opening a row.

import { getEmailTemplates } from "@/lib/data/email";
import { certificateAdmin } from "@/lib/data/certificate-renewals";
import { canManageSignInCodes } from "@/lib/data/sign-in-codes";
import { firstAidState } from "@/lib/data/first-aid";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { CERTIFICATE_CHOOSER } from "@/lib/certificates/constants";
import { BUILTIN_ART, normalizeDesign, type BuiltinArtKey } from "@/lib/email-design/model";
import {
  BIRTHDAY_TEMPLATE_KEY,
  CHRISTMAS_TEMPLATE_KEY,
  FIRST_VISIT_TEMPLATE_KEY,
  PAY_PARITY_PROGRESS_TEMPLATE_KEY,
  PAY_PARITY_STEP_TEMPLATE_KEY,
  STAFF_BIRTHDAY_TEMPLATE_KEY,
  WELCOME_TEMPLATE_KEY,
} from "@/lib/email-design/presets";
import { tokenLabel } from "@/lib/email-format";
import { isEditedStarter, isUneditedStarter, WORKFLOW_TEMPLATE_KEYS } from "@/lib/email/stock-templates";
import type { EmailTemplate } from "@/lib/types";

export type CatalogueMenuItem = { key: string; label: string; href?: string; preview?: string; edit?: string; editText?: string; /** Opens the FamilyBoost email preview. */ familyboost?: boolean };
export type CatalogueEntry = {
  id: string;
  title: string;
  blurb: string;
  art: { src: string; position?: string } | null;
  action: { label: string; href: string };
  menu: CatalogueMenuItem[];
  aliases: string[];
  /** A saved template (for preview, edit and remove). */
  templateKey: string | null;
  custom: boolean;
};

// Banners carry their picture on the right (words go on the left), so the tile shows that part.
const art = (k: BuiltinArtKey, position = "85% center") => ({ src: `/email/${BUILTIN_ART[k].file}`, position });

/** A design's own banner artwork (never a photo block: those can show children). */
function designArt(design: unknown): CatalogueEntry["art"] {
  try {
    const d = normalizeDesign(design);
    for (const b of d.blocks) {
      if (b.type !== "banner" || !b.art) continue;
      if (b.art.builtin) return art(b.art.builtin);
      if (/^https:\/\/|^\//.test(b.art.src)) return { src: b.art.src };
    }
  } catch {
    // A quiet branded tile instead.
  }
  return null;
}

/** A name as people read it: "Happy {{child_name}}" → "Happy [Child's first name]". */
const readable = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_m, t: string) => `[${tokenLabel(t)}]`).replace(/\s*\((design)\)\s*$/i, "").trim();

export type TemplateCatalogue = { entries: CatalogueEntry[]; templates: EmailTemplate[]; hiddenStarters: string[]; editedStarters: string[] };

export async function getTemplateCatalogue(): Promise<TemplateCatalogue> {
  if (!(await isManagementLogin())) return { entries: [], templates: [], hiddenStarters: [], editedStarters: [] };
  const [all, certAdmin, codes, firstAid, me] = await Promise.all([
    getEmailTemplates(),
    certificateAdmin(),
    canManageSignInCodes().catch(() => false),
    firstAidState().catch(() => "hidden" as const),
    getCurrentProfile(),
  ]);
  const admin = (me as { role?: string } | null)?.role === "admin";
  const byKey = new Map(all.map((t) => [t.key, t]));
  const shared = (key: string): CatalogueMenuItem[] =>
    byKey.has(key) ? [{ key: "preview", label: "Preview sample", preview: key }, { key: "edit", label: "Edit shared template", edit: `/email/design?editTemplate=${encodeURIComponent(key)}` }] : [];
  const entries: CatalogueEntry[] = [];
  const add = (e: Omit<CatalogueEntry, "templateKey" | "custom"> & { templateKey?: string | null }) => entries.push({ templateKey: null, custom: false, ...e });

  if (certAdmin) {
    add({
      id: "certificate",
      title: "Practising certificate renewal",
      blurb: "A staff reminder with the expiry date and Teaching Council links.",
      art: art("sunrise", "80% center"),
      action: { label: "Choose a teacher", href: CERTIFICATE_CHOOSER },
      menu: [],
      aliases: ["teacher registration", "teacher reg", "practising certificate", "teaching council", "renewal", "staff"],
    });
  }
  if (firstAid === "ready") {
    add({
      id: "first-aid",
      title: "First aid booking",
      blurb: "Personalised course emails for the staff on a booking, with an Add to calendar link.",
      art: art("firstAid"),
      action: { label: "Choose a booking", href: "/email/templates/first-aid" },
      menu: [{ key: "new", label: "New booking", href: "/staff/first-aid/new" }],
      aliases: ["meditrain", "recertification", "first aid", "cpr", "course", "training", "staff"],
    });
  }
  add({
    id: "invoice",
    title: "Weekly invoice",
    blurb: "The family's invoice with its PDF, balance and payment link.",
    art: null,
    action: { label: "Choose an invoice", href: "/finances/invoices" },
    menu: [],
    aliases: ["invoice", "invoices", "weekly fees", "fees", "bill", "payment link", "pdf"],
  });
  add({
    id: "christmas",
    title: "Christmas & New Year",
    blurb: "Share a Christmas greeting, holiday closures and shorter opening hours with whānau.",
    art: art("christmas", "88% center"),
    // Built in: nothing is stored until someone saves a draft from it.
    action: { label: "Use template", href: `/email/design?template=${CHRISTMAS_TEMPLATE_KEY}` },
    menu: shared(CHRISTMAS_TEMPLATE_KEY),
    aliases: ["christmas", "xmas", "new year", "holiday", "holidays", "holiday hours", "opening hours", "summer", "closure", "closures", "closed", "closing", "meri kirihimete"],
    templateKey: byKey.has(CHRISTMAS_TEMPLATE_KEY) ? CHRISTMAS_TEMPLATE_KEY : null,
  });
  add({
    id: "first-visit",
    title: "First visit invitation",
    blurb: "Invite a new family in for a play and share how to enrol.",
    art: art("firstVisit"),
    // Works from the built-in design until migration 0158 saves the shared one.
    action: { label: "Use template", href: `/email/design?template=${FIRST_VISIT_TEMPLATE_KEY}` },
    menu: shared(FIRST_VISIT_TEMPLATE_KEY),
    aliases: ["first visit", "enquiry", "enquiries", "potential families", "potential family", "prospective", "new family", "new families", "enrolment", "enrollment", "enrol", "come in for a play", "tour", "walk-in", "popped in"],
    templateKey: byKey.has(FIRST_VISIT_TEMPLATE_KEY) ? FIRST_VISIT_TEMPLATE_KEY : null,
  });
  add({
    id: "welcome",
    title: "Welcome to Beach Kids",
    blurb: "A private copy for each adult from the family's records, with fees for the bill payer only.",
    art: art("welcome"),
    action: { label: "Choose a family", href: "/children/welcome" },
    menu: shared(WELCOME_TEMPLATE_KEY),
    aliases: ["welcome", "enrolment", "enrollment", "new family", "starting", "first day", "onboarding", "personalised"],
    templateKey: byKey.has(WELCOME_TEMPLATE_KEY) ? WELCOME_TEMPLATE_KEY : null,
  });
  add({
    id: "settling-update",
    title: "Updated settling visits",
    blurb: "The latest settling visits from each child's plan, in the welcome's design.",
    art: art("welcome"),
    action: { label: "Choose a family", href: "/email/templates/settling-visits" },
    menu: [],
    aliases: ["settling", "visits", "settling visits", "updated visits", "plan"],
  });
  add({
    id: "child-birthday",
    title: "Child birthday",
    blurb: "A birthday email for one child's family, with their photos if allowed.",
    art: art("birthday"),
    action: { label: "Choose a child", href: "/email/templates/birthday" },
    menu: shared(BIRTHDAY_TEMPLATE_KEY),
    aliases: ["birthday", "happy birthday", "child", "turning"],
    templateKey: byKey.has(BIRTHDAY_TEMPLATE_KEY) ? BIRTHDAY_TEMPLATE_KEY : null,
  });
  add({
    id: "staff-birthday",
    title: "Staff birthday",
    blurb: "A birthday email for one staff member, sent to their own address.",
    art: art("birthday"),
    action: { label: "Choose a staff member", href: "/email/templates/staff-birthday" },
    menu: shared(STAFF_BIRTHDAY_TEMPLATE_KEY),
    aliases: ["birthday", "staff birthday", "kaiako", "team"],
    templateKey: byKey.has(STAFF_BIRTHDAY_TEMPLATE_KEY) ? STAFF_BIRTHDAY_TEMPLATE_KEY : null,
  });
  if (admin) {
    add({
      id: "pay-parity-progress",
      title: "Pay parity progress",
      blurb: "A teacher's own hours towards their next step, worked out when it's prepared.",
      art: art("fern"),
      action: { label: "Choose a teacher", href: `/email/design?template=${PAY_PARITY_PROGRESS_TEMPLATE_KEY}` },
      menu: shared(PAY_PARITY_PROGRESS_TEMPLATE_KEY),
      aliases: ["pay parity", "hours", "progress", "step", "salary", "teacher"],
      templateKey: byKey.has(PAY_PARITY_PROGRESS_TEMPLATE_KEY) ? PAY_PARITY_PROGRESS_TEMPLATE_KEY : null,
    });
    add({
      id: "pay-parity-step",
      title: "Pay parity step confirmation",
      blurb: "Confirms a teacher's new step, with their step letter attached.",
      art: art("fern"),
      action: { label: "Choose a teacher", href: `/email/design?template=${PAY_PARITY_STEP_TEMPLATE_KEY}` },
      menu: shared(PAY_PARITY_STEP_TEMPLATE_KEY),
      aliases: ["pay parity", "step", "step letter", "confirmation", "teacher"],
      templateKey: byKey.has(PAY_PARITY_STEP_TEMPLATE_KEY) ? PAY_PARITY_STEP_TEMPLATE_KEY : null,
    });
  }
  add({
    id: "statement",
    title: "Account statement",
    blurb: "A family's statement for a period, with what's paid and what's owing.",
    art: null,
    action: { label: "Choose a family", href: "/finances/clients" },
    menu: [],
    aliases: ["statement", "account statement", "balance", "fees", "family account"],
  });
  add({
    id: "familyboost",
    title: "FamilyBoost quarterly statement",
    blurb: "The quarterly childcare costs statement a family claims FamilyBoost with.",
    art: null,
    action: { label: "Choose a family", href: "/finances/familyboost" },
    menu: [{ key: "preview", label: "Preview email", familyboost: true }],
    aliases: ["familyboost", "family boost", "ird", "quarterly", "tax", "rebate"],
  });
  add({
    id: "overdue",
    title: "Overdue reminder",
    blurb: "A polite reminder of an overdue balance, to the family's bill payer.",
    art: null,
    action: { label: "Choose a family", href: "/finances/clients" },
    menu: [],
    aliases: ["overdue", "reminder", "arrears", "unpaid", "owing", "debt"],
  });
  if (codes) {
    add({
      id: "sign-in-code",
      title: "Sign-in code",
      blurb: "Sends one adult their own foyer sign-in code, read fresh when it's sent.",
      art: null,
      action: { label: "Choose a contact", href: "/children/contacts/sign-in-codes" },
      menu: [],
      aliases: ["sign-in", "sign in", "code", "pin", "foyer", "tablet", "kiosk"],
    });
  }

  // The centre's own saved designs and text templates: each opens a new copy.
  const hiddenStarters: string[] = [];
  const editedStarters: string[] = [];
  for (const t of all) {
    if (WORKFLOW_TEMPLATE_KEYS.has(t.key) || t.key.startsWith("pay_parity_")) continue;
    if (isUneditedStarter(t)) {
      hiddenStarters.push(t.key);
      continue;
    }
    if (isEditedStarter(t)) editedStarters.push(t.key);
    const design = Boolean(t.design);
    entries.push({
      id: `tpl:${t.key}`,
      title: readable(t.label),
      blurb: design ? t.preview_text?.trim() || "A designed email with the centre's own sections." : "A message the centre wrote, filled in for each recipient.",
      art: design ? designArt(t.design) : null,
      action: { label: "Use template", href: design ? `/email/design?template=${encodeURIComponent(t.key)}` : `/email/compose?template=${encodeURIComponent(t.key)}` },
      menu: [
        { key: "preview", label: "Preview", preview: t.key },
        { key: "edit", label: "Edit shared template", ...(design ? { edit: `/email/design?editTemplate=${encodeURIComponent(t.key)}` } : { editText: t.key }) },
      ],
      aliases: [t.subject ? readable(t.subject) : "", t.category ?? ""].filter(Boolean),
      templateKey: t.key,
      custom: t.key.startsWith("custom_"),
    });
  }
  return { entries, templates: all, hiddenStarters, editedStarters };
}
