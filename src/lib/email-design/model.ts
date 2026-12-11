// Design emails: the layout is a list of sections ("blocks") saved as JSON
// with the draft (email_messages.design) or template (email_templates.design).
// Client-safe and pure. Anything read back from the database or sent from
// the browser goes through normalizeDesign() before it's used, so a damaged
// or hand-edited design can never break the editor or the sent email.

export const DESIGN_VERSION = 1;

export type Align = "left" | "center" | "right";

export const FONTS = [
  { key: "arial", label: "Arial", stack: "Arial, Helvetica, sans-serif" },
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
  { value: 24, label: "Medium heading" },
  { value: 30, label: "Large heading" },
] as const;

/** Beach Kids colours (from the logo) plus readable neutrals. */
export const COLOURS = [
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
};

export type Block =
  | { id: string; type: "logo"; width: number; align: Align }
  | { id: string; type: "heading"; html: string; style: TextStyle }
  | { id: string; type: "text"; html: string; style: TextStyle }
  | { id: string; type: "photo"; photo: Photo }
  | { id: string; type: "photos2"; left: Photo; right: Photo }
  | { id: string; type: "button"; label: string; url: string; color: string; align: Align }
  | { id: string; type: "divider"; color: string }
  | { id: string; type: "spacer"; height: number };

export type BlockType = Block["type"];

export type Design = { version: 1; background: string; blocks: Block[] };

/** The sections someone can add from "+ Add section". */
export const ADDABLE: Array<{ type: BlockType; label: string; hint: string }> = [
  { type: "heading", label: "Heading", hint: "A title for a section" },
  { type: "text", label: "Paragraph", hint: "Text, with bullet points or numbered lists" },
  { type: "photo", label: "Photo", hint: "One photo, full width" },
  { type: "photos2", label: "Two photos", hint: "Side by side (stacked on phones)" },
  { type: "button", label: "Button or link", hint: "A button that opens a web page" },
  { type: "divider", label: "Divider", hint: "A thin line between sections" },
  { type: "spacer", label: "Spacer", hint: "Extra space" },
  { type: "logo", label: "Beach Kids logo", hint: "The logo, centred" },
];

export const BLOCK_LABEL: Record<BlockType, string> = {
  logo: "Logo",
  heading: "Heading",
  text: "Paragraph",
  photo: "Photo",
  photos2: "Two photos",
  button: "Button",
  divider: "Divider",
  spacer: "Spacer",
};

let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `b${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

export const HEADING_STYLE: TextStyle = { font: "arial_black", size: 30, color: "#111111", align: "center" };
export const TEXT_STYLE: TextStyle = { font: "arial", size: 16, color: "#4a5866", align: "left" };

export function emptyPhoto(): Photo {
  return { src: null, path: null, alt: "", caption: "", width: null, height: null, people: { status: "unknown" } };
}

export function newBlock(type: BlockType): Block {
  const id = newId();
  switch (type) {
    case "logo":
      return { id, type, width: 200, align: "center" };
    case "heading":
      return { id, type, html: "New heading", style: { ...HEADING_STYLE, size: 24 } };
    case "text":
      return { id, type, html: "<p>Write something here.</p>", style: { ...TEXT_STYLE } };
    case "photo":
      return { id, type, photo: emptyPhoto() };
    case "photos2":
      return { id, type, left: emptyPhoto(), right: emptyPhoto() };
    case "button":
      return { id, type, label: "Find out more", url: "https://", color: "#a61e22", align: "center" };
    case "divider":
      return { id, type, color: "#dddddd" };
    case "spacer":
      return { id, type, height: 32 };
  }
}

/** A copy with fresh ids (duplicating a section, or starting from a template). */
export function cloneBlock(b: Block): Block {
  return { ...(JSON.parse(JSON.stringify(b)) as Block), id: newId() };
}
export function cloneDesign(d: Design): Design {
  return { ...d, blocks: d.blocks.map(cloneBlock) };
}

export function emptyDesign(): Design {
  return { version: 1, background: "#ffffff", blocks: [newBlock("logo"), { ...newBlock("heading"), html: "Kia ora whānau" } as Block, newBlock("text")] };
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

const MAX_BLOCKS = 80;

export function normalizeDesign(raw: unknown): Design {
  const d = raw as any;
  const blocks: Block[] = [];
  const seen = new Set<string>();
  for (const b of Array.isArray(d?.blocks) ? d.blocks.slice(0, MAX_BLOCKS) : []) {
    let id = typeof b?.id === "string" && /^[\w-]{1,40}$/.test(b.id) ? b.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    switch (b?.type) {
      case "logo":
        blocks.push({ id, type: "logo", width: num(b.width, LOGO_WIDTHS.map((w) => w.value), 200), align: pick(b.align, ALIGNS, "center") });
        break;
      case "heading":
        blocks.push({ id, type: "heading", html: str(b.html, 2000), style: normStyle(b.style, HEADING_STYLE, HEADING_SIZES.map((s) => s.value)) });
        break;
      case "text":
        blocks.push({ id, type: "text", html: str(b.html, 20000), style: normStyle(b.style, TEXT_STYLE, TEXT_SIZES.map((s) => s.value)) });
        break;
      case "photo":
        blocks.push({ id, type: "photo", photo: normPhoto(b.photo) });
        break;
      case "photos2":
        blocks.push({ id, type: "photos2", left: normPhoto(b.left), right: normPhoto(b.right) });
        break;
      case "button":
        blocks.push({ id, type: "button", label: str(b.label, 80) || "Find out more", url: str(b.url, 500), color: colour(b.color, "#a61e22"), align: pick(b.align, ALIGNS, "center") });
        break;
      case "divider":
        blocks.push({ id, type: "divider", color: colour(b.color, "#dddddd") });
        break;
      case "spacer":
        blocks.push({ id, type: "spacer", height: num(b.height, SPACER_HEIGHTS.map((h) => h.value), 32) });
        break;
      default:
        break;
    }
  }
  return { version: 1, background: colour(d?.background, "#ffffff"), blocks };
}

/** Every photo in a design, with where it is. */
export function photosIn(design: Design): Array<{ blockId: string; side: "main" | "left" | "right"; photo: Photo; index: number }> {
  const out: Array<{ blockId: string; side: "main" | "left" | "right"; photo: Photo; index: number }> = [];
  for (const b of design.blocks) {
    if (b.type === "photo") out.push({ blockId: b.id, side: "main", photo: b.photo, index: out.length + 1 });
    if (b.type === "photos2") {
      out.push({ blockId: b.id, side: "left", photo: b.left, index: out.length + 1 });
      out.push({ blockId: b.id, side: "right", photo: b.right, index: out.length + 1 });
    }
  }
  return out;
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
