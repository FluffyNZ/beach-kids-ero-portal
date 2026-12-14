// Scheduled emails (0110): the times offered in "Schedule send", and the
// fingerprint of a quick email at approval. Pure and client-safe; New
// Zealand time throughout (daylight saving handled by lib/nz-time).

import { formatNzDateTime, nzLocalToUtc, nzParts, SCHEDULE_MAX_DAYS_AHEAD } from "@/lib/nz-time";

export type SuggestedTime = { key: string; label: string; date: string; time: string; at: string };

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 Sun … 6 Sat

/** Gmail-style choices. With a birthday (a reminder's date), the birthday
 * at 8:00am comes first. Only times at least a few minutes away. */
export function suggestedTimes(now: Date, opts: { birthday?: string | null; childName?: string | null } = {}): SuggestedTime[] {
  const today = nzParts(now).date;
  const out: SuggestedTime[] = [];
  const add = (key: string, label: string, date: string, time: string) => {
    const at = nzLocalToUtc(date, time);
    if (!at || at.getTime() < now.getTime() + 5 * 60_000) return;
    if (at.getTime() > now.getTime() + SCHEDULE_MAX_DAYS_AHEAD * 86_400_000) return;
    if (out.some((o) => o.at === at.toISOString())) return;
    out.push({ key, label, date, time, at: at.toISOString() });
  };
  if (opts.birthday && /^\d{4}-\d{2}-\d{2}$/.test(opts.birthday)) {
    add("birthday", `On ${opts.childName ? `${opts.childName}'s` : "the"} birthday`, opts.birthday, "08:00");
  }
  add("tomorrow_morning", "Tomorrow morning", addDays(today, 1), "08:00");
  add("tomorrow_afternoon", "Tomorrow afternoon", addDays(today, 1), "13:00");
  // Next Monday morning (unless tomorrow is Monday, already offered).
  const toMonday = (8 - weekday(today)) % 7 || 7;
  if (toMonday !== 1) add("monday_morning", "Monday morning", addDays(today, toMonday), "08:00");
  return out;
}

/** A birthday too far ahead to schedule yet: the first day it can be. */
export function birthdayTooFar(now: Date, birthday: string | null | undefined): string | null {
  if (!birthday || !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
  const at = nzLocalToUtc(birthday, "08:00");
  if (!at || at.getTime() <= now.getTime() + SCHEDULE_MAX_DAYS_AHEAD * 86_400_000) return null;
  return addDays(birthday, -SCHEDULE_MAX_DAYS_AHEAD + 1);
}

export const describeTime = (at: string | Date) => formatNzDateTime(at);

/** Simple, stable fingerprint (not security) of a quick email as approved:
 * subject, message, attachments and recipients. */
export function quickFingerprint(input: { subject: string; body: string; attachments: Array<{ storage_path?: string; name?: string }>; recipients: string[] }): string {
  const text = JSON.stringify([input.subject, input.body, input.attachments.map((a) => a.storage_path ?? a.name ?? "").sort(), input.recipients.map((r) => r.trim().toLowerCase()).sort()]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `q${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${text.length.toString(16)}`;
}

/** What a scheduled send carries for one recipient. */
export type ScheduledContent = { subject: string; body: string; design: unknown | null; preview_text: string | null };
