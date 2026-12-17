// Safety checking, stage 4: the centre register. One row per current staff
// member, worded the same on screen and in the PDF. Pure: it only reads the
// statuses worked out in status.ts, so it never decides anyone is safe.

import { DECISION_LABEL, OUTCOME_LABEL, OVERSEAS_EXISTING_DEADLINE, STATUS_LABEL, reminderWords, summaryCounts, type PersonSafety, type SafetyStatus } from "@/lib/safety-checks/status";

export type RegisterPerson = PersonSafety & {
  name: string;
  role: string | null;
  certificatedTeacher: boolean;
  documents: Array<{ id: string }>;
};

export type RegisterRow = {
  staffId: string;
  name: string;
  role: string;
  worker: string;
  status: SafetyStatus;
  statusText: string;
  /** "Due in 26 days", "Overdue by 3 days", "Check in progress" and the like. */
  statusNote: string;
  lastCompleted: string;
  checkType: string;
  completedBy: string;
  nextDue: string;
  overseas: string;
  decision: string;
  /** The completed check has its document (or signed PDF) on the profile. */
  record: string;
  needsReview: boolean;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortDate(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

export function registerRow(p: RegisterPerson): RegisterRow {
  const c = p.current;
  const notes: string[] = [];
  if (p.reminder && p.daysLeft !== null) notes.push(reminderWords(p.reminder, p.daysLeft));
  if (p.status === "needs_review" && !p.notSuitable) notes.push("Upload on file, no dated check recorded");
  if (p.notSuitable) notes.push("Latest decision: Not suitable");
  if (p.inProgress) notes.push(`${p.inProgress.kind === "initial" ? "Initial check" : p.inProgress.kind === "early_recheck" ? "Early recheck" : "Recheck"} in progress`);
  const overseas = p.overseasByTeachingCouncil
    ? "Teaching Council (certificated teacher)"
    : p.workerType === "non_core"
      ? "Not required (non-core)"
      : p.overseas
        ? `${OUTCOME_LABEL[p.overseas.outcome!]} · ${shortDate(p.overseas.completed_on)}`
        : `Not yet considered (due by ${shortDate(OVERSEAS_EXISTING_DEADLINE)})`;
  return {
    staffId: p.staffId,
    name: p.name,
    role: p.role ?? "",
    worker: p.workerType === "core" ? "Core" : `Non-core${p.workerReason ? `: ${p.workerReason}` : ""}`,
    status: p.status,
    statusText: p.notSuitable ? "Needs review" : STATUS_LABEL[p.status],
    statusNote: notes.join(" · "),
    lastCompleted: shortDate(c?.completed_on),
    checkType: c ? `${c.kind === "initial" ? "Initial check" : c.kind === "early_recheck" ? "Early recheck" : "Recheck"} (${c.source === "recorded" ? "paper" : "Earlydesk"})` : "—",
    completedBy: c?.completed_by_name ?? "—",
    nextDue: p.notSuitable ? "—" : shortDate(c?.next_due),
    overseas,
    decision: c?.decision ? DECISION_LABEL[c.decision] : c ? "Paper check" : "—",
    record: c ? (c.document_id && p.documents.some((d) => d.id === c.document_id) ? "On profile" : "Not linked") : "—",
    needsReview: p.needsManagementReview,
  };
}

/** Overdue first, then missing, needs review, due soon, current; by name within each. */
const ORDER: Record<SafetyStatus, number> = { overdue: 0, missing: 1, needs_review: 2, due_soon: 3, current: 4 };

export function registerRows(people: RegisterPerson[], sort: "status" | "name" = "name"): RegisterRow[] {
  const rows = people.map(registerRow);
  return rows.sort((a, b) => (sort === "status" ? ORDER[a.status] - ORDER[b.status] : 0) || a.name.localeCompare(b.name));
}

export function registerSummary(people: RegisterPerson[]) {
  const c = summaryCounts(people);
  return { total: people.length, ...c };
}
