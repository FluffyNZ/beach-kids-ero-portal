import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { getCentreUsualHours } from "@/lib/data/staff-availability";
import { nzTodayDateString } from "@/lib/utils";
import { addDays, emptyPlan, rowToVisit, visitsFingerprint, type Closure, type PlanContext, type SettlingPlan, type SettlingVisit } from "@/lib/settling/plan";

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
export async function getSettlingPlans(childIds: string[], opts: { system?: { db: any }; today?: string } = {}): Promise<SettlingData> {
  // `system`: the scheduler releasing an approved welcome (nobody signed in; its own client).
  if (!opts.system && !(await isManagementLogin())) return { state: "hidden" };
  const db = opts.system?.db ?? (createClient() as any);
  const today = opts.today ?? nzTodayDateString();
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

export type DayVisit = {
  id: string; childId: string; childName: string; roomName: string | null; date: string; start: string | null; end: string | null;
  status: SettlingVisit["status"]; parentNote: string; teacherNote: string;
  /** What actually happened, once recorded on Attendance (0148). */
  arrivedAt: string | null; leftAt: string | null;
};
export type ChangedPlan = { childId: string; childName: string; familyId: string | null; /** NZ date the welcome went. */ sentOn: string };
export type SettlingDays =
  | { state: "hidden" }
  | { state: "needs_update" }
  | { state: "ready"; visits: DayVisit[]; changed: ChangedPlan[] };

/**
 * Settling visits between two dates (inclusive), for Home and the Calendar,
 * and the plans whose visits changed after the family's welcome email.
 * Manager and admin logins only. Planned, confirmed and attended visits;
 * cancelled and moved ones are left out. Reads only.
 */
export async function getSettlingVisitsBetween(from: string, to: string, opts: { statuses?: SettlingVisit["status"][] } = {}): Promise<SettlingDays> {
  if (!(await isManagementLogin())) return { state: "hidden" };
  const db = createClient() as any;
  const [visitsRes, sentRes] = await Promise.all([
    db.from("child_settling_visits").select(`${VISIT_COLS}, arrived_at, left_at`).gte("visit_date", from).lte("visit_date", to).in("status", opts.statuses ?? ["planned", "confirmed", "attended"]).order("visit_date", { ascending: true }),
    db.from("child_settling_plans").select("child_id, free_of_charge, sent_fingerprint, sent_at").not("sent_fingerprint", "is", null),
  ]);
  if (visitsRes.error || sentRes.error) {
    const m = visitsRes.error?.message ?? sentRes.error?.message;
    if (settlingNotReady(m)) return { state: "needs_update" };
    throw new Error(m);
  }
  const rows = (visitsRes.data ?? []) as any[];
  const sent = (sentRes.data ?? []) as any[];
  // Every visit of a plan that was sent, to compare with what the family was sent.
  const sentIds = sent.map((p) => p.child_id);
  const allRes = sentIds.length ? await db.from("child_settling_visits").select(VISIT_COLS).in("child_id", sentIds) : { data: [] };
  const changed = sent.filter((p) => visitsFingerprint(((allRes.data ?? []) as any[]).filter((v) => v.child_id === p.child_id).map(rowToVisit), p.free_of_charge !== false) !== p.sent_fingerprint);
  const ids = Array.from(new Set([...rows.map((r) => r.child_id), ...changed.map((p) => p.child_id)]));
  const kidsRes = ids.length ? await db.from("children").select("id, full_name, preferred_name, room_id, bill_payer_id, status").in("id", ids) : { data: [] };
  const kids = new Map(((kidsRes.data ?? []) as any[]).map((k) => [k.id, k]));
  const roomIds = Array.from(new Set(((kidsRes.data ?? []) as any[]).map((k) => k.room_id).filter(Boolean)));
  const roomsRes = roomIds.length ? await db.from("roster_rooms").select("id, name").in("id", roomIds) : { data: [] };
  const rooms = new Map(((roomsRes.data ?? []) as any[]).map((r) => [r.id, r.name]));
  const nameOf = (k: any) => String(k?.preferred_name || k?.full_name || "A child").trim().split(/\s+/)[0];
  return {
    state: "ready",
    visits: rows
      .filter((r) => kids.has(r.child_id) && kids.get(r.child_id).status !== "left")
      .map((r) => {
        const v = rowToVisit(r);
        const k = kids.get(r.child_id);
        return { id: r.id, childId: r.child_id, childName: nameOf(k), roomName: k?.room_id ? rooms.get(k.room_id) ?? null : null, date: v.date, start: v.start, end: v.end, status: v.status, parentNote: v.parentNote, teacherNote: v.teacherNote, arrivedAt: r.arrived_at ? String(r.arrived_at).slice(0, 5) : null, leftAt: r.left_at ? String(r.left_at).slice(0, 5) : null };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "").localeCompare(b.start ?? "") || a.childName.localeCompare(b.childName)),
    changed: changed.filter((p) => kids.has(p.child_id)).map((p) => ({ childId: p.child_id, childName: nameOf(kids.get(p.child_id)), familyId: kids.get(p.child_id)?.bill_payer_id ?? null, sentOn: new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(p.sent_at)) })),
  };
}
