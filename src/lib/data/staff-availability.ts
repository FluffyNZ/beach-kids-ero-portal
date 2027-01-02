import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCentreDays } from "@/lib/data/centre-days";
import type { CentreDay } from "@/lib/centre-days";
import type { CentreHours, DayHours, OneOffChange, Weekday } from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

/** The fortnightly / open-or-close fields from migration 0092, read
 * defensively so a row from before 0092 still means "every week". */
export function availabilityExtras(row: Record<string, any>): Partial<StaffAvailability> {
  const out: Partial<StaffAvailability> = {
    repeat_weeks: row.repeat_weeks === 2 ? 2 : 1,
    week1_starts: row.week1_starts ?? null,
    open_close_days: Array.isArray(row.open_close_days) ? row.open_close_days : [],
  };
  for (const d of ["mon", "tue", "wed", "thu", "fri"]) {
    (out as any)[`w2_${d}_start`] = row[`w2_${d}_start`] ?? null;
    (out as any)[`w2_${d}_end`] = row[`w2_${d}_end`] ?? null;
  }
  return out;
}

export function toAvailability(row: Record<string, any>): StaffAvailability {
  return {
    mon_start: row.mon_start ?? null,
    mon_end: row.mon_end ?? null,
    tue_start: row.tue_start ?? null,
    tue_end: row.tue_end ?? null,
    wed_start: row.wed_start ?? null,
    wed_end: row.wed_end ?? null,
    thu_start: row.thu_start ?? null,
    thu_end: row.thu_end ?? null,
    fri_start: row.fri_start ?? null,
    fri_end: row.fri_end ?? null,
    notes: row.notes ?? null,
    updated_at: row.updated_at ?? null,
    ...availabilityExtras(row),
  };
}

/** The centre's usual opening and closing times (Settings), or nulls when
 * they haven't been set — or migration 0092 isn't applied yet. */
export async function getCentreUsualHours(supabase = createClient()): Promise<CentreHours> {
  const { data } = await (supabase.from("marketing_settings") as any).select("*").eq("id", "default").maybeSingle();
  const row = (data ?? {}) as { centre_opens?: string | null; centre_closes?: string | null; centre_hours_by_day?: unknown };
  return { opens: row.centre_opens?.slice(0, 5) ?? null, closes: row.centre_closes?.slice(0, 5) ?? null, byDay: parseHoursByDay(row.centre_hours_by_day) };
}

const TIME = /^\d{2}:\d{2}$/;
/** centre_hours_by_day (0093) — anything malformed is ignored. */
export function parseHoursByDay(raw: unknown): Partial<Record<Weekday, DayHours>> {
  const out: Partial<Record<Weekday, DayHours>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const wd of ["mon", "tue", "wed", "thu", "fri"] as Weekday[]) {
    const v = (raw as Record<string, any>)[wd];
    const opens = typeof v?.opens === "string" ? v.opens.slice(0, 5) : "";
    const closes = typeof v?.closes === "string" ? v.closes.slice(0, 5) : "";
    if (TIME.test(opens) && TIME.test(closes) && closes > opens) out[wd] = { opens, closes };
  }
  return out;
}

export type AvailabilityContext = {
  /** Keyed by staff id; people with nothing saved are missing. */
  byStaff: Record<string, StaffAvailability>;
  centreDays: Record<string, CentreDay>;
  usualHours: CentreHours;
  /** False when the fortnightly columns aren't there yet (0092 not run). */
  fortnightlyReady: boolean;
  /** One-off changes on these dates, for everyone. Notes are not included. */
  oneOffs: OneOffChange[];
  /** "missing": migration 0164 isn't applied, so the feature stays hidden. "error": they couldn't be read just now. */
  oneOffState: OneOffState;
};

export type OneOffState = "ready" | "missing" | "error";

const ONE_OFF_FIELDS = "id, staff_id, on_date, status, start_time, end_time, group_id, updated_at";

/** One-off availability changes between two dates. The private note is only
 * read when asked for (the editor and the staff profile). Management logins
 * only: the database returns nothing to anyone else. */
export async function getOneOffChanges(start: string, endInclusive: string | null, opts: { staffId?: string; withNotes?: boolean } = {}): Promise<{ list: OneOffChange[]; state: OneOffState }> {
  let q = (createClient().from("staff_availability_exceptions") as any).select(opts.withNotes ? `${ONE_OFF_FIELDS}, note` : ONE_OFF_FIELDS).gte("on_date", start);
  if (endInclusive) q = q.lte("on_date", endInclusive);
  if (opts.staffId) q = q.eq("staff_id", opts.staffId);
  const { data, error } = await q.order("on_date", { ascending: true });
  if (error) return { list: [], state: error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "") ? "missing" : "error" };
  return { list: (data ?? []) as OneOffChange[], state: "ready" };
}

/** Everything needed to work out anyone's availability on the dates from
 * `start` to `endInclusive`. Availability only — never shifts. */
export async function getAvailabilityContext(start: string, endInclusive: string): Promise<AvailabilityContext> {
  const supabase = createClient();
  const [rows, probe, centre, usualHours, oneOff] = await Promise.all([
    supabase.from("staff_availability").select("*"),
    (supabase.from("staff_availability") as any).select("repeat_weeks").limit(1),
    getCentreDays(start, endInclusive, supabase).catch(() => ({ days: {} as Record<string, CentreDay>, complete: false })),
    getCentreUsualHours(supabase).catch(() => ({ opens: null, closes: null })),
    getOneOffChanges(start, endInclusive).catch(() => ({ list: [], state: "error" as const })),
  ]);
  const list = ((rows.data ?? []) as Record<string, any>[]);
  const byStaff: Record<string, StaffAvailability> = {};
  for (const r of list) byStaff[r.staff_id as string] = toAvailability(r);
  const fortnightlyReady = !(probe as { error: unknown }).error;
  return { byStaff, centreDays: centre.days, usualHours, fortnightlyReady, oneOffs: oneOff.list, oneOffState: oneOff.state };
}

/** True once migration 0092's columns exist. */
export async function availabilityFieldsReady(): Promise<boolean> {
  const { error } = await (createClient().from("staff_availability") as any).select("repeat_weeks").limit(1);
  return !error;
}
