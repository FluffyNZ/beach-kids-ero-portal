"use server";
// Planned time away (0114): managers and admins add it on the child's
// profile and can cancel it (the record is kept). Bookings, attendance,
// fees and invoices are never changed here.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { awayProblems, AWAY_REASON_LABEL, type AwayReason } from "@/lib/time-away";
import { nzTodayDateString } from "@/lib/utils";

type Result = { ok: true } | { ok: false; error: string };
const NOT_READY = "Time away needs the latest database update (migration 0114) to be run in Supabase first.";
const notReady = (m: string) => /child_time_away|children_away|does not exist|schema cache/i.test(m);

function refresh(childId: string) {
  for (const p of [`/children/${childId}`, "/dashboard", "/calendar", "/children/hours", "/children/hours/absences", "/roster/attendance-roll", "/roster/ratios", "/my"]) revalidatePath(p);
}

export async function addTimeAway(childId: string, input: { start: string; end: string; reason: AwayReason; note: string }): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  if (!(input.reason in AWAY_REASON_LABEL)) return { ok: false, error: "Choose a reason." };
  const supabase = createClient();
  const { data: child } = await supabase.from("children").select("id, status").eq("id", childId).maybeSingle();
  if (!child) return { ok: false, error: "Child not found." };
  if ((child as { status: string }).status !== "active") return { ok: false, error: "Time away can only be planned for a child who's enrolled now." };
  const { data: existing, error: loadErr } = await (supabase.from("child_time_away") as any).select("start_date, end_date").eq("child_id", childId).is("cancelled_at", null);
  if (loadErr) return { ok: false, error: notReady(loadErr.message) ? NOT_READY : loadErr.message };
  const problems = awayProblems(input, nzTodayDateString(), ((existing ?? []) as any[]).map((r) => ({ start: String(r.start_date).slice(0, 10), end: String(r.end_date).slice(0, 10) })));
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await (supabase.from("child_time_away") as any).insert({
    child_id: childId,
    start_date: input.start,
    end_date: input.end,
    reason: input.reason,
    note: input.note.trim().slice(0, 300) || null,
    created_by: auth?.user?.id ?? null,
  });
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  refresh(childId);
  return { ok: true };
}

export async function cancelTimeAway(childId: string, id: string): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return { ok: false, error: "Manage this day and its fee from Attendance → Planned absences." };
  }
  const { data, error } = await (supabase.from("child_time_away") as any)
    .update({ cancelled_at: new Date().toISOString(), cancelled_by: auth?.user?.id ?? null })
    .eq("id", id)
    .eq("child_id", childId)
    .is("cancelled_at", null)
    .select("id");
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't cancel: ${error.message}` };
  if (!((data ?? []) as any[]).length) return { ok: false, error: "That time away was already cancelled." };
  refresh(childId);
  return { ok: true };
}
