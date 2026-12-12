import "server-only";
import { taskCategoryOf } from "@/lib/tasks/organise";
import { createClient } from "@/lib/supabase/server";
import type { ActionItem } from "@/lib/types";
import type { ActionPriority, ActionStatusValue } from "@/lib/supabase/database.types";
import { getProfilesMap } from "./profiles";
import type { CriterionOption, TaskCriterion, TaskOrganiseOptions, TaskPhoto, TaskRow } from "@/lib/tasks/types";
import { taskPhotoUrl } from "@/lib/tasks/quick";

export async function getActionsForCriterion(criterionId: string): Promise<ActionItem[]> {
  const supabase = createClient();
  const { data: rows } = await supabase
    .from("actions")
    .select("*")
    .eq("criterion_id", criterionId)
    .order("created_at", { ascending: false });

  return (rows ?? []).map((r) => ({
    id: r.id,
    criterion_id: r.criterion_id,
    criterion_code: "",
    criterion_title: "",
    section_code: "",
    description: r.description,
    responsible_person: r.responsible_person,
    due_date: r.due_date,
    priority: r.priority,
    status: r.status,
    completion_date: r.completion_date,
    created_at: r.created_at,
  }));
}

export type ActionFilters = {
  status?: ActionStatusValue | "overdue" | "due_soon";
  priority?: ActionPriority;
  sectionCode?: string;
  responsiblePerson?: string;
};

export async function getActionsList(filters?: ActionFilters): Promise<ActionItem[]> {
  const supabase = createClient();

  let query = supabase.from("actions").select("*").order("due_date", { ascending: true, nullsFirst: false });

  if (filters?.priority) query = query.eq("priority", filters.priority);
  if (filters?.responsiblePerson) query = query.eq("responsible_person", filters.responsiblePerson);
  if (filters?.status && filters.status !== "overdue" && filters.status !== "due_soon") {
    query = query.eq("status", filters.status);
  }

  const { data: rows } = await query;
  if (!rows || rows.length === 0) return [];

  const criterionIds = Array.from(new Set(rows.map((r) => r.criterion_id)));
  const { data: criteria } = await supabase
    .from("ero_criteria")
    .select("id, code, title, section_id")
    .in("id", criterionIds);

  const sectionIds = Array.from(new Set((criteria ?? []).map((c) => c.section_id)));
  const { data: sections } = await supabase.from("ero_sections").select("id, code").in("id", sectionIds);

  const sectionCodeById = new Map((sections ?? []).map((s) => [s.id, s.code]));
  const criterionById = new Map((criteria ?? []).map((c) => [c.id, c]));

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let items: ActionItem[] = rows.map((r) => {
    const criterion = criterionById.get(r.criterion_id);
    return {
      id: r.id,
      criterion_id: r.criterion_id,
      criterion_code: criterion?.code ?? "—",
      criterion_title: criterion?.title ?? "",
      section_code: criterion ? sectionCodeById.get(criterion.section_id) ?? "" : "",
      description: r.description,
      responsible_person: r.responsible_person,
      due_date: r.due_date,
      priority: r.priority,
      status: r.status,
      completion_date: r.completion_date,
      created_at: r.created_at,
    };
  });

  if (filters?.sectionCode) {
    items = items.filter((a) => a.section_code === filters.sectionCode);
  }

  if (filters?.status === "overdue") {
    items = items.filter(
      (a) => a.status !== "completed" && a.due_date !== null && new Date(a.due_date) < today
    );
  }

  if (filters?.status === "due_soon") {
    const in14 = new Date(today);
    in14.setDate(in14.getDate() + 14);
    items = items.filter(
      (a) =>
        a.status !== "completed" &&
        a.due_date !== null &&
        new Date(a.due_date) >= today &&
        new Date(a.due_date) <= in14
    );
  }

  return items;
}

// ---------------------------------------------------------------------------
// Tasks (the /tasks page and each criterion's "Follow-up tasks" section)
// ---------------------------------------------------------------------------
//
// Both places read the same `actions` rows through buildTaskRows, so a task
// completed in one shows as completed in the other. Who completed a task
// comes from the existing activity_log entries (action_completed), which
// is also where reopen/delete events are recorded — nothing is overwritten.

async function buildTaskRows(rows: any[]): Promise<TaskRow[]> {
  if (rows.length === 0) return [];
  const supabase = createClient();
  const criterionIds = Array.from(new Set(rows.map((r) => r.criterion_id)));
  const actionIds = rows.map((r) => r.id);

  const staffIds = Array.from(new Set(rows.map((r) => r.assigned_staff_id).filter(Boolean)));
  const roomIds = Array.from(new Set(rows.map((r) => r.room_id).filter(Boolean)));
  const [{ data: criteria }, { data: log }, profiles, photoRes, staffRes, roomRes] = await Promise.all([
    criterionIds.filter(Boolean).length
      ? supabase.from("ero_criteria").select("id, code, title, section_id").in("id", criterionIds.filter(Boolean))
      : Promise.resolve({ data: [] as any[] }),
    supabase
      .from("activity_log")
      .select("entity_id, event_type, performed_by, created_at")
      .eq("entity_type", "action")
      .in("entity_id", actionIds)
      .order("created_at", { ascending: true }),
    getProfilesMap(),
    // Photos (0086) — before that migration there are none.
    supabase.from("action_photos").select("id, action_id, captured_at, created_at").in("action_id", actionIds).order("created_at", { ascending: true }),
    staffIds.length ? supabase.from("staff").select("id, full_name").in("id", staffIds) : Promise.resolve({ data: [] as any[] }),
    roomIds.length ? supabase.from("roster_rooms").select("id, name").in("id", roomIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const photosByAction = new Map<string, TaskPhoto[]>();
  ((photoRes as any).error ? [] : ((photoRes as any).data ?? [])).forEach((p: any) => {
    const photo: TaskPhoto = { id: p.id, url: taskPhotoUrl(p.id), thumbUrl: taskPhotoUrl(p.id, true), capturedAt: p.captured_at ?? null, createdAt: p.created_at };
    photosByAction.set(p.action_id, [...(photosByAction.get(p.action_id) ?? []), photo]);
  });
  const staffName = new Map<string, string>((((staffRes as any).data ?? []) as any[]).map((x) => [x.id, x.full_name]));
  const roomName = new Map<string, string>((((roomRes as any).data ?? []) as any[]).map((x) => [x.id, x.name]));

  const sectionIds = Array.from(new Set((criteria ?? []).map((c: any) => c.section_id)));
  const { data: sections } = sectionIds.length
    ? await supabase.from("ero_sections").select("id, code, name").in("id", sectionIds)
    : { data: [] as any[] };

  const sectionById = new Map<string, any>((sections ?? []).map((s: any) => [s.id, s] as [string, any]));
  const criterionById = new Map<string, TaskCriterion>(
    (criteria ?? []).map((c: any): [string, TaskCriterion] => {
      const section: any = sectionById.get(c.section_id);
      return [c.id, { id: c.id, code: c.code, title: c.title, sectionCode: section?.code ?? "", sectionName: section?.name ?? "" }];
    })
  );

  // Latest completion per action (a reopen clears it).
  const completedBy = new Map<string, string | null>();
  (log ?? []).forEach((e: any) => {
    if (e.event_type === "action_completed") completedBy.set(e.entity_id, e.performed_by ?? null);
    if (e.event_type === "action_reopened") completedBy.delete(e.entity_id);
  });
  const nameOf = (id: string | null | undefined) => (id ? profiles.get(id)?.full_name ?? null : null);

  return rows.map((r) => ({
    id: r.id,
    description: r.description ?? "",
    owner: (r.assigned_staff_id && staffName.get(r.assigned_staff_id)) || (r.responsible_person?.trim() ? r.responsible_person.trim() : null),
    dueDate: r.due_date ?? null,
    priority: r.priority,
    status: r.status,
    completionDate: r.completion_date ?? null,
    createdAt: r.created_at,
    createdByName: nameOf(r.created_by),
    completedByName: r.status === "completed" ? nameOf(completedBy.get(r.id)) : null,
    criterion: r.criterion_id ? criterionById.get(r.criterion_id) ?? null : null,
    inInbox: r.in_inbox === true,
    source: r.source === "quick" ? "quick" : null,
    notes: r.notes ?? null,
    assignedStaffId: r.assigned_staff_id ?? null,
    roomId: r.room_id ?? null,
    roomName: r.room_id ? roomName.get(r.room_id) ?? null : null,
    area: r.area ?? null,
    category: taskCategoryOf(r.category),
    photos: photosByAction.get(r.id) ?? [],
  }));
}

/** Staff and rooms for organising a task, and how many logins can see tasks. */
export async function getTaskOrganiseOptions(): Promise<TaskOrganiseOptions> {
  const supabase = createClient();
  const [staff, rooms, profiles] = await Promise.all([
    supabase.from("staff").select("id, full_name").eq("status", "active").order("full_name"),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    supabase.from("profiles").select("id"),
  ]);
  return {
    staff: ((staff.data ?? []) as any[]).map((s) => ({ id: s.id, name: s.full_name })),
    rooms: ((rooms.data ?? []) as any[]).map((r) => ({ id: r.id, name: r.name })),
    viewerCount: (profiles.data ?? []).length,
  };
}

/** Every task, open and completed. `error` is set when the list couldn't load. */
export async function getTasks(): Promise<{ tasks: TaskRow[]; error: string | null }> {
  const supabase = createClient();
  const { data, error } = await supabase.from("actions").select("*").order("created_at", { ascending: false });
  if (error) return { tasks: [], error: "Tasks couldn't be loaded. Refresh the page to try again." };
  return { tasks: await buildTaskRows(data ?? []), error: null };
}

/** One task (null if it doesn't exist or can't be seen). */
export async function getTaskById(id: string): Promise<TaskRow | null> {
  const supabase = createClient();
  const { data } = await supabase.from("actions").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  return (await buildTaskRows([data]))[0] ?? null;
}

/** The tasks raised against one criterion (newest first). */
export async function getTasksForCriterion(criterionId: string): Promise<TaskRow[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("actions")
    .select("*")
    .eq("criterion_id", criterionId)
    .order("created_at", { ascending: false });
  return buildTaskRows(data ?? []);
}

/** Criteria for the "Which criterion is this for?" picker, in checklist order. */
export async function getCriterionOptions(): Promise<CriterionOption[]> {
  const supabase = createClient();
  const [{ data: sections }, { data: criteria }] = await Promise.all([
    supabase.from("ero_sections").select("id, code, name, sort_order").order("sort_order"),
    supabase.from("ero_criteria").select("id, code, title, section_id, sort_order").order("sort_order"),
  ]);
  const order = new Map<string, number>((sections ?? []).map((s: any, i: number) => [s.id, i] as [string, number]));
  const byId = new Map<string, any>((sections ?? []).map((s: any) => [s.id, s] as [string, any]));
  return (criteria ?? [])
    .slice()
    .sort((a: any, b: any) => (order.get(a.section_id) ?? 999) - (order.get(b.section_id) ?? 999) || (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((c: any) => {
      const s: any = byId.get(c.section_id);
      return { id: c.id, code: c.code, title: c.title, sectionCode: s?.code ?? "", sectionName: s?.name ?? "" };
    });
}
