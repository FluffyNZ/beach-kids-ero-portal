// Design emails: the layout is a list of sections ("blocks") saved as JSON
// with the draft (email_messages.design) or template (email_templates.design).
// Client-safe and pure. Anything read back from the database or sent from
// the browser goes through normalizeDesign() before it's used, so a damaged
// or hand-edited design can never break the editor or the sent email.

import { FIRST_VISIT_KIND, normFirstVisit, type FirstVisitOptions } from "@/lib/email-design/first-visit";

export const DESIGN_VERSION = 1;

export type Align = "left" | "center" | "right";

export const FONTS = [
  { key: "arial", label: "Arial", stack: "Arial, Helvetica, sans-serif" },
  // Earlydesk's own font (as on invoices). Email apps that can't load it
  // use the phone's or computer's own sans-serif, then Segoe UI and Arial.
  { key: "dm_sans", label: "DM Sans", stack: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" },
  { key: "arial_black", label: "Arial Black", stack: "'Arial Black', Arial, Helvetica, sans-serif" },
  { key: "verdana", label: "Verdana", stack: "Verdana, Geneva, sans-serif" },
  { key: "trebuchet", label: "Trebuchet", stack: "'Trebuchet MS', Arial, sans-serif" },
  { key: "georgia", label: "Georgia", stack: "Georgia, 'Times New Roman', serif" },
] as const;
export type FontKey = (typeof FONTS)[number]["key"];

export const TEXT_SIZES = [
  { value: 14, label: "Small" },
  { value: 16, label: "Normal" },
  { value: 18, label: "Large" },
] as const;
export const HEADING_SIZES = [
  { value: 18, label: "Small heading" },
  { value: 21, label: "Section heading" },
  { value: 24, label: "Medium heading" },
  { value: 30, label: "Large heading" },
] as const;

/** Beach Kids colours (from the logo) plus readable neutrals. */
export const COLOURS = [
  { value: "#292735", label: "Charcoal" },
  { value: "#62527e", label: "Lilac" },
  { value: "#111111", label: "Black" },
  { value: "#4a5866", label: "Slate" },
  { value: "#a61e22", label: "Beach Kids red" },
  { value: "#d9692a", label: "Orange" },
  { value: "#5e4f86", label: "Purple" },
  { value: "#0b4f6c", label: "Ocean blue" },
  { value: "#4d8a32", label: "Green" },
  { value: "#c2185b", label: "Pink" },
] as const;

export const BUTTON_COLOURS = COLOURS.filter((c) => c.value !== "#4a5866");
export const SPACER_HEIGHTS = [
  { value: 16, label: "Small" },
  { value: 32, label: "Medium" },
  { value: 56, label: "Large" },
] as const;
export const LOGO_WIDTHS = [
  { value: 140, label: "Small" },
  { value: 200, label: "Medium" },
  { value: 260, label: "Large" },
] as const;
/** The Earlydesk look uses the small square logo from invoices. */
export const EARLYDESK_LOGO_WIDTHS = [
  { value: 96, label: "Small" },
  { value: 120, label: "Medium" },
  { value: 150, label: "Large" },
] as const;

/** Banner background colours: shown behind the artwork, on their own when
 * there's no artwork, and whenever an email app blocks images. */
export const BANNER_TINTS = [
  { value: "#ece6f3", label: "Lilac" },
  { value: "#f4eee4", label: "Sand" },
  { value: "#e2eff0", label: "Sea" },
  { value: "#f7e7e3", label: "Blush" },
  // The paper colour of the welcome artwork, so the banner reads the same with images blocked.
  { value: "#fde8c2", label: "Cream" },
] as const;

/** Artwork that ships with Earlydesk (public/email/…), so a template can
 * use it without uploading anything. */
export const BUILTIN_ART = {
  birthday: { file: "banner-birthday.jpg", label: "Birthday balloons and cake", width: 1092, height: 320 },
  /** Native silver fern and koru (pay parity emails). Decorative only. */
  fern: { file: "banner-fern.jpg", label: "Silver fern and koru", width: 1092, height: 320 },
  sunrise: { file: "banner-sunrise.jpg", label: "Coastal sunrise", width: 1092, height: 320 },
  /** First aid kit, bandage and fern on lilac (first aid booking emails). Decorative only. */
  firstAid: { file: "banner-first-aid.jpg", label: "First aid kit", width: 1092, height: 320 },
  /** Two dotterels off to the beach (welcome emails only). No words in it:
   * the two lines are live text over the pale left side. Phones get the
   * squarer crop under the words, so names never cover the birds. */
  welcome: { file: "banner-welcome.jpg", label: "Beach walk (welcome)", width: 1092, height: 320, phone: { file: "banner-welcome-phone.jpg", width: 750, height: 440 } },
  /** Gumboots, sandpit, pīwakawaka and pōhutukawa (first visit invitation
   * only). No words in it: the title is live text over the clear left side. */
  firstVisit: { file: "banner-first-visit.jpg", label: "Sandpit (first visit)", width: 1200, height: 400 },
  /** Two dotterels in Santa hats, a sandcastle and pōhutukawa (Christmas &
   * New Year only). No words in it: both lines are live text on the left. */
  christmas: { file: "banner-christmas.jpg", label: "Christmas at the beach", width: 2172, height: 724 },
} as const;
export type BuiltinArtKey = keyof typeof BUILTIN_ART;

export type TextStyle = { font: FontKey; size: number; color: string; align: Align };

/** Who can be seen in a photo, for image permissions. */
export type PhotoPeople =
  | { status: "unknown" } // not checked yet: the sender must confirm before sending
  | { status: "none" } // no children, or no child can be identified
  | { status: "tagged"; childIds: string[] };

export type Photo = {
  src: string | null;
  /** Storage path in the public email-images bucket (null for placeholders). */
  path: string | null;
  alt: string;
  caption: string;
  width: number | null;
  height: number | null;
  people: PhotoPeople;
  /** The Photos gallery photo this is a copy of (stage 4), for its usage
   * history and so the gallery's current tags are checked before sending.
   * Left out (not null) when there isn't one, so older emails are unchanged. */
  galleryId?: string;
};

/** A banner's background artwork: built in, or uploaded for this template.
 * It never contains words: the kicker and title are live text on top. */
export type BannerArt = { builtin: BuiltinArtKey } | { builtin: null; src: string; path: string | null; width: number | null; height: number | null };

export type Block =
  | { id: string; type: "logo"; width: number; align: Align }
  | { id: string; type: "banner"; art: BannerArt | null; tint: string; kicker: string; title: string }
  | { id: string; type: "heading"; html: string; style: TextStyle; when?: When }
  | { id: string; type: "text"; html: string; style: TextStyle; panel?: TextPanel; list?: "ticks"; when?: When; keep?: true }
  | { id: string; type: "photo"; photo: Photo }
  | { id: string; type: "photos2"; left: Photo; right: Photo }
  /** One large photo with two stacked beside it. Empty spots are left out
   * of the email; with no photos at all the section isn't shown. */
  | { id: string; type: "photos3"; main: Photo; top: Photo; bottom: Photo }
  /** `icon: "calendar"` puts a small calendar icon before the words (and the
   * button goes full width on a phone): first aid "Add to calendar". */
  | { id: string; type: "button"; label: string; url: string; color: string; align: Align; icon?: "calendar"; wide?: true; when?: When }
  | { id: string; type: "divider"; color: string; keep?: true; when?: When }
  | { id: string; type: "spacer"; height: number }
  /* `wide` (first visit invitation) is the full-width button. */
  /** Pay parity (stage 4): a lilac panel with a title, a figure on the
   * right, an optional progress bar and a note under it. Every part is live
   * text filled in from payroll records ({{fields}}), never an image, so it
   * reads the same with pictures blocked. `percent` is a field or a number
   * from 0 to 100; left empty there's no bar. */
  | { id: string; type: "progress"; title: string; value: string; percent: string; note: string; rows?: Array<{ label: string; value: string }> }
  /** Welcome emails (0141): the children's enrolment cards, their room
   * teachers, or the fee summary. In the template it's empty (the editor and
   * Preview show sample children); preparing an email for a family fills it
   * from their records. Everything is live text; photos are optional. */
  | { id: string; type: "welcome"; part: WelcomePart; fill?: WelcomeFill; when?: When }
  /** The whānau handbook. While a handbook is published it's a lilac panel
   * with a title, a short paragraph and a button to the public handbook;
   * otherwise `fallback` is shown instead (or nothing, if that's empty).
   * The address is never typed in: `url` is filled in when the email is
   * prepared (from the published handbook), so a new edition carries through
   * without changing the template. Empty `url` = not published. */
  | { id: string; type: "handbook"; title: string; html: string; label: string; fallback: string; url?: string; /** First visit invitation: a heading, a paragraph and an underlined link, with no panel. */ look?: "link"; when?: When }
  | { id: string; type: "hours"; title: string; rows: HoursRow[]; /** The line under the rows, and its bold ending. */ note: string; noteBold: string; period: string };

/** Opening hours (Christmas & New Year): a lilac panel of dates and hours.
 * Typed words only, never worked out from the calendar or changed by the
 * date. `closed` shows the hours in muted lilac. `period` is a reminder of
 * which years the dates are for: it shows in the editor, never in the email. */
export type HoursRow = { when: string; hours: string; closed?: true };
export const HOURS_LIMITS = { rows: 12, title: 80, when: 60, hours: 60, note: 200, period: 60 } as const;

/** A coloured panel behind a paragraph (Earlydesk look). "pin" is the
 * personal sign-in code panel: a line holding only the four digits is
 * shown large. */
export type TextPanel = "sea" | "apricot" | "allergy" | "soft" | "pin" | "visit";
export const TEXT_PANELS: TextPanel[] = ["sea", "apricot", "allergy", "soft", "pin", "visit"];
export const TEXT_PANEL_LABEL: Record<TextPanel, string> = { sea: "Sea panel", apricot: "Apricot panel", allergy: "Allergy callout", soft: "Soft panel", pin: "Sign-in code panel", visit: "Visit times panel" };

/** Welcome emails: a section that's only in a family's copy when it applies
 * to them (two wordings of the same thing sit one after the other in the
 * template, each with its own condition). Separately, `keep` on a paragraph
 * or divider means it's never taken out when a section is switched off: the
 * closing and the sign-off. */
export type When =
  | "visit" | "no_visit"
  | "pin" | "no_pin"
  | "one_room" | "many_rooms"
  | "bottles"
  | "fees_one" | "fees_steps"
  | "bill_invoices" | "bill_auto" | "bill_other"
  // First visit invitation: the opening for how they got in touch (or the
  // personal reply instead), and the sections that can be switched off.
  | "fv_reply" | "fv_email" | "fv_phone" | "fv_phone_only" | "fv_popped" | "fv_popped_only" | "fv_general"
  | "fv_visit" | "fv_enrol" | "fv_handbook" | "fv_fees" | "fv_not_met" | "fv_met";
export const WHEN_LABEL: Record<When, string> = {
  visit: "Only when a settling visit is booked",
  no_visit: "Only when no settling visit is booked",
  pin: "Only in the copy that includes a personal sign-in code",
  no_pin: "Only when no sign-in code is included",
  one_room: "Only when the children are all in one room",
  many_rooms: "Only when the children are in different rooms",
  bottles: "Only when you tick the bottles, milk and nappies line",
  fees_one: "Only when the weekly amount starts on one date",
  fees_steps: "Only when the weekly amount changes as each child starts",
  bill_invoices: "Only when invoices are emailed each week",
  bill_auto: "Only for automatic payment with invoice emails off",
  bill_other: "Only for other payment arrangements",
  fv_reply: "Your personal reply, when one is typed (it replaces the opening below)",
  fv_email: "Opening for an email enquiry",
  fv_phone: "Opening after a phone call",
  fv_phone_only: "Opening after a phone call, when nothing else is included",
  fv_popped: "Opening after they popped in",
  fv_popped_only: "Opening after they popped in, when nothing else is included",
  fv_general: "Opening for a general enquiry",
  fv_visit: "Only while First visit times is on",
  fv_enrol: "Only while Online enrolment is on",
  fv_handbook: "Only while Whānau handbook is on and a handbook is published",
  fv_fees: "Only while Session times and fees is on",
  fv_not_met: "Closing for a family you haven't met",
  fv_met: "Closing for a family who popped in",
};
/** What the template's own Preview shows (a fictional two-child family). */
export const SAMPLE_WHEN: When[] = ["visit", "pin", "one_room", "fees_steps", "bill_invoices", "fv_email", "fv_visit", "fv_enrol", "fv_handbook", "fv_not_met"];

export type WelcomePart = "cards" | "teachers" | "fees";
export type WelcomeCard = {
  name: string; photo: string | null; room: string | null; color: string; tint: string; start: string; days: Array<{ day: string; times: string }>; settling: string[];
  /** Upcoming settling visits, date and times apart (0142). */
  visits?: Array<{ date: string; times: string }>;
  /** The first day at the centre and its hours (0142). */
  first?: { date: string; times: string } | null;
  /** Settling visits grouped by week, each with an optional note for the family (0146). */
  visitWeeks?: Array<{ label: string; visits: Array<{ date: string; times: string; note?: string }> }>;
  /** "Settling visits are free of charge." or how they're charged (0146). */
  visitsNote?: string;
  /** False when the regular days are switched off for this child (a visits-only welcome). */
  regular?: boolean;
};
export type WelcomeTeacherGroup = { room: string; color: string; tint: string; children: string; teachers: Array<{ name: string; role: string; photo: string | null }> };
export type WelcomeFeeChild = { name: string; rows: Array<{ label: string; value: string }>; /** The usual weekly amount, or "To be confirmed" (0142). */ amount?: string; /** Lines under the name: hours and what's taken off (0142). */ detail?: string[] };
export type WelcomeFill = {
  cards?: WelcomeCard[];
  groups?: WelcomeTeacherGroup[];
  fees?: { children: WelcomeFeeChild[]; totals: Array<{ label: string; value: string }>; note: string };
};
export const WELCOME_PART_LABEL: Record<WelcomePart, string> = { cards: "Enrolment cards", teachers: "Meet your teachers", fees: "Fees summary" };

export type BlockType = Block["type"];

/** "earlydesk": the invoice look (DM Sans, charcoal and lilac, a rounded
 * white card on warm white, "Sent with Earlydesk" underneath). Designs
 * saved before it existed have no theme and keep their original look. */
export type Theme = "earlydesk";
/** Which photo permission the email is checked against: newsletters (the
 * default) or centre notices. Stored only when it's notices, so emails
 * made before this existed are unchanged. */
export type DesignPhotoUse = "newsletter" | "notices";
export type Design = { version: 1; background: string; theme?: Theme; blocks: Block[]; photoUse?: "notices"; /** The first visit invitation: turns on its own styles and its prepare panel. */ kind?: typeof FIRST_VISIT_KIND; /** 2: the invitation's second look (p207). Without it, an invitation or template saved earlier keeps the look it was saved with. */ edition?: 2; /** The choices for one family's invitation. Only ever on a draft. */ firstVisit?: FirstVisitOptions };
export const isFirstVisit = (d: Pick<Design, "kind">) => d.kind === FIRST_VISIT_KIND;
/** The design with one family's choices taken out (before it's kept as a template). */
export function withoutFamily(d: Design): Design {
  const { firstVisit: _f, ...rest } = d;
  return rest;
}

export const designPhotoUse = (d: Pick<Design, "photoUse">): DesignPhotoUse => (d.photoUse === "notices" ? "notices" : "newsletter");

export const EARLYDESK_BACKGROUND = "#faf9f6";
export const isEarlydesk = (d: Pick<Design, "theme">) => d.theme === "earlydesk";

/** The sections someone can add from "+ Add section". */
export const ADDABLE: Array<{ type: BlockType; label: string; hint: string }> = [
  { type: "banner", label: "Banner", hint: "Artwork with a big title on it" },
  { type: "heading", label: "Heading", hint: "A title for a section" },
  { type: "text", label: "Paragraph", hint: "Text, with bullet points or numbered lists" },
  { type: "photo", label: "Photo", hint: "One photo, full width" },
  { type: "photos2", label: "Two photos", hint: "Side by side (stacked on phones)" },
  { type: "photos3", label: "Three photos", hint: "One large, two stacked beside it" },
  { type: "button", label: "Button or link", hint: "A button that opens a web page" },
  { type: "divider", label: "Divider", hint: "A thin line between sections" },
  { type: "spacer", label: "Spacer", hint: "Extra space" },
  { type: "logo", label: "Beach Kids logo", hint: "The logo, centred" },
  { type: "handbook", label: "Whānau handbook", hint: "A button to the handbook, while it's published" },
];

export const BLOCK_LABEL: Record<BlockType, string> = {
  logo: "Logo",
  banner: "Banner",
  heading: "Heading",
  text: "Paragraph",
  photo: "Photo",
  photos2: "Two photos",
  photos3: "Three photos",
  button: "Button",
  divider: "Divider",
  spacer: "Spacer",
  progress: "Pay parity summary",
  welcome: "Welcome details",
  handbook: "Whānau handbook",
  hours: "Opening hours",
};

/** The handbook section's starting wording. The fallback is what families
 * see while no handbook is published. */
export const HANDBOOK_BLOCK_DEFAULTS = {
  title: "Our whānau handbook",
  html: "<p>Everything in one place: opening hours, what to pack, illness and medicines, fees and how to raise a concern. It opens on your phone, no login needed.</p>",
  label: "Read our whānau handbook",
  fallback: "<p>We’re happy to go through our handbook and policies with you when you’re next in.</p>",
} as const;

/** Welcome templates saved before the handbook section existed have a
 * paragraph (id "wel-policies") about the handbook in its place. When a
 * template is opened to prepare an email or to edit, that paragraph becomes
 * the handbook section, keeping its words as the fallback, so nobody's
 * edited wording is lost. Sent emails and saved drafts are never changed. */
export function withHandbookSection(design: Design): Design {
  if (design.blocks.some((b) => b.type === "handbook")) return design;
  let changed = false;
  const blocks = design.blocks.map((b): Block => {
    if (changed || b.id !== "wel-policies" || b.type !== "text") return b;
    changed = true;
    return { id: b.id, type: "handbook", title: HANDBOOK_BLOCK_DEFAULTS.title, html: HANDBOOK_BLOCK_DEFAULTS.html, label: HANDBOOK_BLOCK_DEFAULTS.label, fallback: b.html };
  });
  return changed ? { ...design, blocks } : design;
}

/** Only an https address to a published handbook page is ever used as the button's link. */
export function handbookHref(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  return /^https:\/\/[a-z0-9.-]+(?::\d+)?\/handbook(?:\/[a-z0-9-]+)?$/i.test(s) ? s : "";
}

let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `b${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

export const HEADING_STYLE: TextStyle = { font: "arial_black", size: 30, color: "#111111", align: "center" };
export const TEXT_STYLE: TextStyle = { font: "arial", size: 16, color: "#4a5866", align: "left" };

export const EARLYDESK_HEADING: TextStyle = { font: "dm_sans", size: 18, color: "#292735", align: "left" };
export const EARLYDESK_TEXT: TextStyle = { font: "dm_sans", size: 16, color: "#292735", align: "left" };

export function emptyPhoto(): Photo {
  return { src: null, path: null, alt: "", caption: "", width: null, height: null, people: { status: "unknown" } };
}

export function newBlock(type: BlockType, theme?: Theme): Block {
  const id = newId();
  const ed = theme === "earlydesk";
  switch (type) {
    case "logo":
      return { id, type, width: ed ? 120 : 200, align: "center" };
    case "banner":
      return { id, type, art: null, tint: BANNER_TINTS[0].value, kicker: "A short line above", title: "A big title" };
    case "heading":
      return { id, type, html: "New heading", style: ed ? { ...EARLYDESK_HEADING } : { ...HEADING_STYLE, size: 24 } };
    case "text":
      return { id, type, html: "<p>Write something here.</p>", style: ed ? { ...EARLYDESK_TEXT } : { ...TEXT_STYLE } };
    case "photo":
      return { id, type, photo: emptyPhoto() };
    case "photos2":
      return { id, type, left: emptyPhoto(), right: emptyPhoto() };
    case "photos3":
      return { id, type, main: emptyPhoto(), top: emptyPhoto(), bottom: emptyPhoto() };
    case "button":
      return { id, type, label: "Find out more", url: "https://", color: ed ? "#292735" : "#a61e22", align: "center" };
    case "divider":
      return { id, type, color: ed ? "#e8e5eb" : "#dddddd" };
    case "spacer":
      return { id, type, height: 32 };
    case "progress":
      return { id, type, title: "Step {{current_step}} to Step {{next_step}}", value: "{{hours_counted}} of {{hours_threshold}} hours", percent: "{{progress_percent}}", note: "Hours recorded to {{data_through}}" };
    case "welcome":
      return { id, type, part: "cards" };
    case "handbook":
      return { id, type, ...HANDBOOK_BLOCK_DEFAULTS };
    case "hours":
      return { id, type, title: "Our opening hours", rows: [{ when: "", hours: "" }], note: "", noteBold: "", period: "" };
  }
}

/** A copy with fresh ids (duplicating a section, or starting from a template). */
export function cloneBlock(b: Block): Block {
  return { ...(JSON.parse(JSON.stringify(b)) as Block), id: newId() };
}
export function cloneDesign(d: Design): Design {
  return { ...d, blocks: d.blocks.map(cloneBlock) };
}

/** A blank email in the Earlydesk look: logo, a banner with no artwork, a
 * greeting and a paragraph. */
export function emptyDesign(): Design {
  const t: Theme = "earlydesk";
  return {
    version: 1,
    background: EARLYDESK_BACKGROUND,
    theme: t,
    blocks: [
      newBlock("logo", t),
      { ...(newBlock("banner", t) as Extract<Block, { type: "banner" }>), kicker: "", title: "Kia ora whānau" },
      { ...newBlock("heading", t), html: "Kia ora {{parent_name}}," } as Block,
      newBlock("text", t),
    ],
  };
}

// ---------------------------------------------------------------------------
// Validation of untrusted designs
// ---------------------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/i;
const ALIGNS: Align[] = ["left", "center", "right"];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const num = (v: unknown, allowed: readonly number[], fallback: number) => (typeof v === "number" && allowed.includes(v) ? v : fallback);
const colour = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);

/** Photo addresses must work for anyone (a public https address). Test and
 * local builds also accept data: and http: so the editor can be tried
 * without the real storage. */
export function isAllowedImageSrc(src: string, allowLocal: boolean): boolean {
  if (/^https:\/\/[^\s"'<>]+$/i.test(src)) return true;
  if (!allowLocal) return false;
  return /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(src) || /^http:\/\/[^\s"'<>]+$/i.test(src) || /^media\/[\w./-]+$/.test(src);
}

const allowLocalImages = () => typeof process !== "undefined" && process.env?.NODE_ENV !== "production";

function normPhoto(p: any): Photo {
  const src = typeof p?.src === "string" && isAllowedImageSrc(p.src, allowLocalImages()) ? p.src : null;
  const people: PhotoPeople =
    p?.people?.status === "none"
      ? { status: "none" }
      : p?.people?.status === "tagged" && Array.isArray(p.people.childIds)
        ? { status: "tagged", childIds: Array.from(new Set(p.people.childIds.filter((x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)))).slice(0, 40) as string[] }
        : { status: "unknown" };
  return {
    src,
    path: src && typeof p?.path === "string" ? p.path.slice(0, 300) : null,
    alt: str(p?.alt, 300),
    caption: str(p?.caption, 300),
    width: typeof p?.width === "number" && p.width > 0 ? Math.round(p.width) : null,
    height: typeof p?.height === "number" && p.height > 0 ? Math.round(p.height) : null,
    people: people.status === "tagged" && people.childIds.length === 0 ? { status: "unknown" } : people,
    ...(src && typeof p?.galleryId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.galleryId) ? { galleryId: p.galleryId.toLowerCase() } : {}),
  };
}

function normStyle(s: any, fallback: TextStyle, sizes: readonly number[]): TextStyle {
  return {
    font: pick(s?.font, FONTS.map((f) => f.key), fallback.font),
    size: num(s?.size, sizes, fallback.size),
    color: colour(s?.color, fallback.color),
    align: pick(s?.align, ALIGNS, fallback.align),
  };
}

export const MAX_BLOCKS = 80;

function normArt(a: any): BannerArt | null {
  if (a && typeof a === "object" && typeof a.builtin === "string" && Object.prototype.hasOwnProperty.call(BUILTIN_ART, a.builtin)) return { builtin: a.builtin as BuiltinArtKey };
  const src = typeof a?.src === "string" && isAllowedImageSrc(a.src, allowLocalImages()) ? a.src : null;
  if (!src) return null;
  return {
    builtin: null,
    src,
    path: typeof a.path === "string" ? a.path.slice(0, 300) : null,
    width: typeof a.width === "number" && a.width > 0 ? Math.round(a.width) : null,
    height: typeof a.height === "number" && a.height > 0 ? Math.round(a.height) : null,
  };
}

/** Stored only when set, so designs saved before conditions existed are unchanged. */
function normWhen(w: any, earlydesk: boolean): { when?: When } {
  return earlydesk && typeof w === "string" && Object.prototype.hasOwnProperty.call(WHEN_LABEL, w) ? { when: w as When } : {};
}

function normWelcomeFill(f: any): WelcomeFill | null {
  if (!f || typeof f !== "object") return null;
  const photo = (v: any) => (typeof v === "string" && /^https:\/\//.test(v) && isAllowedImageSrc(v, allowLocalImages()) ? v.slice(0, 2000) : null);
  const hex = (v: any, fallback: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);
  const pairs = (v: any, n: number) => (Array.isArray(v) ? v.slice(0, n).map((r: any) => ({ label: str(r?.label, 80), value: str(r?.value, 160) })) : []);
  const out: WelcomeFill = {};
  if (Array.isArray(f.cards))
    out.cards = f.cards.slice(0, 6).map((c: any) => ({
      name: str(c?.name, 80), photo: photo(c?.photo), room: c?.room ? str(c.room, 60) : null, color: hex(c?.color, "#62527e"), tint: hex(c?.tint, "#f3f0f8"), start: str(c?.start, 60),
      days: Array.isArray(c?.days) ? c.days.slice(0, 7).map((d: any) => ({ day: str(d?.day, 20), times: str(d?.times, 60) })) : [],
      // Never cut a plan short: a four-week plan can hold 20 or more visits (0146).
      settling: Array.isArray(c?.settling) ? c.settling.slice(0, 150).map((x: any) => str(x, 120)).filter(Boolean) : [],
      ...(Array.isArray(c?.visits) ? { visits: c.visits.slice(0, 150).map((v: any) => ({ date: str(v?.date, 60), times: str(v?.times, 60) })).filter((v: any) => v.date) } : {}),
      ...(Array.isArray(c?.visitWeeks)
        ? { visitWeeks: c.visitWeeks.slice(0, 30).map((w: any) => ({ label: str(w?.label, 80), visits: Array.isArray(w?.visits) ? w.visits.slice(0, 40).map((v: any) => ({ date: str(v?.date, 60), times: str(v?.times, 60), ...(str(v?.note, 300) ? { note: str(v.note, 300) } : {}) })).filter((v: any) => v.date) : [] })).filter((w: any) => w.visits.length) }
        : {}),
      ...(str(c?.visitsNote, 200) ? { visitsNote: str(c.visitsNote, 200) } : {}),
      ...(c?.regular === false ? { regular: false } : {}),
      ...(c?.first && typeof c.first === "object" && str(c.first.date, 60) ? { first: { date: str(c.first.date, 60), times: str(c.first.times, 60) } } : {}),
    }));
  if (Array.isArray(f.groups))
    out.groups = f.groups.slice(0, 6).map((g: any) => ({
      room: str(g?.room, 60), color: hex(g?.color, "#62527e"), tint: hex(g?.tint, "#f3f0f8"), children: str(g?.children, 200),
      teachers: Array.isArray(g?.teachers) ? g.teachers.slice(0, 12).map((t: any) => ({ name: str(t?.name, 80), role: str(t?.role, 80), photo: photo(t?.photo) })) : [],
    }));
  if (f.fees && typeof f.fees === "object")
    out.fees = {
      children: Array.isArray(f.fees.children)
        ? f.fees.children.slice(0, 6).map((c: any) => ({
            name: str(c?.name, 80), rows: pairs(c?.rows, 14),
            ...(typeof c?.amount === "string" && c.amount.trim() ? { amount: str(c.amount, 40) } : {}),
            ...(Array.isArray(c?.detail) ? { detail: c.detail.slice(0, 6).map((x: any) => str(x, 200)).filter(Boolean) } : {}),
          }))
        : [],
      totals: pairs(f.fees.totals, 8),
      note: str(f.fees.note, 600),
    };
  return out.cards || out.groups || out.fees ? out : null;
}

export function normalizeDesign(raw: unknown): Design {
  const d = raw as any;
  const earlydesk = d?.theme === "earlydesk";
  const blocks: Block[] = [];
  const seen = new Set<string>();
  for (const b of Array.isArray(d?.blocks) ? d.blocks.slice(0, MAX_BLOCKS) : []) {
    let id = typeof b?.id === "string" && /^[\w-]{1,40}$/.test(b.id) ? b.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    switch (b?.type) {
      case "logo":
        blocks.push({ id, type: "logo", width: num(b.width, [...LOGO_WIDTHS, ...EARLYDESK_LOGO_WIDTHS].map((w) => w.value), earlydesk ? 120 : 200), align: pick(b.align, ALIGNS, "center") });
        break;
      case "banner":
        blocks.push({
          id,
          type: "banner",
          art: normArt(b.art),
          tint: pick(typeof b.tint === "string" ? b.tint.toLowerCase() : b.tint, BANNER_TINTS.map((t) => t.value), BANNER_TINTS[0].value),
          kicker: str(b.kicker, 300),
          title: str(b.title, 300),
        });
        break;
      case "heading":
        blocks.push({ id, type: "heading", html: str(b.html, 2000), style: normStyle(b.style, HEADING_STYLE, HEADING_SIZES.map((s) => s.value)), ...normWhen(b.when, earlydesk) });
        break;
      case "text":
        blocks.push({
          id, type: "text", html: str(b.html, 20000), style: normStyle(b.style, TEXT_STYLE, TEXT_SIZES.map((s) => s.value)),
          ...(earlydesk && TEXT_PANELS.includes(b.panel) ? { panel: b.panel as TextPanel } : {}),
          ...(earlydesk && b.list === "ticks" ? { list: "ticks" as const } : {}),
          ...normWhen(b.when, earlydesk),
          ...(earlydesk && b.keep === true ? { keep: true as const } : {}),
        });
        break;
      case "photo":
        blocks.push({ id, type: "photo", photo: normPhoto(b.photo) });
        break;
      case "photos2":
        blocks.push({ id, type: "photos2", left: normPhoto(b.left), right: normPhoto(b.right) });
        break;
      case "photos3":
        blocks.push({ id, type: "photos3", main: normPhoto(b.main), top: normPhoto(b.top), bottom: normPhoto(b.bottom) });
        break;
      case "button":
        blocks.push({ id, type: "button", label: str(b.label, 80) || "Find out more", url: str(b.url, 500), color: colour(b.color, "#a61e22"), align: pick(b.align, ALIGNS, "center"), ...(b.icon === "calendar" ? { icon: "calendar" as const } : {}), ...(earlydesk && b.wide === true ? { wide: true as const } : {}), ...normWhen(b.when, earlydesk) });
        break;
      case "divider":
        blocks.push({ id, type: "divider", color: colour(b.color, "#dddddd"), ...(earlydesk && b.keep === true ? { keep: true as const } : {}), ...normWhen(b.when, earlydesk) });
        break;
      case "spacer":
        blocks.push({ id, type: "spacer", height: num(b.height, SPACER_HEIGHTS.map((h) => h.value), 32) });
        break;
      case "progress":
        blocks.push({
          id,
          type: "progress",
          title: str(b.title, 200),
          value: str(b.value, 200),
          percent: str(b.percent, 40),
          note: str(b.note, 300),
          ...(Array.isArray(b.rows) && b.rows.length ? { rows: b.rows.slice(0, 6).map((r: any) => ({ label: str(r?.label, 60), value: str(r?.value, 120) })) } : {}),
        });
        break;
      case "welcome": {
        const part = pick(b.part, ["cards", "teachers", "fees"] as const, "cards");
        const fill = normWelcomeFill(b.fill);
        blocks.push({ id, type: "welcome", part, ...(fill ? { fill } : {}), ...normWhen(b.when, earlydesk) });
        break;
      }
      case "handbook": {
        const url = handbookHref(b.url);
        blocks.push({
          id,
          type: "handbook",
          title: str(b.title, 120),
          html: str(b.html, 4000),
          label: str(b.label, 80) || HANDBOOK_BLOCK_DEFAULTS.label,
          fallback: str(b.fallback, 4000),
          ...(url ? { url } : {}),
          ...(earlydesk && b.look === "link" ? { look: "link" as const } : {}),
          ...normWhen(b.when, earlydesk),
        });
        break;
      }
      case "hours":
        if (earlydesk)
          blocks.push({
            id,
            type: "hours",
            title: str(b.title, HOURS_LIMITS.title),
            rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, HOURS_LIMITS.rows).map((r: any): HoursRow => ({ when: str(r?.when, HOURS_LIMITS.when), hours: str(r?.hours, HOURS_LIMITS.hours), ...(r?.closed === true ? { closed: true as const } : {}) })),
            note: str(b.note, HOURS_LIMITS.note),
            noteBold: str(b.noteBold, HOURS_LIMITS.note),
            period: str(b.period, HOURS_LIMITS.period),
          });
        break;
      default:
        break;
    }
  }
  // Classic designs come back exactly as before (no theme key), so drafts
  // approved before themes existed keep their approval.
  // photoUse only when it's centre notices (same reason).
  const use = d?.photoUse === "notices" ? { photoUse: "notices" as const } : {};
  // The first visit invitation and its choices (nothing is added to any other design).
  const first = earlydesk && d?.kind === FIRST_VISIT_KIND ? normFirstVisit(d.firstVisit, handbookHref) : null;
  const visit = earlydesk && d?.kind === FIRST_VISIT_KIND ? { kind: FIRST_VISIT_KIND, ...(d.edition === 2 ? { edition: 2 as const } : {}), ...(first ? { firstVisit: first } : {}) } : {};
  if (earlydesk) return { version: 1, background: colour(d?.background, EARLYDESK_BACKGROUND), theme: "earlydesk", blocks, ...use, ...visit };
  return { version: 1, background: colour(d?.background, "#ffffff"), blocks, ...use };
}

/** Every photo in a design, with where it is. */
export type PhotoSlot = "main" | "left" | "right" | "top" | "bottom";

export function photosIn(design: Design): Array<{ blockId: string; side: PhotoSlot; photo: Photo; index: number }> {
  const out: Array<{ blockId: string; side: PhotoSlot; photo: Photo; index: number }> = [];
  for (const b of design.blocks) {
    if (b.type === "photo") out.push({ blockId: b.id, side: "main", photo: b.photo, index: out.length + 1 });
    if (b.type === "photos2") {
      out.push({ blockId: b.id, side: "left", photo: b.left, index: out.length + 1 });
      out.push({ blockId: b.id, side: "right", photo: b.right, index: out.length + 1 });
    }
    if (b.type === "photos3") {
      out.push({ blockId: b.id, side: "main", photo: b.main, index: out.length + 1 });
      out.push({ blockId: b.id, side: "top", photo: b.top, index: out.length + 1 });
      out.push({ blockId: b.id, side: "bottom", photo: b.bottom, index: out.length + 1 });
    }
  }
  return out;
}

/** The photo in a section's spot (or null if the section has no such spot). */
export function photoAt(b: Block, side: PhotoSlot): Photo | null {
  if (b.type === "photo") return side === "main" ? b.photo : null;
  if (b.type === "photos2") return side === "left" || side === "right" ? b[side] : null;
  if (b.type === "photos3") return side === "main" || side === "top" || side === "bottom" ? b[side] : null;
  return null;
}

/** The section with the photo in `side` replaced. */
export function withPhoto(b: Block, side: PhotoSlot, photo: Photo): Block {
  if (b.type === "photo" && side === "main") return { ...b, photo };
  if (b.type === "photos2" && (side === "left" || side === "right")) return { ...b, [side]: photo };
  if (b.type === "photos3" && (side === "main" || side === "top" || side === "bottom")) return { ...b, [side]: photo };
  return b;
}

/** Every photo emptied (keeping the spots). Used when the child changes,
 * so one child's photos never stay in another family's email. */
export function clearPhotos(design: Design): Design {
  return { ...design, blocks: design.blocks.map((b) => photosIn({ ...design, blocks: [b] }).reduce((acc, p) => withPhoto(acc, p.side, emptyPhoto()), b)) };
}

/** For a template: photos of children (or not yet checked) are taken out,
 * leaving empty spots to fill in each email. Photos marked as showing no
 * children (a sign, the playground) stay. */
export function templateSafe(design: Design): { design: Design; removed: number } {
  let removed = 0;
  const blocks = design.blocks.map((b) =>
    photosIn({ ...design, blocks: [b] }).reduce((acc, p) => {
      if (!p.photo.src || p.photo.people.status === "none") return acc;
      removed++;
      return withPhoto(acc, p.side, emptyPhoto());
    }, b)
  );
  return { design: withoutFamily({ ...design, blocks }), removed };
}

/** Simple, stable fingerprint (not security) of what was approved. */
export function contentFingerprint(input: { subject: string; previewText: string; design: Design; recipients: string[] }): string {
  const text = JSON.stringify([input.subject, input.previewText, input.design, input.recipients.map((r) => r.trim().toLowerCase()).sort()]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${text.length.toString(16)}`;
}
