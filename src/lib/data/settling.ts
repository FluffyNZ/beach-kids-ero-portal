import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { getCentreUsualHours } from "@/lib/data/staff-availability";
import { nzTodayDateString } from "@/lib/utils";
import { addDays, emptyPlan, rowToVisit, type Closure, type PlanContext, type SettlingPlan } from "@/lib/settling/plan";

// Settling-in Plans (0146), read for the child's profile and the welcome
// email. Manager and admin logins only. Reads bookings, closures and opening
// hours only to point out clashes; never changes any of them.

export const settlingNotReady = (m: string | undefined) => /child_settling|settling_plan/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

const VISIT_COLS = "id, child_id, visit_date, start_time, end_time, status, parent_note, teacher_note, rescheduled_from";

export type SettlingData =
  | { state: "hidden" }
  | { state: "needs_update" }
  | { state: "ready"; plans: Record<string, SettlingPlan>; context: Record<string, PlanContext> };

const DAYS = ["mon", "tue", "wed", "thu", "fri"] as const;

/** Plans for these children, and what each is checked against. */
export async function getSettlingPlans(childIds: string[]): Promise<SettlingData> {
  if (!(await isManagementLogin())) return { state: "hidden" };
  const db = createClient() as any;
  const today = nzTodayDateString();
  const ids = Array.from(new Set(childIds)).filter(Boolean);
  if (!ids.length) return { state: "ready", plans: {}, context: {} };
  const [plansRes, visitsRes, kidsRes, schedRes, eventsRes, hours] = await Promise.all([
    db.from("child_settling_plans").select("*").in("child_id", ids),
    db.from("child_settling_visits").select(VISIT_COLS).in("child_id", ids).order("visit_date", { ascending: true }),
    db.from("children").select("id, start_date").in("id", ids),
    db.from("child_enrolled_schedule").select("*").in("child_id", ids),
    db.from("centre_events").select("title, category, start_date, end_date, all_day, start_time, end_time").in("category", ["closure", "reduced_hours"]).gte("end_date", addDays(today, -60)),
    getCentreUsualHours(db).catch((): PlanContext["hours"] => ({ opens: null, closes: null, byDay: {} })),
  ]);
  if (plansRes.error || visitsRes.error) {
    const m = plansRes.error?.message ?? visitsRes.error?.message;
    if (settlingNotReady(m)) return { state: "needs_update" };
    throw new Error(m);
  }
  const closures: Closure[] = ((eventsRes.data ?? []) as any[]).map((e) => ({
    start: e.start_date, end: e.end_date, title: e.title ?? "", allDay: e.all_day !== false, startTime: e.start_time ?? null, endTime: e.end_time ?? null, category: e.category === "reduced_hours" ? "reduced_hours" : "closure",
  }));
  const plans: Record<string, SettlingPlan> = {};
  const context: Record<string, PlanContext> = {};
  const schedule = new Map(((schedRes.data ?? []) as any[]).map((s) => [s.child_id, s]));
  const starts = new Map(((kidsRes.data ?? []) as any[]).map((k) => [k.id, k.start_date ?? null]));
  for (const id of ids) {
    const p = ((plansRes.data ?? []) as any[]).find((x) => x.child_id === id);
    const visits = ((visitsRes.data ?? []) as any[]).filter((v) => v.child_id === id).map(rowToVisit);
    plans[id] = p
      ? {
          childId: id, version: p.version, free: p.free_of_charge !== false, duration: p.duration ?? "custom", firstVisit: p.first_visit_date ?? null, internalNote: p.internal_note ?? "", visits,
          sent: p.sent_fingerprint && p.sent_at ? { fingerprint: p.sent_fingerprint, at: p.sent_at } : null,
        }
      : { ...emptyPlan(id), visits };
    const s = schedule.get(id);
    context[id] = {
      today, startDate: starts.get(id) ?? null, closures, hours: hours as PlanContext["hours"],
      bookedWeekdays: s && !s.tbc ? DAYS.map((d, i) => (s[`${d}_start`] && s[`${d}_end`] ? i : -1)).filter((i) => i >= 0) : [],
    };
  }
  return { state: "ready", plans, context };
}
