import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { resultTitle } from "@/lib/police-vets/rules";
import { isCertificated, type TeacherCertificate } from "@/lib/certificates/current";
import { loadTeacherCertificates } from "@/lib/certificates/load";
import { personSafety, type PersonSafety, type SafetyCheckRow, type WorkerType } from "@/lib/safety-checks/status";

// Staff safety checking (0134). Admin logins only: the database refuses
// everyone else too (can_safety_check()), this just says so plainly.

export type SafetyUpload = { id: string; staffId: string; filename: string; storagePath: string; uploadedAt: string; documentDate?: string | null };
export type SafetyPerson = PersonSafety & {
  name: string;
  role: string | null;
  contractType: string | null;
  isRelief: boolean;
  startDate: string | null;
  certificatedTeacher: boolean;
  documents: SafetyUpload[];
};
export type FormerSafetyRecord = { staffId: string; name: string; endDate: string | null; checks: number; uploads: number };

export type SafetyData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | { state: "ready"; today: string; people: SafetyPerson[]; former: FormerSafetyRecord[]; meName: string };

type StaffRow = { id: string; full_name: string; role: string | null; contract_type: string | null; is_relief: boolean | null; status: string; start_date: string | null; end_date: string | null };

const CHECK_COLS = "id, staff_id, kind, source, status, worker_type, completed_on, completed_by_name, next_due, outcome, document_id, notes, amends_id, amendment_reason, version, created_at";
/** With 0135's decision column; falls back to CHECK_COLS until 0135 is applied. */
const CHECK_COLS_2 = `${CHECK_COLS}, decision`;
const noDecisionColumn = (msg: string | undefined) => /decision/i.test(msg ?? "") && /column|schema cache/i.test(msg ?? "");

export async function canSafetyCheck(): Promise<boolean> {
  const me = (await getCurrentProfile()) as { role?: string | null; active?: boolean | null } | null;
  return Boolean(me && me.role === "admin" && me.active !== false);
}

/**
 * A certificated teacher (the Teaching Council checks their Police vet):
 * Qualified, and, once their registration records are set up (0140), a
 * practising certificate on file that hasn't expired. Before that, the old
 * rule: the registration box on their Qualifications record is filled in.
 */
function certificatedFrom(q: { qualification_status: string | null; registration_status: string | null } | null | undefined, t: TeacherCertificate | null | undefined): boolean {
  if (q?.qualification_status !== "qualified") return false;
  if (t?.source === "records") return isCertificated(t);
  return Boolean(q.registration_status?.trim());
}

/** Everyone's safety checking, or one person's (staffId). */
export async function getSafetyData(staffId?: string): Promise<SafetyData> {
  const me = (await getCurrentProfile()) as { role?: string | null; active?: boolean | null; full_name?: string | null } | null;
  if (!me || me.role !== "admin" || me.active === false) return { state: "not_authorised" };
  const supabase = createClient();
  const today = nzTodayDateString();
  const q = (table: string, cols: string, col = "staff_id") => {
    const base = supabase.from(table).select(cols) as any;
    return staffId ? base.eq(col, staffId) : base;
  };
  const [staffRes, qualRes, checksFirst, peopleRes, docsRes, teacherCerts] = await Promise.all([
    q("staff", "id, full_name, role, contract_type, is_relief, status, start_date, end_date", "id"),
    q("staff_qualifications", "staff_id, qualification_status, registration_status"),
    q("safety_checks", CHECK_COLS_2),
    q("safety_check_people", "staff_id, worker_type, reason"),
    q("staff_documents", "id, staff_id, original_filename, storage_path, uploaded_at, document_date").eq("category", "safety_check"),
    loadTeacherCertificates(supabase, today, staffId).catch(() => null),
  ]);
  const checksRes = checksFirst.error && noDecisionColumn(checksFirst.error.message) ? await q("safety_checks", CHECK_COLS) : checksFirst;
  if (checksRes.error || peopleRes.error) {
    const msg = `${checksRes.error?.message ?? ""} ${peopleRes.error?.message ?? ""}`;
    if (/safety_check|does not exist|schema cache/i.test(msg)) return { state: "needs_update" };
    return { state: "error", message: msg.trim() };
  }
  if (staffRes.error || docsRes.error) return { state: "error", message: staffRes.error?.message ?? docsRes.error?.message ?? "Couldn't read staff" };

  const staff = (staffRes.data ?? []) as StaffRow[];
  const quals = new Map(((qualRes.data ?? []) as Array<{ staff_id: string; qualification_status: string | null; registration_status: string | null }>).map((q) => [q.staff_id, q]));
  const rows = (checksRes.data ?? []) as SafetyCheckRow[];
  const people = new Map(((peopleRes.data ?? []) as Array<{ staff_id: string; worker_type: WorkerType; reason: string | null }>).map((p) => [p.staff_id, p]));
  const docs = ((docsRes.data ?? []) as Array<{ id: string; staff_id: string; original_filename: string; storage_path: string; uploaded_at: string; document_date?: string | null }>).map(
    (d): SafetyUpload => ({ id: d.id, staffId: d.staff_id, filename: d.original_filename, storagePath: d.storage_path, uploadedAt: d.uploaded_at, documentDate: d.document_date ?? null }),
  );

  const result: SafetyPerson[] = staff
    .filter((s) => s.status === "active")
    .map((s) => {
      const q = quals.get(s.id);
      const certificatedTeacher = certificatedFrom(q, teacherCerts?.get(s.id));
      const mine = docs.filter((d) => d.staffId === s.id);
      const p = people.get(s.id);
      return {
        ...personSafety({ staffId: s.id, rows, workerType: p?.worker_type ?? null, workerReason: p?.reason ?? null, uploads: mine.length, certificatedTeacher, today }),
        name: s.full_name,
        role: s.role,
        contractType: s.contract_type,
        isRelief: Boolean(s.is_relief),
        startDate: s.start_date,
        certificatedTeacher,
        documents: mine,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // Former staff whose records are due for secure destruction (nothing is deleted here).
  const former: FormerSafetyRecord[] = staff
    .filter((s) => s.status !== "active")
    .map((s) => ({ staffId: s.id, name: s.full_name, endDate: s.end_date, checks: rows.filter((r) => r.staff_id === s.id).length, uploads: docs.filter((d) => d.staffId === s.id).length }))
    .filter((f) => f.checks + f.uploads > 0)
    .sort((a, b) => (a.endDate ?? "").localeCompare(b.endDate ?? ""));

  return { state: "ready", today, people: result, former, meName: me.full_name ?? "" };
}

// ---------------------------------------------------------------------------
// One checklist (stage 2, 0135)
// ---------------------------------------------------------------------------

/** A document on the profile, or a Police vet result in protected storage (`protectedResult`: opened through its own logged link). */
export type ChecklistDoc = { id: string; category: string; filename: string; storagePath: string; uploadedAt: string | null; protectedResult?: boolean };
export type SafetyChecklistData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "not_found" }
  | {
      state: "ready";
      today: string;
      meName: string;
      check: { id: string; kind: "initial" | "periodic" | "early_recheck"; status: "in_progress" | "completed" | "abandoned"; version: number; answers: unknown; createdAt: string; completedOn: string | null; documentId: string | null };
      person: {
        staffId: string; name: string; role: string | null; director: boolean; certificated: boolean; workerType: WorkerType; lastCheckOn: string | null;
        /** Their practising certificate (Teaching Council registration, 0140), or what their notes say if not moved yet. */
        registration?: TeacherCertificate | null;
      };
      documents: ChecklistDoc[];
    };

export async function getSafetyChecklist(staffId: string, checkId: string): Promise<SafetyChecklistData> {
  const me = (await getCurrentProfile()) as { role?: string | null; active?: boolean | null; full_name?: string | null } | null;
  if (!me || me.role !== "admin" || me.active === false) return { state: "not_authorised" };
  const supabase = createClient() as any;
  const [checkRes, staffRes, qualRes, personRes, docsRes, priorRes, vetsRes, teacherCerts] = await Promise.all([
    supabase.from("safety_checks").select("id, staff_id, kind, status, version, answers, created_at, completed_on, document_id, decision").eq("id", checkId).eq("staff_id", staffId).maybeSingle(),
    supabase.from("staff").select("id, full_name, role, contract_type").eq("id", staffId).maybeSingle(),
    supabase.from("staff_qualifications").select("qualification_status, registration_status").eq("staff_id", staffId).maybeSingle(),
    supabase.from("safety_check_people").select("worker_type").eq("staff_id", staffId).maybeSingle(),
    supabase.from("staff_documents").select("id, category, original_filename, storage_path, uploaded_at").eq("staff_id", staffId).order("uploaded_at", { ascending: false }),
    supabase.from("safety_checks").select("id, kind, status, completed_on, amends_id").eq("staff_id", staffId).eq("status", "completed"),
    supabase.from("police_vet_results").select("id, kind, country, vet_date, reference, uploaded_at").eq("staff_id", staffId).is("destroyed_at", null),
    loadTeacherCertificates(supabase, nzTodayDateString(), staffId).catch(() => null),
  ]);
  if (checkRes.error) return /decision|safety_check|does not exist|schema cache/i.test(checkRes.error.message) ? { state: "needs_update" } : { state: "not_found" };
  const c = checkRes.data;
  const s = staffRes.data;
  if (!c || !s || (c.kind !== "initial" && c.kind !== "periodic" && c.kind !== "early_recheck")) return { state: "not_found" };
  const q = qualRes.data as { qualification_status: string | null; registration_status: string | null } | null;
  const prior = ((priorRes.data ?? []) as Array<{ id: string; kind: string; completed_on: string | null; amends_id: string | null }>);
  const amended = new Set(prior.map((r) => r.amends_id).filter(Boolean));
  const lastCheckOn =
    prior
      .filter((r) => r.id !== c.id && r.kind !== "overseas_convictions" && !amended.has(r.id) && r.completed_on)
      .map((r) => r.completed_on as string)
      .sort()
      .pop() ?? null;
  return {
    state: "ready",
    today: nzTodayDateString(),
    meName: me.full_name ?? "",
    check: { id: c.id, kind: c.kind, status: c.status, version: c.version, answers: c.answers, createdAt: c.created_at, completedOn: c.completed_on, documentId: c.document_id },
    person: {
      staffId,
      name: s.full_name,
      role: s.role,
      director: s.contract_type === "director",
      certificated: certificatedFrom(q, teacherCerts?.get(staffId)),
      registration: teacherCerts?.get(staffId) ?? null,
      workerType: (personRes.data?.worker_type as WorkerType | undefined) ?? "core",
      lastCheckOn,
    },
    documents: [
      // Police vet results in protected storage (0137) come first for the Police vet and overseas steps.
      ...((vetsRes.error ? [] : vetsRes.data ?? []) as Array<{ id: string; kind: "nz_police" | "overseas_certificate"; country: string | null; vet_date: string | null; reference: string | null; uploaded_at: string }>).map((v) => ({
        id: v.id,
        category: v.kind === "overseas_certificate" ? "overseas_police_certificate" : "police_vet",
        filename: `${resultTitle({ kind: v.kind, vetDate: v.vet_date, country: v.country, reference: v.reference })} (protected)`,
        storagePath: "",
        uploadedAt: v.uploaded_at ?? null,
        protectedResult: true,
      })),
      ...((docsRes.data ?? []) as Array<{ id: string; category: string; original_filename: string; storage_path: string; uploaded_at: string }>).map((d) => ({
        id: d.id,
        category: d.category,
        filename: d.original_filename,
        storagePath: d.storage_path,
        uploadedAt: d.uploaded_at ?? null,
      })),
    ],
  };
}

/** Staff with a completed safety check recorded (0150), so "Safety Checking"
 * counts as on file without a PDF. Management logins; says only whether one
 * exists. null before 0150 is applied (then only uploaded files count). */
export async function safetyCheckOnFile(): Promise<Set<string> | null> {
  const { data, error } = await (createClient() as any).rpc("safety_check_staff_on_file");
  if (error) return null;
  return new Set(((data ?? []) as Array<string | { safety_check_staff_on_file: string }>).map((x) => (typeof x === "string" ? x : x.safety_check_staff_on_file)));
}
