import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "./profiles";
import {
  DEFAULT_ASSESSMENT,
  type Assessment,
  type CriterionWithAssessment,
  type SectionWithCriteria,
} from "@/lib/types";
import type { ChecklistRow } from "@/lib/checklist/attention";

export async function getSectionsWithCriteria(options?: {
  search?: string;
  section?: string;
  flaggedOnly?: boolean;
}): Promise<SectionWithCriteria[]> {
  const supabase = createClient();

  let sectionsQuery = supabase.from("ero_sections").select("*").order("sort_order");
  if (options?.section) {
    sectionsQuery = sectionsQuery.eq("code", options.section);
  }

  let criteriaQuery = supabase.from("ero_criteria").select("*").order("sort_order");
  if (options?.search && options.search.trim().length > 0) {
    const term = options.search.trim();
    criteriaQuery = criteriaQuery.or(
      `code.ilike.%${term}%,title.ilike.%${term}%,official_requirement.ilike.%${term}%`
    );
  }

  const [{ data: sections }, { data: criteria }, { data: assessments }, { data: links }, { data: openActions }] =
    await Promise.all([
      sectionsQuery,
      criteriaQuery,
      supabase.from("criterion_assessments").select("*"),
      supabase.from("evidence_criteria_links").select("criterion_id"),
      supabase.from("actions").select("criterion_id").neq("status", "completed"),
    ]);

  const profiles = await getProfilesMap();

  const assessmentByCriterion = new Map<string, Assessment>();
  (assessments ?? []).forEach((a) => {
    assessmentByCriterion.set(a.criterion_id, {
      criterion_id: a.criterion_id,
      compliance_status: a.compliance_status,
      evidence_status: a.evidence_status,
      management_notes: a.management_notes,
      is_flagged: a.is_flagged,
      flag_notes: a.flag_notes,
      last_reviewed_at: a.last_reviewed_at,
      next_review_date: a.next_review_date,
      reviewed_by_name: a.reviewed_by ? profiles.get(a.reviewed_by)?.full_name ?? null : null,
      updated_at: a.updated_at,
    });
  });

  const evidenceCountByCriterion = new Map<string, number>();
  (links ?? []).forEach((l) => {
    evidenceCountByCriterion.set(l.criterion_id, (evidenceCountByCriterion.get(l.criterion_id) ?? 0) + 1);
  });

  const openActionsByCriterion = new Map<string, number>();
  (openActions ?? []).forEach((a) => {
    openActionsByCriterion.set(a.criterion_id, (openActionsByCriterion.get(a.criterion_id) ?? 0) + 1);
  });

  const criteriaBySection = new Map<string, CriterionWithAssessment[]>();
  (criteria ?? []).forEach((c) => {
    const enriched: CriterionWithAssessment = {
      ...c,
      assessment: assessmentByCriterion.get(c.id) ?? { criterion_id: c.id, ...DEFAULT_ASSESSMENT },
      evidence_count: evidenceCountByCriterion.get(c.id) ?? 0,
      open_actions_count: openActionsByCriterion.get(c.id) ?? 0,
    };
    if (options?.flaggedOnly && !enriched.assessment.is_flagged) return;
    const bucket = criteriaBySection.get(c.section_id) ?? [];
    bucket.push(enriched);
    criteriaBySection.set(c.section_id, bucket);
  });

  return (sections ?? []).map((s) => ({
    ...s,
    criteria: criteriaBySection.get(s.id) ?? [],
  }));
}

export async function getFlaggedCriteriaCount(): Promise<number> {
  const supabase = createClient();
  const { count } = await supabase
    .from("criterion_assessments")
    .select("id", { count: "exact", head: true })
    .eq("is_flagged", true);
  return count ?? 0;
}

export async function getCriterionByCode(code: string): Promise<{
  criterion: CriterionWithAssessment;
  section: { id: string; code: string; name: string };
} | null> {
  const supabase = createClient();

  const { data: criterion } = await supabase
    .from("ero_criteria")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (!criterion) return null;

  const [{ data: section }, { data: assessment }, { data: links }, { data: openActions }] = await Promise.all([
    supabase.from("ero_sections").select("id, code, name").eq("id", criterion.section_id).maybeSingle(),
    supabase.from("criterion_assessments").select("*").eq("criterion_id", criterion.id).maybeSingle(),
    supabase.from("evidence_criteria_links").select("id").eq("criterion_id", criterion.id),
    supabase.from("actions").select("id").eq("criterion_id", criterion.id).neq("status", "completed"),
  ]);

  const profiles = await getProfilesMap();

  const enrichedAssessment: Assessment = assessment
    ? {
        criterion_id: assessment.criterion_id,
        compliance_status: assessment.compliance_status,
        evidence_status: assessment.evidence_status,
        management_notes: assessment.management_notes,
        is_flagged: assessment.is_flagged,
        flag_notes: assessment.flag_notes,
        last_reviewed_at: assessment.last_reviewed_at,
        next_review_date: assessment.next_review_date,
        reviewed_by_name: assessment.reviewed_by
          ? profiles.get(assessment.reviewed_by)?.full_name ?? null
          : null,
        updated_at: assessment.updated_at,
      }
    : { criterion_id: criterion.id, ...DEFAULT_ASSESSMENT };

  return {
    criterion: {
      ...criterion,
      assessment: enrichedAssessment,
      evidence_count: links?.length ?? 0,
      open_actions_count: openActions?.length ?? 0,
    },
    section: section ?? { id: criterion.section_id, code: "", name: "" },
  };
}

// ---------------------------------------------------------------------------
// Checklist overview (the /checklist page)
// ---------------------------------------------------------------------------

/** Every criterion with what's recorded against it, in checklist order. */
export async function getChecklistRows(todayNz: string): Promise<{ rows: ChecklistRow[]; error: string | null }> {
  const supabase = createClient();
  const [sections, criteria, assessments, links, actions] = await Promise.all([
    supabase.from("ero_sections").select("id, code, name, sort_order").order("sort_order"),
    supabase.from("ero_criteria").select("id, section_id, code, title, official_requirement, sort_order").order("sort_order"),
    supabase.from("criterion_assessments").select("criterion_id, compliance_status, evidence_status, is_flagged, last_reviewed_at, next_review_date"),
    supabase.from("evidence_criteria_links").select("criterion_id"),
    supabase.from("actions").select("criterion_id, due_date").neq("status", "completed"),
  ]);
  if (sections.error || criteria.error) {
    return { rows: [], error: "The checklist couldn’t be loaded. Refresh the page to try again." };
  }

  const sectionOrder = new Map<string, number>();
  const sectionById = new Map<string, { code: string; name: string }>();
  (sections.data ?? []).forEach((s: any, i: number) => {
    sectionOrder.set(s.id, i);
    sectionById.set(s.id, { code: s.code, name: s.name });
  });
  const assessmentBy = new Map<string, any>((assessments.data ?? []).map((a: any) => [a.criterion_id, a] as [string, any]));
  const files = new Map<string, number>();
  (links.data ?? []).forEach((l: any) => files.set(l.criterion_id, (files.get(l.criterion_id) ?? 0) + 1));
  const open = new Map<string, { open: number; overdue: number }>();
  (actions.data ?? []).forEach((a: any) => {
    const t = open.get(a.criterion_id) ?? { open: 0, overdue: 0 };
    t.open += 1;
    if (a.due_date && a.due_date < todayNz) t.overdue += 1;
    open.set(a.criterion_id, t);
  });

  const rows = (criteria.data ?? [])
    .slice()
    .sort((a: any, b: any) => (sectionOrder.get(a.section_id) ?? 99) - (sectionOrder.get(b.section_id) ?? 99) || (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((c: any): ChecklistRow => {
      const a = assessmentBy.get(c.id);
      const section = sectionById.get(c.section_id);
      return {
        id: c.id,
        code: c.code,
        title: c.title,
        requirement: c.official_requirement ?? "",
        sectionCode: section?.code ?? "",
        sectionName: section?.name ?? "",
        compliance: a?.compliance_status ?? DEFAULT_ASSESSMENT.compliance_status,
        evidenceStatus: a?.evidence_status ?? DEFAULT_ASSESSMENT.evidence_status,
        evidenceFiles: files.get(c.id) ?? 0,
        openTasks: open.get(c.id)?.open ?? 0,
        overdueTasks: open.get(c.id)?.overdue ?? 0,
        isFlagged: Boolean(a?.is_flagged),
        lastReviewedAt: a?.last_reviewed_at ?? null,
        nextReviewDate: a?.next_review_date ?? null,
      };
    });
  return { rows, error: null };
}

export type CriterionHistoryEntry = {
  id: string;
  at: string;
  eventType: string;
  description: string;
  byName: string | null;
};

/** The criterion's activity log (assessment, evidence, flag, review and task events), newest first. */
export async function getCriterionHistory(criterionId: string, limit = 50): Promise<CriterionHistoryEntry[]> {
  const supabase = createClient();
  const [{ data }, profiles] = await Promise.all([
    supabase
      .from("activity_log")
      .select("id, created_at, event_type, description, performed_by")
      .eq("criterion_id", criterionId)
      .order("created_at", { ascending: false })
      .limit(limit),
    getProfilesMap(),
  ]);
  return (data ?? []).map((e: any) => ({
    id: e.id,
    at: e.created_at,
    eventType: e.event_type,
    description: e.description ?? "",
    byName: e.performed_by ? profiles.get(e.performed_by)?.full_name ?? null : null,
  }));
}
