import "server-only";
import { createClient } from "@/lib/supabase/server";
import { canSafetyCheck } from "@/lib/data/safety-checks";
import { nzTodayDateString } from "@/lib/utils";
import { dueForDestruction, type PoliceVetResult } from "@/lib/police-vets/rules";

// Protected Police vet results (0137). Admin logins only (can_safety_check):
// the database refuses everyone else too. Files are never listed here, only
// their records; a file is opened through a short-lived link from an action.

export const PV_COLS =
  "id, staff_id, kind, country, vet_date, reference, outcome, received_on, original_filename, mime_type, file_size_bytes, moved_from_document_id, uploaded_by, uploaded_at, destroyed_at, destroyed_by, destruction_reason, version";

type Row = {
  id: string; staff_id: string; kind: PoliceVetResult["kind"]; country: string | null; vet_date: string | null; reference: string | null; outcome: PoliceVetResult["outcome"];
  received_on: string | null; original_filename: string | null; mime_type: string | null; file_size_bytes: number | null; moved_from_document_id: string | null;
  uploaded_by: string | null; uploaded_at: string; destroyed_at: string | null; destroyed_by: string | null; destruction_reason: string | null; version: number;
};

export const pvNotReady = (m: string | undefined) => /police_vet/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export function resultFromRow(r: Row, names: Map<string, string>): PoliceVetResult {
  return {
    id: r.id, staffId: r.staff_id, kind: r.kind, country: r.country, vetDate: r.vet_date, reference: r.reference, outcome: r.outcome, receivedOn: r.received_on,
    filename: r.original_filename, mimeType: r.mime_type, size: r.file_size_bytes, movedFromDocumentId: r.moved_from_document_id, uploadedAt: r.uploaded_at,
    uploadedByName: r.uploaded_by ? names.get(r.uploaded_by) ?? null : null, destroyedAt: r.destroyed_at, destroyedByName: r.destroyed_by ? names.get(r.destroyed_by) ?? null : null,
    destructionReason: r.destruction_reason, version: r.version,
  };
}

async function profileNames(): Promise<Map<string, string>> {
  const { data } = await (createClient() as any).from("profiles").select("id, full_name");
  return new Map(((data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name ?? "Someone"]));
}

export type LegacyVetUpload = { id: string; filename: string; storagePath: string; uploadedAt: string | null; category: "police_vet" };
export type PoliceVetLogEntry = { at: string; action: string; who: string; note: string | null; resultId: string | null };

export type PoliceVetPanelData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | { state: "ready"; today: string; results: PoliceVetResult[]; legacy: LegacyVetUpload[]; log: PoliceVetLogEntry[]; due: string[]; left: boolean };

/** One person's results, the uploads still waiting to be moved, and the recent log. */
export async function getPoliceVetPanel(staffId: string): Promise<PoliceVetPanelData> {
  if (!(await canSafetyCheck())) return { state: "not_authorised" };
  const supabase = createClient() as any;
  const today = nzTodayDateString();
  const [res, log, legacy, staff, names] = await Promise.all([
    supabase.from("police_vet_results").select(PV_COLS).eq("staff_id", staffId).order("uploaded_at", { ascending: false }),
    supabase.from("police_vet_access_log").select("at, action, actor, note, result_id").eq("staff_id", staffId).order("at", { ascending: false }).limit(40),
    supabase.from("staff_documents").select("id, original_filename, storage_path, uploaded_at").eq("staff_id", staffId).eq("category", "police_vet").order("uploaded_at", { ascending: false }),
    supabase.from("staff").select("status, end_date").eq("id", staffId).maybeSingle(),
    profileNames(),
  ]);
  if (res.error) return pvNotReady(res.error.message) ? { state: "needs_update" } : { state: "error", message: res.error.message };
  const results = ((res.data ?? []) as Row[]).map((r) => resultFromRow(r, names));
  const person = { status: (staff.data?.status as string | null) ?? "active", endDate: (staff.data?.end_date as string | null) ?? null };
  return {
    state: "ready",
    today,
    results,
    legacy: ((legacy.data ?? []) as Array<{ id: string; original_filename: string; storage_path: string; uploaded_at: string | null }>).map((d) => ({ id: d.id, filename: d.original_filename, storagePath: d.storage_path, uploadedAt: d.uploaded_at, category: "police_vet" as const })),
    log: ((log.data ?? []) as Array<{ at: string; action: string; actor: string | null; note: string | null; result_id: string | null }>).map((l) => ({ at: l.at, action: l.action, who: l.actor ? names.get(l.actor) ?? "Someone" : "Someone", note: l.note, resultId: l.result_id })),
    due: results.filter((r) => dueForDestruction(r, person, today)).map((r) => r.id),
    left: person.status !== "active" || Boolean(person.endDate && person.endDate < today),
  };
}

export type DueForDestruction = { staffId: string; name: string; endDate: string | null; count: number };

/** Results of people who have left, waiting for an admin to destroy them. Null when not available (not an admin, or before 0137). */
export async function getPoliceVetsDue(): Promise<DueForDestruction[] | null> {
  if (!(await canSafetyCheck())) return null;
  const supabase = createClient() as any;
  const today = nzTodayDateString();
  const res = await supabase.from("police_vet_results").select("id, staff_id, destroyed_at").is("destroyed_at", null);
  if (res.error) return null;
  const rows = (res.data ?? []) as Array<{ id: string; staff_id: string; destroyed_at: string | null }>;
  if (!rows.length) return [];
  const ids = Array.from(new Set(rows.map((r) => r.staff_id)));
  const { data: staff } = await supabase.from("staff").select("id, full_name, status, end_date").in("id", ids);
  const out: DueForDestruction[] = [];
  for (const s of (staff ?? []) as Array<{ id: string; full_name: string; status: string | null; end_date: string | null }>) {
    const mine = rows.filter((r) => r.staff_id === s.id && dueForDestruction({ destroyedAt: r.destroyed_at }, { status: s.status, endDate: s.end_date }, today));
    if (mine.length) out.push({ staffId: s.id, name: s.full_name, endDate: s.end_date, count: mine.length });
  }
  return out.sort((a, b) => (a.endDate ?? "").localeCompare(b.endDate ?? ""));
}

/** Staff with a Police vet result on file (for required documents), or null before 0137. Only says whether one exists. */
export async function policeVetOnFile(): Promise<Set<string> | null> {
  const { data, error } = await (createClient() as any).rpc("police_vet_staff_on_file");
  if (error) return null;
  return new Set(((data ?? []) as Array<string | { police_vet_staff_on_file: string }>).map((x) => (typeof x === "string" ? x : x.police_vet_staff_on_file)));
}
