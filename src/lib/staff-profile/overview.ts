// The staff profile Overview (redesign stage 1): what needs attention, this
// week's roster, usual availability and what's coming up. Pure, so it can be
// unit tested; the page gathers the records and passes them in. Nothing here
// changes a business rule: missing documents come from the shared required-
// documents calculation, expiry windows from the existing 90-day rule, the
// safety recheck from the safety checking status, and hours from the same
// start-to-finish sum the profile has always used.

import { daysBetween } from "@/lib/registration/rules";
import { AVAILABILITY_WEEKDAYS, clockTime, isFortnightly, patternDay, type Weekday } from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

/** Where an action goes: a profile section (and optionally a place in it), or the Edit profile drawer. */
/** `open` asks a section card to open its editor on arrival (Employment details). */
export type AttentionTarget = { kind: "tab"; tab: string; anchor?: string; open?: "role" | "contact" | "emergency" | "availability" } | { kind: "edit" } | { kind: "link"; href: string };

export type AttentionIcon = "document" | "clock" | "shield" | "person" | "check" | "info";

export type AttentionItem = {
  key: string;
  icon: AttentionIcon;
  tone: "action" | "attention" | "neutral";
  title: string;
  detail: string;
  action: { label: string; target: AttentionTarget };
  /** Lower comes first. */
  order: number;
};

export type AttentionInput = {
  today: string;
  isActive: boolean;
  /** Required documents not on file (labels and categories), from requiredDocumentStatus. */
  missingDocuments: { category: string; label: string; tab: "documents" | "qualifications" }[];
  /** The newest document in each category that has an expiry date. */
  expiringDocuments: { category: string; label: string; expiry: string; tab: "documents" | "qualifications" }[];
  /** null = couldn't be checked (lookup failed); undefined = not applicable/not visible to this login. */
  practisingCertificate?: { expiresOn: string | null; label: string } | null;
  certificateLookupFailed?: boolean;
  /** The current practising certificate hasn't been checked against the register since it was recorded. */
  registrationAwaiting?: boolean;
  /** Safety recheck (admin logins): null = couldn't be checked; undefined = not visible. */
  safety?: { status: "current" | "due_soon" | "overdue" | "needs_review" | "missing"; nextDue: string | null; daysLeft: number | null } | null;
  qualificationReview: string | null;
  induction: { complete: boolean; started: boolean } | null;
  contact: { mobile: boolean; email: boolean; emergency: boolean };
};

const WINDOW = 90;

export function longDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** "in 3 weeks", "tomorrow", "2 days ago". */
export function relativeDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const n = Math.abs(days);
  const words = n >= 14 && n % 7 === 0 ? `${n / 7} weeks` : n >= 21 ? `${Math.round(n / 7)} weeks` : `${n} days`;
  return days > 0 ? `in ${words}` : `${words} ago`;
}

function expiryLine(expiry: string, today: string): { detail: string; tone: AttentionItem["tone"]; days: number } {
  const days = daysBetween(today, expiry);
  if (days < 0) return { detail: `Expired ${longDate(expiry)} · ${relativeDays(days)}`, tone: "action", days };
  return { detail: `Expires ${longDate(expiry)} · ${relativeDays(days)}`, tone: days <= 30 ? "action" : "attention", days };
}

/** Everything on this profile that needs someone to do something, most urgent first. */
export function buildAttention(i: AttentionInput): { items: AttentionItem[]; unchecked: string[] } {
  const items: AttentionItem[] = [];
  const unchecked: string[] = [];

  // A recorded-safety-check item below already covers a missing Safety Checking document.
  const missingDocs = i.safety && i.safety.status === "missing" ? i.missingDocuments.filter((m) => m.category !== "safety_check") : i.missingDocuments;
  if (missingDocs.length > 3) {
    const names = missingDocs.map((m) => m.label);
    items.push({
      key: "missing-documents",
      icon: "document",
      tone: "attention",
      title: `${missingDocs.length} required documents missing`,
      detail: `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`,
      action: { label: "Review documents", target: { kind: "tab", tab: missingDocs.every((m) => m.tab === "qualifications") ? "qualifications" : "documents", anchor: "panel-documents" } },
      order: 20,
    });
  } else for (const m of missingDocs) {
    items.push({
      key: `missing-${m.category}`,
      icon: "document",
      tone: "attention",
      title: m.label,
      detail: `Missing from ${m.tab === "qualifications" ? "Qualifications" : "Documents"}`,
      action: { label: "Upload document", target: { kind: "tab", tab: m.tab, anchor: `doc-slot-${m.category}` } },
      order: 20,
    });
  }

  for (const d of i.expiringDocuments) {
    const days = daysBetween(i.today, d.expiry);
    if (days > WINDOW) continue;
    const e = expiryLine(d.expiry, i.today);
    items.push({
      key: `expiry-${d.category}`,
      icon: "clock",
      tone: e.tone,
      title: d.label,
      detail: e.detail,
      action: { label: "View document", target: { kind: "tab", tab: d.tab, anchor: `doc-slot-${d.category}` } },
      order: days,
    });
  }

  if (i.certificateLookupFailed) unchecked.push("Teaching Council registration");
  else if (i.practisingCertificate?.expiresOn) {
    const days = daysBetween(i.today, i.practisingCertificate.expiresOn);
    if (days <= WINDOW) {
      const e = expiryLine(i.practisingCertificate.expiresOn, i.today);
      items.push({
        key: "practising-certificate",
        icon: "clock",
        tone: e.tone,
        title: "Practising certificate",
        detail: e.detail,
        action: { label: "View renewal", target: { kind: "tab", tab: "qualifications", anchor: "panel-registration" } },
        order: days,
      });
    }
  }

  if (!i.certificateLookupFailed && i.registrationAwaiting) {
    items.push({
      key: "registration-verify",
      icon: "shield",
      tone: "neutral",
      title: "Teaching Council registration",
      detail: "Awaiting verification against the register",
      action: { label: "Verify registration", target: { kind: "tab", tab: "qualifications", anchor: "panel-registration" } },
      order: 30,
    });
  }

  if (i.safety === null) unchecked.push("Safety checking");
  else if (i.safety) {
    const s = i.safety;
    const target: AttentionTarget = { kind: "tab", tab: "safety", anchor: "panel-safety-checking" };
    if (s.status === "missing") {
      items.push({ key: "safety", icon: "shield", tone: "action", title: "Safety check", detail: "No completed safety check recorded", action: { label: "Open safety checks", target }, order: -10 });
    } else if (s.status === "overdue" || s.status === "due_soon") {
      const when = s.nextDue ? `${s.status === "overdue" ? "Was due" : "Recheck due"} ${longDate(s.nextDue)}${s.daysLeft !== null ? ` · ${relativeDays(s.daysLeft)}` : ""}` : "Recheck due";
      items.push({ key: "safety", icon: "shield", tone: s.status === "overdue" ? "action" : "attention", title: "Safety recheck", detail: when, action: { label: "Open safety checks", target }, order: s.daysLeft ?? -5 });
    } else if (s.status === "needs_review") {
      items.push({ key: "safety", icon: "shield", tone: "attention", title: "Safety check", detail: "Needs a management review", action: { label: "Open safety checks", target }, order: -5 });
    }
  }

  if (i.qualificationReview) {
    const days = daysBetween(i.today, i.qualificationReview);
    if (days <= WINDOW) {
      items.push({
        key: "qualification-review",
        icon: "clock",
        tone: days < 0 ? "action" : "attention",
        title: "Qualification review",
        detail: `${days < 0 ? "Was due" : "Due"} ${longDate(i.qualificationReview)} · ${relativeDays(days)}`,
        action: { label: "View qualifications", target: { kind: "tab", tab: "qualifications" } },
        order: days,
      });
    }
  }

  if (i.isActive && i.induction && !i.induction.complete) {
    items.push({
      key: "induction",
      icon: "check",
      tone: "neutral",
      title: "Induction",
      detail: i.induction.started ? "In progress" : "Not started",
      action: { label: i.induction.started ? "Continue induction" : "Start induction", target: { kind: "tab", tab: "employment", anchor: "panel-induction" } },
      order: 40,
    });
  }

  const missingContact = [!i.contact.mobile && "mobile number", !i.contact.email && "email address", !i.contact.emergency && "emergency contact"].filter(Boolean) as string[];
  if (i.isActive && missingContact.length) {
    items.push({
      key: "contact",
      icon: "person",
      tone: "neutral",
      title: "Contact details",
      detail: `No ${missingContact.join(", ").replace(/, ([^,]*)$/, " or $1")} recorded`,
      action: {
        label: "Add details",
        target:
          i.contact.mobile && i.contact.email
            ? { kind: "tab", tab: "employment", anchor: "panel-emergency", open: "emergency" }
            : { kind: "tab", tab: "employment", anchor: "panel-contact", open: "contact" },
      },
      order: 50,
    });
  }

  items.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  return { items, unchecked };
}

// ---- This week -----------------------------------------------------------------

export type WeekShift = { date: string; start: string; end: string; room: string | null };
export type WeekLeave = { start: string; end: string; label: string; partDay: boolean };

export type DayCard = {
  date: string;
  label: string; // "Mon 8"
  isToday: boolean;
  shifts: { time: string; room: string | null }[];
  leave: string | null;
};

const SHORT: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" };

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "8am" or "8:30am" (the concept's shorter style). */
export function shortTime(t: string): string {
  return clockTime(t).replace(":00", "");
}

/** Monday to Friday of the week starting `monday`. */
export function weekCards(monday: string, today: string, shifts: WeekShift[], leave: WeekLeave[]): DayCard[] {
  return AVAILABILITY_WEEKDAYS.map((w, idx) => {
    const date = addDays(monday, idx);
    const day = Number(date.slice(8));
    const own = shifts
      .filter((s) => s.date === date)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((s) => ({ time: `${shortTime(s.start)} – ${shortTime(s.end)}`, room: s.room }));
    const l = leave.find((x) => x.start <= date && x.end >= date);
    return { date, label: `${SHORT[w.key]} ${day}`, isToday: date === today, shifts: own, leave: l ? l.label : null };
  });
}

/** "8–12 March 2027" for a Monday. */
export function weekRangeLabel(monday: string): string {
  const fri = addDays(monday, 4);
  const [y1, m1, d1] = monday.split("-").map(Number);
  const [y2, m2, d2] = fri.split("-").map(Number);
  const month = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-NZ", { month: "long", timeZone: "UTC" });
  if (m1 === m2) return `${d1}–${d2} ${month(y2, m2)} ${y2}`;
  if (y1 === y2) return `${d1} ${month(y1, m1)} – ${d2} ${month(y2, m2)} ${y2}`;
  return `${d1} ${month(y1, m1)} ${y1} – ${d2} ${month(y2, m2)} ${y2}`;
}

/** Hours to one decimal place, without a trailing ".0": 24, 22.5. */
export function hoursText(h: number): string {
  const r = Math.round(h * 10) / 10;
  return `${r} h`;
}

// ---- Usual availability -----------------------------------------------------------

function runLabel(days: Weekday[]): string {
  if (days.length === 1) return SHORT[days[0]];
  const idx = days.map((d) => AVAILABILITY_WEEKDAYS.findIndex((w) => w.key === d));
  const consecutive = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return consecutive && days.length > 2 ? `${SHORT[days[0]]}–${SHORT[days[days.length - 1]]}` : days.map((d) => SHORT[d]).join(", ");
}

/** One line for the usual week: "Mon–Thu, 8am – 4pm · Fri unavailable". */
export function availabilitySummary(a: StaffAvailability | null | undefined): { lines: string[]; fortnightly: boolean; recorded: boolean } {
  if (!a) return { lines: [], fortnightly: false, recorded: false };
  const fortnightly = isFortnightly(a);
  const weeks: (1 | 2)[] = fortnightly ? [1, 2] : [1];
  const lines: string[] = [];
  let recorded = false;
  for (const wk of weeks) {
    const groups = new Map<string, Weekday[]>();
    for (const w of AVAILABILITY_WEEKDAYS) {
      const p = patternDay(a, wk, w.key);
      const label =
        p.mode === "times" ? `${shortTime(p.start)} – ${shortTime(p.end)}` : p.mode === "open_close" ? "can open or close" : p.mode === "unavailable" ? "unavailable" : "not recorded";
      if (p.mode !== "not_recorded") recorded = true;
      groups.set(label, [...(groups.get(label) ?? []), w.key]);
    }
    const parts = Array.from(groups.entries())
      .filter(([label]) => label !== "not recorded" || groups.size === 1)
      .map(([label, days]) => (label.includes("–") ? `${runLabel(days)}, ${label}` : `${runLabel(days)} ${label}`));
    lines.push((fortnightly ? `Week ${wk}: ` : "") + parts.join(" · "));
  }
  return { lines: recorded ? lines : [], fortnightly, recorded };
}

// ---- Coming up -------------------------------------------------------------------

export type UpcomingLeave = { id: string; start: string; end: string; type: string; status: "approved" | "requested"; partDay: string | null };

export function leaveDates(start: string, end: string): string {
  const fmt = (d: string, withYear: boolean) => {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
  };
  if (start === end) return fmt(start, false);
  return `${fmt(start, false)} – ${fmt(end, false)}`;
}
