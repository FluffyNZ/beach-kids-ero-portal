import type { ComplianceStatus, EvidenceStatusValue } from "@/lib/supabase/database.types";

// What "needs attention" means on the ERO checklist. Every rule reads only
// what Earlydesk actually records — the assessment, the evidence status the
// manager has set, follow-up tasks and the review date — and nothing here
// changes any of them.

export type ChecklistRow = {
  id: string;
  code: string;
  title: string;
  requirement: string;
  sectionCode: string;
  sectionName: string;
  compliance: ComplianceStatus;
  evidenceStatus: EvidenceStatusValue;
  /** Files linked to this criterion (uploading a file doesn't change evidenceStatus). */
  evidenceFiles: number;
  openTasks: number;
  overdueTasks: number;
  isFlagged: boolean;
  lastReviewedAt: string | null;
  nextReviewDate: string | null;
};

export type NeedKey = "evidence" | "review" | "actions" | "not_met" | "flagged" | "not_assessed";

export const NEED_KEYS: NeedKey[] = ["evidence", "review", "actions", "not_met", "flagged", "not_assessed"];

export const NEED_META: Record<NeedKey, { label: string; filterLabel: string; definition: string }> = {
  evidence: {
    label: "Needs evidence",
    filterLabel: "needing evidence",
    definition: "Evidence recorded as Missing or Partial. Criteria marked N/A are left out.",
  },
  review: {
    label: "Review overdue",
    filterLabel: "with an overdue review",
    definition: "The next review date has passed.",
  },
  actions: {
    label: "Open actions",
    filterLabel: "with open actions",
    definition: "At least one follow-up task (shown in Tasks) is still open.",
  },
  not_met: {
    label: "Marked No or Unsure",
    filterLabel: "marked No or Unsure",
    definition: "The assessment is recorded as No or Unsure.",
  },
  flagged: {
    label: "Flagged",
    filterLabel: "that are flagged",
    definition: "Someone has flagged the criterion for attention.",
  },
  not_assessed: {
    label: "Not assessed yet",
    filterLabel: "not assessed yet",
    definition: "No assessment has been recorded.",
  },
};

export function matchesNeed(row: ChecklistRow, need: NeedKey, todayNz: string): boolean {
  switch (need) {
    case "evidence":
      return row.compliance !== "na" && (row.evidenceStatus === "missing" || row.evidenceStatus === "partial");
    case "review":
      return Boolean(row.nextReviewDate && row.nextReviewDate < todayNz);
    case "actions":
      return row.openTasks > 0;
    case "not_met":
      return row.compliance === "no" || row.compliance === "unsure";
    case "flagged":
      return row.isFlagged;
    case "not_assessed":
      return row.compliance === "not_assessed";
  }
}

export function isNeedKey(value: string | null | undefined): value is NeedKey {
  return Boolean(value && (NEED_KEYS as string[]).includes(value));
}

/** Earlydesk's own progress measure (not an ERO rating): assessment Yes or
 * N/A, and evidence Ready or Not required. */
export function isRecordedReady(row: Pick<ChecklistRow, "compliance" | "evidenceStatus">): boolean {
  return (row.compliance === "yes" || row.compliance === "na") && (row.evidenceStatus === "ready" || row.evidenceStatus === "not_required");
}

export function matchesSearch(row: ChecklistRow, q: string): boolean {
  const term = q.trim().toLowerCase();
  if (!term) return true;
  return (
    row.code.toLowerCase().includes(term) ||
    row.title.toLowerCase().includes(term) ||
    row.requirement.toLowerCase().includes(term)
  );
}

export const ASSESSMENT_LABEL: Record<ComplianceStatus, string> = {
  not_assessed: "Not assessed",
  yes: "Yes",
  no: "No",
  unsure: "Unsure",
  na: "N/A",
};

export const EVIDENCE_LABEL: Record<EvidenceStatusValue, string> = {
  missing: "Missing",
  partial: "Partial",
  ready: "Ready",
  not_required: "Not required",
};

/** "Tue 8 Dec" (year added when it isn't this year). */
export function shortDate(date: string, todayNz?: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const sameYear = todayNz ? todayNz.slice(0, 4) === date.slice(0, 4) : false;
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(",", "");
}

/** Query string for the checklist's search and filters (used to return to it). */
export function checklistQuery(state: { q?: string; section?: string; need?: string }): string {
  const params = new URLSearchParams();
  if (state.need) params.set("need", state.need);
  if (state.section) params.set("section", state.section);
  if (state.q?.trim()) params.set("q", state.q.trim());
  return params.toString();
}
