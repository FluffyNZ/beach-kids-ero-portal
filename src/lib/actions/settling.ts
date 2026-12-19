"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { settlingNotReady } from "@/lib/data/settling";
import { DURATIONS, planProblems, type SettlingVisit } from "@/lib/settling/plan";

// Saves a child's Settling-in Plan (0146). Manager and admin logins. Never
// sends anything, and never changes bookings, start dates, fees, invoices or
// attendance.

const MESSAGES: Record<string, string> = {
  settling_not_authorised: "Settling-in plans are only available to manager and admin logins.",
  settling_changed_elsewhere: "Someone else changed this plan while you were working on it. Reload to see their changes, then make yours again.",
  settling_no_child: "That child wasn't found.",
  settling_bad_visits: "A plan can have up to 150 visits.",
  settling_bad_date: "A visit needs a date.",
  settling_bad_status: "That visit status isn't one Earlydesk knows.",
  settling_bad_visit: "One of those visits belongs to another child. Reload and try again.",
  child_settling_visits_one_a_day: "Two visits are on the same day. A child can have one visit a day.",
  child_settling_visits_times: "A visit's finish time is before its start time.",
  settling_visit_moved: "That visit was moved to another day. Record the new visit instead.",
  settling_not_yet: "A visit can only be marked attended or not attended on the day or afterwards.",
  settling_times_need_attended: "Arrival and leaving times are only for a visit that was attended.",
  settling_bad_times: "The leaving time needs to be after the arrival time.",
};
const friendly = (m: string | undefined) => {
  if (settlingNotReady(m)) return "Settling-in plans need the latest database update (0146).";
  if (/settling_visit_record/.test(m ?? "") && /schema cache|does not exist|not find/i.test(m ?? "")) return "Recording visits needs the latest database update (0148).";
  const k = Object.keys(MESSAGES).find((x) => (m ?? "").includes(x));
  return k ? MESSAGES[k] : `Couldn't save: ${m ?? "unknown error"}`;
};

export type SaveSettlingInput = {
  childId: string;
  version: number | null;
  free: boolean;
  duration: string;
  firstVisit: string | null;
  internalNote: string;
  visits: SettlingVisit[];
};

export async function saveSettlingPlan(input: SaveSettlingInput): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.settling_not_authorised };
  if (!DURATIONS.some((d) => d.value === input.duration)) return { ok: false, error: "Choose how long the plan runs." };
  if (input.firstVisit && !/^\d{4}-\d{2}-\d{2}$/.test(input.firstVisit)) return { ok: false, error: "Choose a valid first visit date." };
  const visits = Array.isArray(input.visits) ? input.visits : [];
  const problems = planProblems(visits);
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const payload = visits.map((v) => ({
    id: v.id, date: v.date, start: v.start || null, end: v.end || null, status: v.status,
    parentNote: (v.parentNote ?? "").trim().slice(0, 300), teacherNote: (v.teacherNote ?? "").trim().slice(0, 500), rescheduledFrom: v.rescheduledFrom,
  }));
  const res = await (createClient() as any).rpc("settling_plan_save", {
    p_child: input.childId, p_version: input.version, p_free: input.free !== false, p_duration: input.duration,
    p_first_visit: input.firstVisit || null, p_internal_note: (input.internalNote ?? "").slice(0, 1000), p_visits: payload,
  });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  revalidatePath(`/children/${input.childId}`);
  revalidatePath("/children/welcome");
  return { ok: true, version: Number(res.data) };
}

export type RecordVisitInput = { visitId: string; childId: string; status: "planned" | "confirmed" | "attended" | "did_not_attend" | "cancelled"; arrived: string | null; left: string | null };

/** Attendance (0148): what happened at one settling visit, and the actual times if attended.
 * Never touches weekly hours, bookings, fees or invoices. */
export async function recordSettlingVisit(input: RecordVisitInput): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.settling_not_authorised };
  const time = (t: string | null) => (t && /^\d{2}:\d{2}$/.test(t) ? t : null);
  const attended = input.status === "attended";
  const res = await (createClient() as any).rpc("settling_visit_record", {
    p_visit: input.visitId, p_status: input.status, p_arrived: attended ? time(input.arrived) : null, p_left: attended ? time(input.left) : null,
  });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  revalidatePath("/children/hours");
  revalidatePath(`/children/${input.childId}`);
  revalidatePath("/dashboard");
  return { ok: true };
}
