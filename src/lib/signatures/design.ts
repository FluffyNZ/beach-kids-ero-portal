// Email signatures (0136): what a signature holds, how its values are filled
// in from staff and centre details, and how it's drawn as email HTML and as
// plain text. Pure: the Settings preview and the Business Inbox use exactly
// the same code, so the preview is what's sent.
//
// Built for email apps, not browsers: one small layout table, inline styles
// only, the logo at a fixed size with alt text, nothing wider than 480px.
// Gmail, Outlook (Windows and Mac), Apple Mail and phone apps all draw it
// the same way; with images off the alt text "Beach Kids Waihi" shows.

import { BRAND, DEFAULT_ASSET_BASE, FONT_STACK, assetBaseOf, esc, telHref } from "@/lib/email/brand";

export type SignatureScope = "centre" | "staff" | "mailbox";
export type SignatureUse = "all" | "new" | "replies";

export const FIELD_KEYS = ["signOff", "name", "position", "centreName", "logo", "mobile", "phone", "email", "website", "address", "social", "earlydesk"] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export const FIELD_LABEL: Record<FieldKey, string> = {
  signOff: "Sign-off greeting",
  name: "Full name",
  position: "Position",
  centreName: "Centre name",
  logo: "Centre logo",
  mobile: "Mobile",
  phone: "Centre phone",
  email: "Email address",
  website: "Website",
  address: "Physical address",
  social: "Social media links",
  earlydesk: "Sent with Earlydesk",
};

export type SocialLink = { label: string; url: string };
/** One field: shown or not, and the typed value when it overrides the profile (null: follow the profile). */
export type FieldSetting = { on: boolean; value?: string | null };
export type SignatureFields = Partial<Record<Exclude<FieldKey, "social">, FieldSetting>> & {
  social?: { on: boolean; links?: SocialLink[] | null };
};

export type SignatureDesign = {
  id: string;
  scope: SignatureScope;
  staffId: string | null;
  mailbox: string | null;
  useFor: SignatureUse;
  fields: SignatureFields;
  othersMayUse: boolean;
  version: number;
  updatedAt: string | null;
};

/** The centre's details, from Settings → Invoices and payments, plus the centre signature's website and links. */
export type CentreProfile = { centreName: string; phone: string | null; email: string | null; address: string | null };
export type StaffProfile = { id: string; name: string; role: string | null; mobile: string | null; email: string | null };

export type ProfileValues = Partial<Record<Exclude<FieldKey, "social" | "logo" | "earlydesk">, string | null>> & { social?: SocialLink[] };

export type ResolvedSignature = {
  signOff: string | null;
  name: string | null;
  position: string | null;
  centreName: string | null;
  logo: boolean;
  mobile: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  social: SocialLink[];
  earlydesk: boolean;
};

export const LIMITS = { text: 160, address: 240, links: 6 } as const;
export const DEFAULT_SIGN_OFF = "Ngā mihi nui,";
export const CENTRE_TEAM_NAME = "The Beach Kids team";

/** Which fields are on when a signature is first made. A personal mobile starts off: it's only shared when someone turns it on. */
export function defaultFields(scope: SignatureScope): SignatureFields {
  const on = (v: boolean): FieldSetting => ({ on: v });
  return {
    signOff: on(true),
    name: on(true),
    position: on(scope === "staff"),
    centreName: on(true),
    logo: on(true),
    mobile: on(false),
    phone: on(true),
    email: on(true),
    website: on(true),
    address: on(true),
    social: { on: true, links: null },
    earlydesk: on(false),
  };
}

const clean = (v: unknown, max: number = LIMITS.text): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
};

/** A web address made safe to link: http(s) only, https added when missing. Null if it isn't one. */
export function safeUrl(v: unknown): string | null {
  const t = clean(v, 300);
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : /^[a-z][a-z0-9+.-]*:/i.test(t) ? null : `https://${t}`;
  if (!withScheme) return null;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") || /\s/.test(withScheme)) return null;
    const full = u.toString();
    return u.pathname === "/" && !u.search && !u.hash && !withScheme.endsWith("/") ? full.replace(/\/$/, "") : full;
  } catch {
    return null;
  }
}

export const isEmail = (v: string | null | undefined) => Boolean(v && /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]+$/.test(v));

/** Cleans what the designer sends: unknown keys dropped, text trimmed and capped, links checked. */
export function normaliseFields(raw: unknown, scope: SignatureScope): SignatureFields {
  const base = defaultFields(scope);
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const out: SignatureFields = {};
  for (const k of FIELD_KEYS) {
    if (k === "social") {
      const s = r.social && typeof r.social === "object" ? r.social : {};
      const links = Array.isArray(s.links)
        ? (s.links as unknown[])
            .map((l: any) => ({ label: clean(l?.label, 40) ?? "", url: safeUrl(l?.url) ?? "" }))
            .filter((l) => l.label && l.url)
            .slice(0, LIMITS.links)
        : null;
      out.social = { on: typeof s.on === "boolean" ? s.on : Boolean(base.social?.on), links };
      continue;
    }
    const f = r[k] && typeof r[k] === "object" ? r[k] : {};
    const value = f.value === null || f.value === undefined ? null : clean(f.value, k === "address" ? LIMITS.address : LIMITS.text);
    out[k] = { on: typeof f.on === "boolean" ? f.on : Boolean((base[k] as FieldSetting | undefined)?.on), ...(value !== null ? { value } : {}) };
  }
  return out;
}

/** What each field shows when it hasn't been typed over. `from` is the address the email is sent from. */
export function profileValues(o: {
  scope: SignatureScope;
  staff?: StaffProfile | null;
  centre: CentreProfile;
  /** The centre signature to take shared details from; others listed after it fill any detail it doesn't have. */
  centreDesign?: SignatureDesign | null;
  otherCentreDesigns?: SignatureDesign[];
  from?: string | null;
  aiSignOff?: string | null;
}): ProfileValues {
  const sources = [o.centreDesign, ...(o.otherCentreDesigns ?? [])].filter((d): d is SignatureDesign => Boolean(d));
  const centreTyped = (k: Exclude<FieldKey, "social">) => {
    for (const d of sources) {
      const v = clean((d.fields[k] as FieldSetting | undefined)?.value);
      if (v) return v;
    }
    return null;
  };
  const centreLinks = sources.map((d) => d.fields.social?.links).find((l) => l && l.length) ?? [];
  const aiLines = (o.aiSignOff ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const greeting = aiLines[0] && /[,!.]$/.test(aiLines[0]) ? aiLines[0] : null;
  const shared = {
    signOff: (o.scope !== "centre" ? centreTyped("signOff") : null) ?? greeting ?? DEFAULT_SIGN_OFF,
    centreName: (o.scope !== "centre" ? centreTyped("centreName") : null) ?? clean(o.centre.centreName),
    phone: (o.scope !== "centre" ? centreTyped("phone") : null) ?? clean(o.centre.phone),
    email: clean(o.from) ?? (o.scope === "staff" ? clean(o.staff?.email) : null) ?? clean(o.centre.email),
    website: centreTyped("website"),
    address: (o.scope !== "centre" ? centreTyped("address") : null) ?? clean(o.centre.address, LIMITS.address),
    social: (o.scope !== "centre" ? centreLinks : []) as SocialLink[],
  };
  if (o.scope === "staff") {
    return { ...shared, name: clean(o.staff?.name), position: clean(o.staff?.role), mobile: clean(o.staff?.mobile) };
  }
  const teamName = o.scope === "mailbox" ? centreTyped("name") ?? (aiLines[1] ? clean(aiLines[1]) : null) ?? CENTRE_TEAM_NAME : (aiLines[1] ? clean(aiLines[1]) : null) ?? CENTRE_TEAM_NAME;
  return { ...shared, name: teamName, position: null, mobile: null };
}

/** The values to draw: each field that's on, its typed value or else the profile's. Empty fields are left out. */
export function resolveSignature(fields: SignatureFields, profile: ProfileValues): ResolvedSignature {
  const pick = (k: Exclude<FieldKey, "social" | "logo" | "earlydesk">): string | null => {
    const f = fields[k];
    if (!f?.on) return null;
    return clean(f.value, k === "address" ? LIMITS.address : LIMITS.text) ?? clean(profile[k], k === "address" ? LIMITS.address : LIMITS.text);
  };
  const email = pick("email");
  const website = pick("website");
  const socialOn = Boolean(fields.social?.on);
  const links = (fields.social?.links && fields.social.links.length ? fields.social.links : profile.social ?? [])
    .map((l) => ({ label: clean(l.label, 40) ?? "", url: safeUrl(l.url) ?? "" }))
    .filter((l) => l.label && l.url)
    .slice(0, LIMITS.links);
  return {
    signOff: pick("signOff"),
    name: pick("name"),
    position: pick("position"),
    centreName: pick("centreName"),
    logo: Boolean(fields.logo?.on),
    mobile: pick("mobile"),
    phone: pick("phone"),
    email: isEmail(email) ? email : null,
    website: website && safeUrl(website) ? website : null,
    address: pick("address"),
    social: socialOn ? links : [],
    earlydesk: Boolean(fields.earlydesk?.on),
  };
}

/** True when nothing would be drawn. */
export function isEmptySignature(s: ResolvedSignature): boolean {
  return !s.signOff && !s.name && !s.position && !s.centreName && !s.logo && !s.mobile && !s.phone && !s.email && !s.website && !s.address && s.social.length === 0 && !s.earlydesk;
}

const displayUrl = (url: string) => url.replace(/^https?:\/\//i, "").replace(/^www\./i, "www.").replace(/\/$/, "");
const telLink = (phone: string) => (/^\+/.test(phone.trim()) ? `tel:${phone.replace(/[^\d+]/g, "")}` : telHref(phone));

const F = `font-family:${FONT_STACK};`;
const LOGO_PX = 72;

/**
 * The signature as email HTML: a sign-off line, then the logo beside the
 * name, role and contact lines. `assetBase` is where the logo is served
 * from (the live site for sent emails; the same file locally for previews).
 */
export function signatureHtml(s: ResolvedSignature, opts: { assetBase?: string | null } = {}): string {
  if (isEmptySignature(s)) return "";
  const base = assetBaseOf(opts.assetBase ?? DEFAULT_ASSET_BASE);
  const text = (css: string, html: string) => `<p style="margin:0;${F}${css}">${html}</p>`;
  const sep = `<span style="color:${BRAND.line};"> | </span>`;
  // Each item stays whole on a narrow phone screen; only the gaps between them wrap.
  const a = (href: string, label: string) => `<a href="${esc(href)}" style="color:${BRAND.lilacInk};text-decoration:none;white-space:nowrap;">${esc(label)}</a>`;
  const lines: string[] = [];
  if (s.name) lines.push(text(`font-size:15px;line-height:21px;font-weight:bold;color:${BRAND.charcoal};`, esc(s.name)));
  const role = [s.position, s.centreName].filter(Boolean).map((v) => esc(v as string)).join(", ");
  if (role) lines.push(text(`font-size:13px;line-height:19px;color:${BRAND.muted};`, role));
  const phones = [s.mobile ? `<span style="white-space:nowrap;"><span style="color:${BRAND.muted};">M</span>&nbsp;${a(telLink(s.mobile), s.mobile)}</span>` : null, s.phone ? `<span style="white-space:nowrap;"><span style="color:${BRAND.muted};">P</span>&nbsp;${a(telLink(s.phone), s.phone)}</span>` : null].filter(Boolean);
  const web = [s.email ? a(`mailto:${s.email}`, s.email) : null, s.website ? a(safeUrl(s.website)!, displayUrl(s.website)) : null].filter(Boolean);
  const contact = [phones.join(sep), web.join(sep)].filter(Boolean);
  if (contact.length) lines.push(text(`font-size:13px;line-height:19px;color:${BRAND.charcoal};padding-top:6px;`, contact.join("<br>")));
  if (s.address) lines.push(text(`font-size:13px;line-height:19px;color:${BRAND.muted};`, esc(s.address)));
  if (s.social.length) lines.push(text(`font-size:13px;line-height:19px;padding-top:4px;`, s.social.map((l) => `<a href="${esc(l.url)}" style="color:${BRAND.lilacInk};text-decoration:none;font-weight:bold;">${esc(l.label)}</a>`).join(sep)));
  const details = lines.join("");
  const logo = s.logo
    ? `<td valign="top" width="${LOGO_PX}" style="width:${LOGO_PX}px;padding:0 14px 0 0;"><img src="${esc(base)}/beach-kids.png" width="${LOGO_PX}" height="${LOGO_PX}" alt="${esc(s.centreName ?? "Beach Kids Waihi")}" style="display:block;width:${LOGO_PX}px;height:${LOGO_PX}px;border:0;outline:none;${F}font-size:12px;color:${BRAND.charcoal};"></td>`
    : "";
  const body = details
    ? `<td valign="top" style="${logo ? `border-left:2px solid ${BRAND.lilacSoft};padding:0 0 0 14px;` : "padding:0;"}">${details}</td>`
    : "";
  const block = logo || body ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-spacing:0;max-width:480px;"><tr>${logo}${body}</tr></table>` : "";
  const signOff = s.signOff ? text(`font-size:15px;line-height:22px;color:${BRAND.charcoal};padding:0 0 12px;`, esc(s.signOff)) : "";
  const brand = s.earlydesk
    ? text(`font-size:11px;line-height:16px;color:${BRAND.muted};padding-top:10px;`, `Sent with&nbsp;<img alt="Earlydesk" width="60" height="12" src="${esc(base)}/earlydesk.png" style="width:60px;height:12px;border:0;vertical-align:middle;display:inline-block;">`)
    : "";
  return `<div class="earlydesk-signature" style="margin:0;padding:16px 0 0;${F}">${signOff}${block}${brand}</div>`;
}

/** The same signature as plain text, for email apps that don't show HTML. */
export function signatureText(s: ResolvedSignature): string {
  if (isEmptySignature(s)) return "";
  const out: string[] = [];
  if (s.signOff) out.push(s.signOff, "");
  if (s.name) out.push(s.name);
  const role = [s.position, s.centreName].filter(Boolean).join(", ");
  if (role) out.push(role);
  const phones = [s.mobile ? `M ${s.mobile}` : null, s.phone ? `P ${s.phone}` : null].filter(Boolean).join(" | ");
  if (phones) out.push(phones);
  const web = [s.email, s.website ? displayUrl(s.website) : null].filter(Boolean).join(" | ");
  if (web) out.push(web);
  if (s.address) out.push(s.address);
  if (s.social.length) out.push(s.social.map((l) => `${l.label}: ${l.url}`).join(" | "));
  if (s.earlydesk) out.push("Sent with Earlydesk");
  return out.join("\n");
}

/**
 * The old AI sign-off (one box: greeting, name, role…) split into designer
 * fields, for the "Import my old sign-off" button. Nothing is saved until
 * the person presses Save.
 */
export function fromOldSignOff(text: string): Partial<Record<"signOff" | "name" | "position", string>> {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const out: Partial<Record<"signOff" | "name" | "position", string>> = {};
  let i = 0;
  if (lines[0] && /[,!.]$/.test(lines[0]) && lines[0].split(/\s+/).length <= 5) out.signOff = lines[i++];
  if (lines[i]) out.name = lines[i++];
  if (lines[i]) out.position = lines[i++];
  return out;
}

/** Signature kinds for the composer and Settings. */
export function signatureTitle(d: Pick<SignatureDesign, "scope" | "mailbox" | "useFor">, staffName?: string | null): string {
  const who = d.scope === "centre" ? "Centre signature" : d.scope === "mailbox" ? `${d.mailbox} default` : `${staffName ?? "Staff"}'s signature`;
  return d.useFor === "all" ? who : `${who} (${d.useFor === "new" ? "new emails" : "replies and forwards"})`;
}

/** The version of a signature to use: the one made for this kind of email, else the "all" one. */
export function versionFor<T extends Pick<SignatureDesign, "useFor">>(set: T[], kind: "new" | "replies"): T | null {
  return set.find((d) => d.useFor === kind) ?? set.find((d) => d.useFor === "all") ?? null;
}
