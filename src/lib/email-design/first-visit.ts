// "First visit invitation" (p206): the one-family reply to people who are
// thinking about Beach Kids. This file holds the choices saved with a draft
// (who, how they got in touch, a personal reply, what to include) and turns
// a design plus those choices into the finished sections. Pure and
// client-safe: the editor, Preview, tests, review, sending and scheduling
// all use the same functions, so they can't disagree.
//
// The choices live inside the draft's own design (`firstVisit`), so they are
// covered by approval like every other part of it. They're never kept in a
// template, and they're taken out of the copy that is sent.

import type { Block, Design, When } from "@/lib/email-design/model";
import { escapeHtml } from "@/lib/email-design/sanitize";

export const FIRST_VISIT_KIND = "first_visit" as const;

export type FirstVisitVia = "email" | "phone" | "popped" | "general";
export const FIRST_VISIT_VIA: Array<{ value: FirstVisitVia; label: string }> = [
  { value: "email", label: "Email enquiry" },
  { value: "phone", label: "Phone call" },
  { value: "popped", label: "Popped into the centre" },
  { value: "general", label: "General enquiry" },
];

export type FirstVisitShow = { visit: boolean; enrol: boolean; handbook: boolean; fees: boolean; staff: boolean };
export type FirstVisitOptions = {
  via: FirstVisitVia;
  /** Preferred first names, for this email only. Either can be empty. */
  parent: string;
  child: string;
  /** What was typed, kept even while the standard opening is chosen. */
  reply: string;
  replyOn: boolean;
  show: FirstVisitShow;
  /** The session times and fees note, and that the sender has checked it. */
  fees: string;
  feesChecked: boolean;
  staff: string;
  /** The two links as they were when this draft was last checked. Part of what's approved. */
  links: { enrol: string; handbook: string };
};

export const FIRST_VISIT_LIMITS = { name: 60, reply: 3000, fees: 1500, staff: 80, times: 80, url: 500 } as const;

export function firstVisitDefaults(links: { enrol: string; handbook: string } = { enrol: "", handbook: "" }): FirstVisitOptions {
  return {
    via: "email",
    parent: "",
    child: "",
    reply: "",
    replyOn: false,
    show: { visit: true, enrol: Boolean(links.enrol), handbook: Boolean(links.handbook), fees: false, staff: false },
    fees: "",
    feesChecked: false,
    staff: "",
    links: { ...links },
  };
}

/** The centre's public enrolment form: a full https address, never one of
 * Earlydesk's own (staff) pages, and never with a login in it. */
export function enrolHref(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > FIRST_VISIT_LIMITS.url || !/^https:\/\/[^\s"'<>\\{}]+$/i.test(s)) return "";
  try {
    const u = new URL(s);
    if (u.username || u.password || !u.hostname.includes(".") || /^[\d.:[\]]+$/.test(u.hostname)) return "";
    if (/(^|\.)earlydesk\.nz$/i.test(u.hostname) || /\.(local|localhost|internal|invalid)$/i.test(u.hostname)) return "";
    return s;
  } catch {
    return "";
  }
}

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, max) : "");
const para = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").slice(0, max) : "");

/** Anything read back or sent from the browser goes through here. */
export function normFirstVisit(raw: unknown, handbookHref: (v: unknown) => string): FirstVisitOptions | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, any>;
  const on = (k: keyof FirstVisitShow) => r.show?.[k] === true;
  return {
    via: FIRST_VISIT_VIA.some((v) => v.value === r.via) ? (r.via as FirstVisitVia) : "email",
    parent: line(r.parent, FIRST_VISIT_LIMITS.name),
    child: line(r.child, FIRST_VISIT_LIMITS.name),
    reply: para(r.reply, FIRST_VISIT_LIMITS.reply),
    replyOn: r.replyOn === true,
    show: { visit: on("visit"), enrol: on("enrol"), handbook: on("handbook"), fees: on("fees"), staff: on("staff") },
    fees: para(r.fees, FIRST_VISIT_LIMITS.fees),
    feesChecked: r.feesChecked === true,
    staff: line(r.staff, FIRST_VISIT_LIMITS.staff),
    links: { enrol: enrolHref(r.links?.enrol), handbook: handbookHref(r.links?.handbook) },
  };
}

/** "Sarah Smith" → "Sarah" (a hyphenated or macron name stays whole). */
export const firstNameOf = (full: string | null | undefined) => (full ?? "").trim().split(/\s+/)[0] ?? "";

export const hasOwnReply = (f: FirstVisitOptions) => f.replyOn && f.reply.trim() !== "";
export const handbookShown = (f: FirstVisitOptions) => f.show.handbook && Boolean(f.links.handbook);

/** Which conditional sections are in this email. */
export function firstVisitConditions(f: FirstVisitOptions): Set<When> {
  const below = f.show.visit || f.show.enrol || handbookShown(f) || f.show.fees;
  const opening: When = hasOwnReply(f)
    ? "fv_reply"
    : f.via === "phone"
      ? below ? "fv_phone" : "fv_phone_only"
      : f.via === "popped"
        ? below ? "fv_popped" : "fv_popped_only"
        : f.via === "general" ? "fv_general" : "fv_email";
  const out = new Set<When>([opening, f.via === "popped" ? "fv_met" : "fv_not_met"]);
  if (f.show.visit) out.add("fv_visit");
  if (f.show.enrol) out.add("fv_enrol");
  if (handbookShown(f)) out.add("fv_handbook");
  if (f.show.fees) out.add("fv_fees");
  return out;
}

/** What the phone opening says is below, from what's actually there. */
function topics(f: FirstVisitOptions): string {
  if (f.show.visit && f.show.enrol) return "about visiting Beach Kids and how to enrol";
  if (f.show.visit) return "about visiting Beach Kids";
  if (f.show.enrol) return "about how to enrol at Beach Kids";
  return "about Beach Kids";
}

export const visitWho = (f: FirstVisitOptions) => (f.child.trim() ? `and ${f.child.trim()}` : "at Beach Kids");

/** The {{field}} values. parent_name and child_name are here too, so a field
 * someone adds by hand is this family's name or is flagged as missing, never
 * a sample one. */
export function firstVisitValues(f: FirstVisitOptions): Record<string, string | null> {
  const parent = f.parent.trim();
  const child = f.child.trim();
  return {
    visit_parent: parent || null,
    visit_child: child || "your little one",
    visit_child_start: child || "Your little one",
    // The subject's ending: "We’d love to meet you and Isla!" or "…meet you at Beach Kids!"
    visit_who: visitWho(f),
    visit_topics: topics(f),
    enrol_url: f.links.enrol || null,
    handbook_url: f.show.handbook ? f.links.handbook : "",
    parent_name: parent || null,
    child_name: child || null,
  };
}

/** Typed words as paragraphs: a blank line starts a new one, a single line
 * break stays a line break. Escaped, so nothing typed can be markup. */
export function typedToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/^\n+|\s+$/g, ""))
    .filter((p) => p.trim())
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** The sections this family gets: conditions applied, their reply and the
 * fees note put in, and the staff name added or left out with its line.
 * Names and links are still fields (fillDesign fills them). The saved
 * choices are taken out, so they never travel with the finished email. */
export function resolveFirstVisit(design: Design, f: FirstVisitOptions): Design {
  const on = firstVisitConditions(f);
  const staff = f.show.staff ? f.staff.trim() : "";
  const blocks: Block[] = [];
  for (const b of design.blocks) {
    if ("when" in b && b.when) {
      if (!on.has(b.when)) continue;
      const { when: _w, ...rest } = b;
      blocks.push(put(rest as Block));
    } else blocks.push(put(b));
  }
  function put(b: Block): Block {
    if (b.type !== "text") return b;
    let html = b.html;
    const typed = (field: string, text: string) => {
      const token = `{{${field}}}`;
      if (!html.includes(token)) return;
      const value = typedToHtml(text);
      html = html.split(`<p>${token}</p>`).join(value).split(token).join(value);
    };
    typed("personal_reply", hasOwnReply(f) ? f.reply : "");
    typed("visit_fees", f.fees);
    html = html.replace(/\{\{visit_staff\}\}(<br\s*\/?>)?/g, (_m, br?: string) => (staff ? `${escapeHtml(staff)}${br ?? ""}` : ""));
    return html === b.html ? b : { ...b, html };
  }
  const { firstVisit: _f, ...rest } = design;
  return { ...rest, blocks };
}

/** An unsent invitation's subject in a list: the family's own words, not the field. */
export const readableVisitSubject = (subject: string, design: unknown) => {
  if (!subject.includes("{{visit_who}}")) return subject;
  const f = normFirstVisit((design as { firstVisit?: unknown } | null)?.firstVisit, () => "");
  return subject.split("{{visit_who}}").join(f ? visitWho(f) : "and [Child's first name]");
};

// The visit times are the all-bold line in the "visit" panel. The box in the
// panel and the words in the email are the same thing, so they can't differ.
const TIMES_LINE = /<p>\s*<strong>((?:(?!<\/p>|<\/strong>)[\s\S])*)<\/strong>\s*<\/p>/;
const isTimes = (b: Block): b is Extract<Block, { type: "text" }> => b.type === "text" && b.panel === "visit" && TIMES_LINE.test(b.html);
/** The times in this email, or null when the bold line has been taken out. */
export function visitTimes(design: Design): string | null {
  const b = design.blocks.find(isTimes);
  if (!b || b.type !== "text") return null;
  const t = (b.html.match(TIMES_LINE)?.[1] ?? "").replace(/<br\s*\/?>/g, " ").replace(/<[^>]*>/g, "");
  return t.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}
/** This email with other times. Nothing else in it changes. */
export function withVisitTimes(design: Design, times: string): Design {
  const i = design.blocks.findIndex(isTimes);
  const text = line(times, FIRST_VISIT_LIMITS.times);
  if (i < 0 || !text.trim()) return design;
  return { ...design, blocks: design.blocks.map((b, j) => (j === i && b.type === "text" ? { ...b, html: b.html.replace(TIMES_LINE, () => `<p><strong>${escapeHtml(text)}</strong></p>`) } : b)) };
}

/** Which sections of a draft are showing (the editor hides the others). */
export function firstVisitVisible(design: Design): (b: Block) => boolean {
  if (!design.firstVisit) return () => true;
  const on = firstVisitConditions(design.firstVisit);
  return (b) => !("when" in b && b.when) || on.has(b.when);
}

const FIELD_LIKE = /\{\{|\}\}|\[\[|\]\]/;

/** What stops this email being approved, sent or scheduled. */
export function firstVisitProblems(f: FirstVisitOptions): string[] {
  const out: string[] = [];
  if (f.show.enrol && !f.links.enrol) out.push("Online enrolment is on, but no enrolment form link is saved. Add the link, or switch Online enrolment off.");
  if (f.show.fees && !f.fees.trim()) out.push("Session times and fees is on, but there's nothing in it. Add your note, or switch it off.");
  else if (f.show.fees && !f.feesChecked) out.push("Tick that you've checked the session times and fees are right, or switch that section off.");
  if (f.show.staff && !f.staff.trim()) out.push("Choose the staff name to include, or switch it off.");
  if ([f.parent, f.child, f.reply, f.fees].some((t) => FIELD_LIKE.test(t))) out.push("Take the {{ }} or [[ ]] marks out of the names, reply or fees note.");
  return out;
}

/** The made-up family shown when someone previews the template itself. */
export const FIRST_VISIT_SAMPLE: FirstVisitOptions = {
  ...firstVisitDefaults({ enrol: "https://example.org/enrol", handbook: "https://www.earlydesk.nz/handbook/beach-kids" }),
  parent: "Sarah",
  child: "Isla",
};
