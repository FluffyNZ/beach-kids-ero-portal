import "server-only";
// Preparing a month's draft: used by "Prepare update" and by the scheduler on
// the 25th. Both call the same two database steps, so running it again returns
// the draft that's already there with everyone's edits untouched.
import { getDayStatuses } from "@/lib/data/day-status";
import { addDays } from "@/lib/utils";
import { defaultTitle, holidaySuggestions, suggestSendDay, type Suggestion } from "./suggest";

export type PrepareResult = { ok: true; id: string; created: boolean; missed: string[] } | { ok: false; error: string };

export async function prepareMonth(db: any, month: string, sendTime: string, now: Date): Promise<PrepareResult> {
  const days = await getDayStatuses(month, addDays(month, 6), db).catch(() => ({ statuses: {}, complete: false }));
  const send = suggestSendDay(month, sendTime, days.statuses, days.complete, now);
  const made = await db.rpc("su_prepare", { p: { month, title: defaultTitle(month), subject: defaultTitle(month), sendDate: send.date, sendIssue: send.issue } });
  if (made.error) return { ok: false, error: made.error.message };
  const { id, created } = made.data as { id: string; created: boolean };
  // An existing draft is only refreshed when someone asks for it.
  const s = created ? await refreshSuggestions(db, id, month, send.date) : { ok: true as const, missed: [] as string[] };
  return { ok: true, id, created, missed: s.ok ? s.missed : ["calendar"] };
}

export type RefreshResult = { ok: true; added: number; changed: number; gone: number; missed: string[] } | { ok: false; error: string };

/** Looks again for anything new or changed. A source that can't be read is reported, and nothing from it is removed. */
export async function refreshSuggestions(db: any, id: string, month: string, sendDate: string | null): Promise<RefreshResult> {
  const missed: string[] = [], checked = ["holiday"];
  let found: Suggestion[] = [];
  const src = await db.rpc("su_sources", { p_id: id }).then((r: any) => r, (e: Error) => ({ error: e }));
  if (src.error || !Array.isArray(src.data)) missed.push("calendar");
  else {
    found = src.data as Suggestion[];
    checked.push("event", "occasion", "outcome");
  }
  const planned = found.filter((f) => f.sourceType === "occasion").map((f) => f.title);
  const items = [...found, ...holidaySuggestions(month, sendDate, planned)].map((i, n) => ({ ...i, order: n }));
  const r = await db.rpc("su_suggest", { p_id: id, p_items: items, p_checked: checked });
  if (r.error) return { ok: false, error: r.error.message };
  return { ok: true, added: r.data.added, changed: r.data.changed, gone: r.data.gone, missed };
}
