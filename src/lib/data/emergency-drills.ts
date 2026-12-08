import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "./profiles";
import type { EmergencyDrill } from "@/lib/types";

async function mapDrill(
  row: {
    id: string;
    drill_type: EmergencyDrill["drill_type"];
    drill_date: string;
    duration_minutes: number | null;
    children_involved: boolean;
    children_present: number | null;
    staff_present: number | null;
    assembly_point: string | null;
    conducted_by: string | null;
    what_happened: string | null;
    what_went_well: string | null;
    improvements_needed: string | null;
    evaluation_notes: string | null;
    next_due_date: string | null;
    evidence_id: string | null;
    recorded_by: string | null;
    created_at: string;
    updated_at: string;
  },
  profiles: Awaited<ReturnType<typeof getProfilesMap>>
): Promise<EmergencyDrill> {
  return {
    id: row.id,
    drill_type: row.drill_type,
    drill_date: row.drill_date,
    duration_minutes: row.duration_minutes,
    children_involved: row.children_involved,
    children_present: row.children_present,
    staff_present: row.staff_present,
    assembly_point: row.assembly_point,
    conducted_by: row.conducted_by,
    what_happened: row.what_happened,
    what_went_well: row.what_went_well,
    improvements_needed: row.improvements_needed,
    evaluation_notes: row.evaluation_notes,
    next_due_date: row.next_due_date,
    evidence_id: row.evidence_id,
    recorded_by_name: row.recorded_by ? profiles.get(row.recorded_by)?.full_name ?? null : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Plain-English reason a drill lookup failed. A missing table (the
 * drills migration not applied) is told apart from anything else so the
 * page can say saving won't work either. */
export type DrillLoadError = { kind: "not_set_up" | "failed"; message: string };

function loadError(error: { code?: string; message?: string } | null): DrillLoadError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "42P01" || code === "PGRST205" || /relation .*emergency_drills.* does not exist|Could not find the table/i.test(message)) {
    return { kind: "not_set_up", message: "Drill records aren't set up in the database yet." };
  }
  return { kind: "failed", message: "Drill records couldn't be loaded." };
}

export type DrillRegister =
  | { ok: true; drills: EmergencyDrill[]; lastDrillDate: string | null; nextDueDate: string | null }
  | { ok: false; error: DrillLoadError };

/** Everything the drill register page needs, in one lookup. When the
 * lookup fails it says so — it never reports "no drills, one is due now". */
export async function getDrillRegister(): Promise<DrillRegister> {
  const supabase = createClient();
  const { data: rows, error } = await supabase
    .from("emergency_drills")
    .select("*")
    .order("drill_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return { ok: false, error: loadError(error) };

  const list = (rows ?? []) as any[];
  const profiles = list.length > 0 ? await getProfilesMap() : new Map();
  const drills = await Promise.all(list.map((r) => mapDrill(r, profiles as Awaited<ReturnType<typeof getProfilesMap>>)));
  const latest = drills[0] ?? null;
  return { ok: true, drills, lastDrillDate: latest?.drill_date ?? null, nextDueDate: latest?.next_due_date ?? null };
}

export async function getEmergencyDrills(): Promise<EmergencyDrill[]> {
  const register = await getDrillRegister();
  return register.ok ? register.drills : [];
}

export type DrillRecordResult = { status: "found"; drill: EmergencyDrill } | { status: "not_found" } | { status: "error"; error: DrillLoadError };

/** One drill record, or why it couldn't be shown. */
export async function getEmergencyDrillRecord(id: string): Promise<DrillRecordResult> {
  const supabase = createClient();
  const { data: row, error } = await supabase.from("emergency_drills").select("*").eq("id", id).maybeSingle();
  if (error) return { status: "error", error: loadError(error) };
  if (!row) return { status: "not_found" };
  const profiles = await getProfilesMap();
  return { status: "found", drill: await mapDrill(row as any, profiles) };
}

export async function getEmergencyDrillById(id: string): Promise<EmergencyDrill | null> {
  const result = await getEmergencyDrillRecord(id);
  return result.status === "found" ? result.drill : null;
}

/** The most recent drill (of any type) sets when the next one is due. No
 * drill logged yet at all means one is due now. `loadError` is set when the
 * lookup failed, in which case the dates are unknown — not "due now". */
export async function getNextDrillDue(): Promise<{ lastDrillDate: string | null; nextDueDate: string | null; loadError?: DrillLoadError }> {
  const supabase = createClient();
  const { data: row, error } = await supabase
    .from("emergency_drills")
    .select("drill_date, next_due_date")
    .order("drill_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return { lastDrillDate: null, nextDueDate: null, loadError: loadError(error) };
  return {
    lastDrillDate: row?.drill_date ?? null,
    nextDueDate: row?.next_due_date ?? null,
  };
}
