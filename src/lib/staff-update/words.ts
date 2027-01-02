// Dates and plain words used across the staff update. Pure and client-safe.
import type { Decision, FeedbackKind, PersonState, Section } from "./types";

const at = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`);
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", ...o });
const DM = f({ day: "numeric", month: "long" }), M = f({ month: "long" }), MY = f({ month: "long", year: "numeric" }), W = f({ weekday: "short" }), WL = f({ weekday: "long" }), MS = f({ month: "short" });
const day = (d: string) => Number(d.slice(8, 10));

/** "11 January" */
export const dayMonth = (d: string) => DM.format(at(d));
/** "11 Jan" */
export const dayMon = (d: string) => `${day(d)} ${MS.format(at(d)).replace(".", "").slice(0, 3)}`;
/** "Mon 1 Feb" */
export const weekday = (d: string) => `${W.format(at(d)).slice(0, 3)} ${dayMon(d)}`;
/** "Monday 8 February" */
export const weekdayLong = (d: string) => `${WL.format(at(d))} ${dayMonth(d)}`;
export const monthName = (d: string) => M.format(at(d));
export const monthYear = (d: string) => MY.format(at(d));
/** "11–25 January", "28 January – 3 February" */
export function range(a: string, b: string | null, short = false): string {
  const one = short ? dayMon : dayMonth;
  if (!b || a === b) return one(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${day(a)}–${one(b)}` : `${one(a)} – ${one(b)}`;
}
/** "9 am", "2.30 pm" */
export function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `.${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}
const STAMP = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "long", year: "numeric" });
const STAMP_T = new Intl.DateTimeFormat("en-GB", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "11 January 2027, 2.05 pm" (New Zealand time) */
export const stamp = (ts: string) => `${STAMP.format(new Date(ts))}, ${clock(STAMP_T.format(new Date(ts)))}`;
export const stampDay = (ts: string) => STAMP.format(new Date(ts));

export const firstOfMonth = (d: string) => `${d.slice(0, 7)}-01`;
export function addMonth(month: string, n = 1): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

export const SECTION_LABEL: Record<Section, string> = { need: "Need to know", date: "Dates to prepare for", outcome: "You said, we did", thanks: "Team appreciation", extra: "One more thing" };
export const SECTION_HINT: Record<Section, string> = {
  need: "Up to three changes: what starts when, who it affects and what to do differently.",
  date: "A few dates people need to prepare for.",
  outcome: "A short, approved summary of what you heard and what you decided.",
  thanks: "A thank-you for something specific. Ask before naming anyone.",
  extra: "One small idea or question, when it helps.",
};

export const STATE_LABEL: Record<PersonState, string> = {
  signed: "Signed", removed: "Taken off", withdrawn: "Withdrawn", superseded: "Replaced by a newer version", deferred: "Deferred", closed: "Closed before signing", upcoming: "Not open yet", away: "Away", overdue: "Overdue", awaiting: "Waiting for signature",
};
export const KIND_LABEL: Record<FeedbackKind, string> = { suggestion: "Suggestion", question: "Question", korero: "Private kōrero", say: "Reply to the update" };
export const DECISION_LABEL: Record<Decision["decision"], string> = { change: "Make a change", no_change: "No change", deferred: "Deferred" };
export const DECISION_PAST: Record<string, string> = { change: "We made a change", no_change: "We kept it as it is", deferred: "We'll come back to this" };
export const CHANNEL_LABEL: Record<string, string> = { in_person: "In person", paper: "On paper", phone: "By phone", hui: "At a hui", email: "By email", other: "Another way" };
export const ROLE_TAGS: Array<{ key: string; label: string }> = [{ key: "float", label: "Float" }, { key: "admin", label: "Admin" }, { key: "reliever", label: "Relievers" }];
