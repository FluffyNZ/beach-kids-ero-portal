// The whānau handbook's content: its shape, and the one function that
// decides what may leave the server.
//
// `cleanHandbook` rebuilds the content from scratch, field by field. Anything
// it doesn't recognise is dropped, so a stray note or an unknown key in the
// stored copy can never reach the public page. Links must be https, pictures
// must be files shipped with the site (/handbook-assets/…), and phone links
// are worked out here from the number rather than trusted.
//
// Pure and client-safe: the public page and (later) the Settings editor both
// use it.

export const HANDBOOK_ASSETS = "/handbook-assets/";
export const HANDBOOK_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

export const HANDBOOK_ICONS = ["sun", "bag", "clock", "home", "heart", "medical", "card", "book", "phone", "mail", "pin", "lunch", "text"] as const;
const TONES = ["apricot", "mint", "soft"] as const;
const FEATURES = ["apricot", "mint"] as const;
const ACTIONS = ["call", "text", "email", "directions"] as const;

export type HandbookBlock =
  | { type: "lead"; text: string }
  | { type: "text"; text: string }
  | { type: "note"; tone: string; icon?: string; title: string; text: string }
  | { type: "details"; summary: string; text?: string; items?: string[]; after?: string; ordered?: boolean }
  | { type: "contact"; actions: string[] }
  | { type: "checklist"; title: string; items: string[] }
  | { type: "rooms"; rooms: { name: string; who?: string; text: string; photo: string | null }[] }
  | { type: "links"; title: string; links: { label: string; text: string; href: string }[] }
  | { type: "directory"; summary: string; rows: { label: string; text: string }[] }
  /** A short list that's always open: opening hours, phone numbers, an office address. */
  | { type: "facts"; title: string; rows: { label: string; text: string }[] };

export type HandbookTopic = { id: string; title: string; icon: string; feature?: string; blocks: HandbookBlock[] };

export type HandbookContent = {
  updated: string;
  centre: { slug: string; name: string; phone: string; phoneHref: string; text: string; textHref: string; email: string; address: string; mapsUrl: string; logo: string };
  home: { eyebrow: string; title: string; lead: string; heroImage: string | null; listTitle: string };
  topics: HandbookTopic[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A plain string, trimmed and capped; control characters removed. */
function str(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (allowed as readonly string[]).includes(v as string) ? (v as T) : null;
const strings = (v: unknown, max: number, each: number) => arr(v).map((x) => str(x, each)).filter(Boolean).slice(0, max);

/** Only https links to another site. */
export function httpsLink(v: unknown): string {
  const s = str(v, 500);
  if (!/^https:\/\/[^\s"'<>\\]+$/i.test(s)) return "";
  try { return new URL(s).protocol === "https:" ? s : ""; } catch { return ""; }
}
/** Only a picture shipped with the site. */
export function assetImage(v: unknown): string | null {
  const s = str(v, 200);
  return /^\/handbook-assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/.test(s) && !s.includes("..") ? s : null;
}
/** tel: / sms: links for a New Zealand number, or "" when it isn't one. */
function nzNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^0\d{7,10}$/.test(digits)) return `+64${digits.slice(1)}`;
  if (/^64\d{7,10}$/.test(digits)) return `+${digits}`;
  return "";
}
const emailOk = (s: string) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s) ? s : "";

function cleanBlock(raw: unknown): HandbookBlock | null {
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case "lead": { const text = str(raw.text, 600); return text ? { type: "lead", text } : null; }
    case "text": { const text = str(raw.text, 3000); return text ? { type: "text", text } : null; }
    case "note": {
      const title = str(raw.title, 120), text = str(raw.text, 2000);
      if (!title && !text) return null;
      const icon = pick(raw.icon, HANDBOOK_ICONS);
      return { type: "note", tone: pick(raw.tone, TONES) ?? "soft", ...(icon ? { icon } : {}), title, text };
    }
    case "details": {
      const summary = str(raw.summary, 160);
      if (!summary) return null;
      const text = str(raw.text, 3000), after = str(raw.after, 2000), items = strings(raw.items, 20, 600);
      if (!text && !after && !items.length) return null;
      return { type: "details", summary, ...(text ? { text } : {}), ...(items.length ? { items } : {}), ...(after ? { after } : {}), ...(raw.ordered === true ? { ordered: true } : {}) };
    }
    case "contact": {
      const actions = arr(raw.actions).map((a) => pick(a, ACTIONS)).filter((a): a is (typeof ACTIONS)[number] => !!a).slice(0, 4);
      return actions.length ? { type: "contact", actions } : null;
    }
    case "checklist": {
      const items = Array.from(new Set(strings(raw.items, 30, 120)));
      return items.length ? { type: "checklist", title: str(raw.title, 120) || "Checklist", items } : null;
    }
    case "rooms": {
      const rooms = arr(raw.rooms).filter(isObj).map((r) => ({ name: str(r.name, 80), ...(str(r.who, 120) ? { who: str(r.who, 120) } : {}), text: str(r.text, 600), photo: assetImage(r.photo) })).filter((r) => r.name).slice(0, 8);
      return rooms.length ? { type: "rooms", rooms } : null;
    }
    case "links": {
      const links = arr(raw.links).filter(isObj).map((l) => ({ label: str(l.label, 120), text: str(l.text, 400), href: httpsLink(l.href) })).filter((l) => l.label && l.href).slice(0, 12);
      return links.length ? { type: "links", title: str(raw.title, 120), links } : null;
    }
    case "directory": {
      const rows = arr(raw.rows).filter(isObj).map((r) => ({ label: str(r.label, 120), text: str(r.text, 1200) })).filter((r) => r.label && r.text).slice(0, 20);
      const summary = str(raw.summary, 160);
      return rows.length && summary ? { type: "directory", summary, rows } : null;
    }
    case "facts": {
      const rows = arr(raw.rows).filter(isObj).map((r) => ({ label: str(r.label, 120), text: str(r.text, 600) })).filter((r) => r.label && r.text).slice(0, 16);
      return rows.length ? { type: "facts", title: str(raw.title, 120), rows } : null;
    }
  }
  return null;
}

/** The New Zealand calendar day of a timestamp, as YYYY-MM-DD ("" if unreadable). */
function nzDay(iso: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); } catch { return ""; }
}

/** The content that may be shown publicly, or null when what's stored isn't
 * a usable handbook (the page then shows nothing rather than half of one). */
export function cleanHandbook(raw: unknown, publishedAt: string | null, slug: string): HandbookContent | null {
  if (!isObj(raw) || !isObj(raw.centre) || !isObj(raw.home)) return null;
  const c = raw.centre, h = raw.home;
  const name = str(c.name, 120), phone = str(c.phone, 40), text = str(c.text, 40);
  const call = nzNumber(phone), sms = nzNumber(text);
  const seen = new Set<string>();
  const topics: HandbookTopic[] = [];
  for (const t of arr(raw.topics).filter(isObj).slice(0, 24)) {
    const id = str(t.id, 60);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id === "home" || id === "content" || seen.has(id)) continue;
    const title = str(t.title, 120);
    const blocks = arr(t.blocks).slice(0, 40).map(cleanBlock).filter((b): b is HandbookBlock => !!b);
    if (!title || !blocks.length) continue;
    seen.add(id);
    const feature = pick(t.feature, FEATURES);
    topics.push({ id, title, icon: pick(t.icon, HANDBOOK_ICONS) ?? "book", ...(feature ? { feature } : {}), blocks });
  }
  const title = str(h.title, 120);
  // A handbook with no name, no way to ring, no greeting or no topics isn't shown.
  if (!name || !call || !title || !topics.length) return null;
  const day = nzDay(publishedAt);
  return {
    updated: day,
    centre: {
      slug: HANDBOOK_SLUG.test(slug) ? slug : "handbook",
      name, phone, phoneHref: `tel:${call}`,
      text: sms ? text : "", textHref: sms ? `sms:${sms}` : "",
      email: emailOk(str(c.email, 200)), address: str(c.address, 200), mapsUrl: httpsLink(c.mapsUrl),
      logo: assetImage(c.logo) ?? `${HANDBOOK_ASSETS}beach-kids-logo.png`,
    },
    home: { eyebrow: str(h.eyebrow, 80), title, lead: str(h.lead, 300), heroImage: assetImage(h.heroImage), listTitle: str(h.listTitle, 80) || "Good to know" },
    topics,
  };
}
