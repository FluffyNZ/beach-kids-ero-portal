import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ActionItem } from "@/lib/types";
import type { ActionPriority, ActionStatusValue } from "@/lib/supabase/database.types";
import { getProfilesMap } from "./profiles";
import type { CriterionOption, TaskCriterion, TaskRow } from "@/lib/tasks/types";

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
// Tasks (the /actions page and each criterion's "Follow-up tasks" section)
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

  const [{ data: criteria }, { data: log }, profiles] = await Promise.all([
    supabase.from("ero_criteria").select("id, code, title, section_id").in("id", criterionIds),
    supabase
      .from("activity_log")
      .select("entity_id, event_type, performed_by, created_at")
      .eq("entity_type", "action")
      .in("entity_id", actionIds)
      .order("created_at", { ascending: true }),
    getProfilesMap(),
  ]);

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
    owner: r.responsible_person?.trim() ? r.responsible_person.trim() : null,
    dueDate: r.due_date ?? null,
    priority: r.priority,
    status: r.status,
    completionDate: r.completion_date ?? null,
    createdAt: r.created_at,
    createdByName: nameOf(r.created_by),
    completedByName: r.status === "completed" ? nameOf(completedBy.get(r.id)) : null,
    criterion: criterionById.get(r.criterion_id) ?? null,
  }));
}

/** Every task, open and completed. `error` is set when the list couldn't load. */
export async function getTasks(): Promise<{ tasks: TaskRow[]; error: string | null }> {
  const supabase = createClient();
  const { data, error } = await supabase.from("actions").select("*").order("created_at", { ascending: false });
  if (error) return { tasks: [], error: "Tasks couldn't be loaded. Refresh the page to try again." };
  return { tasks: await buildTaskRows(data ?? []), error: null };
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
