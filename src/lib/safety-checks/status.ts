// Staff safety checking, stage 1: who is current, due, overdue or missing,
// worked out from the recorded checks. Pure (no database access), so every
// rule is tested on its own. Never decides anyone is safe to work with
// children: it only reads dates that a person recorded.

export type SafetyKind = "initial" | "periodic" | "early_recheck" | "overseas_convictions";
export type WorkerType = "core" | "non_core";

export type SafetyCheckRow = {
  id: string;
  staff_id: string;
  kind: SafetyKind;
  source: "recorded" | "questionnaire";
  status: "in_progress" | "completed" | "abandoned";
  worker_type: WorkerType;
  completed_on: string | null;
  completed_by_name: string | null;
  next_due: string | null;
  outcome: "none_found" | "conviction_found" | "not_applicable" | null;
  document_id: string | null;
  notes: string | null;
  amends_id: string | null;
  amendment_reason: string | null;
  version: number;
  created_at: string;
  /** Checklists completed in Earlydesk (0135); empty for checks recorded from paper. */
  decision?: SafetyDecision | null;
};
export type SafetyDecision = "suitable" | "suitable_conditions" | "not_suitable";

export const DECISION_LABEL: Record<SafetyDecision, string> = {
  suitable: "Suitable",
  suitable_conditions: "Suitable with conditions",
  not_suitable: "Not suitable",
};

export type SafetyStatus = "current" | "due_soon" | "overdue" | "needs_review" | "missing";
export type ReminderBand = 90 | 60 | 30 | 7 | "overdue";

export type HistoryEntry = SafetyCheckRow & { state: "current" | "historical" | "amended" };

export type PersonSafety = {
  staffId: string;
  workerType: WorkerType;
  workerReason: string | null;
  /** The newest completed initial or three-yearly check that hasn't been corrected. */
  current: SafetyCheckRow | null;
  /** Every initial and three-yearly check, newest first, corrections included. */
  history: HistoryEntry[];
  /** The newest overseas-convictions record (not corrected), and every one. */
  overseas: SafetyCheckRow | null;
  overseasHistory: HistoryEntry[];
  inProgress: SafetyCheckRow | null;
  /** Safety Checking documents uploaded for this person. */
  uploads: number;
  status: SafetyStatus;
  /** Days until the next check is due (negative when overdue); null with no current check. */
  daysLeft: number | null;
  reminder: ReminderBand | null;
  /** A core worker whose overseas convictions haven't been considered yet. */
  overseasOutstanding: boolean;
  /** Certificated teacher: the Teaching Council considers overseas convictions. */
  overseasByTeachingCouncil: boolean;
  needsManagementReview: boolean;
  /** The newest check recorded the decision "Not suitable". */
  notSuitable: boolean;
};

/** From this date overseas convictions are considered for new core workers. */
export const OVERSEAS_FROM = "2026-10-24";
/** By this date for every existing core worker. */
export const OVERSEAS_EXISTING_DEADLINE = "2027-04-24";
export const DUE_SOON_DAYS = 90;

export const KIND_LABEL: Record<SafetyKind, string> = {
  initial: "Initial check",
  periodic: "Three-yearly recheck",
  early_recheck: "Early recheck",
  overseas_convictions: "Overseas convictions",
};

export const STATUS_LABEL: Record<SafetyStatus, string> = {
  current: "Current",
  due_soon: "Due soon",
  overdue: "Overdue",
  needs_review: "Needs review",
  missing: "Missing",
};

export const OUTCOME_LABEL: Record<NonNullable<SafetyCheckRow["outcome"]>, string> = {
  none_found: "No equivalent overseas conviction",
  conviction_found: "Equivalent conviction found: core worker exemption needed",
  not_applicable: "Hasn't lived overseas",
};

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Three years after a completed check (the same rule as the database). */
export function nextDueFrom(completedOn: string): string {
  const [y, m, d] = completedOn.split("-").map(Number);
  const due = new Date(Date.UTC(y + 3, m - 1, d));
  // 29 February → 28 February three years on, as Postgres does for date + interval '3 years'.
  if (due.getUTCMonth() !== m - 1) return `${y + 3}-${String(m).padStart(2, "0")}-28`;
  return due.toISOString().slice(0, 10);
}

export function reminderBand(daysLeft: number | null): ReminderBand | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return "overdue";
  if (daysLeft <= 7) return 7;
  if (daysLeft <= 30) return 30;
  if (daysLeft <= 60) return 60;
  if (daysLeft <= 90) return 90;
  return null;
}

function newestFirst(a: SafetyCheckRow, b: SafetyCheckRow): number {
  return (b.completed_on ?? "").localeCompare(a.completed_on ?? "") || b.version - a.version || b.created_at.localeCompare(a.created_at);
}

export function personSafety(input: {
  staffId: string;
  rows: SafetyCheckRow[];
  workerType: WorkerType | null;
  workerReason: string | null;
  uploads: number;
  certificatedTeacher: boolean;
  today: string;
}): PersonSafety {
  const rows = input.rows.filter((r) => r.staff_id === input.staffId);
  const amended = new Set(rows.map((r) => r.amends_id).filter((x): x is string => Boolean(x)));
  const completed = rows.filter((r) => r.status === "completed");
  const effective = completed.filter((r) => !amended.has(r.id));
  const checks = effective.filter((r) => r.kind !== "overseas_convictions").sort(newestFirst);
  const current = checks[0] ?? null;
  // A checklist answers the overseas question too (its outcome), so either counts.
  const overseasRows = effective.filter((r) => r.kind === "overseas_convictions" || r.outcome).sort(newestFirst);
  const overseas = overseasRows[0] ?? null;
  const history = (kindFilter: (r: SafetyCheckRow) => boolean, cur: SafetyCheckRow | null): HistoryEntry[] =>
    completed
      .filter(kindFilter)
      .sort(newestFirst)
      .map((r) => ({ ...r, state: amended.has(r.id) ? "amended" : cur && r.id === cur.id ? "current" : "historical" }));
  const inProgress = rows.filter((r) => r.status === "in_progress").sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;

  const notSuitable = current?.decision === "not_suitable";
  const daysLeft = current?.next_due && !notSuitable ? daysBetween(input.today, current.next_due) : null;
  const status: SafetyStatus = notSuitable
    ? "needs_review"
    : current
    ? daysLeft !== null && daysLeft < 0
      ? "overdue"
      : daysLeft !== null && daysLeft <= DUE_SOON_DAYS
        ? "due_soon"
        : "current"
    : input.uploads > 0
      ? "needs_review"
      : "missing";
  const workerType = input.workerType ?? "core";
  const overseasByTeachingCouncil = input.certificatedTeacher;
  const overseasOutstanding = workerType === "core" && !overseasByTeachingCouncil && !overseas;
  return {
    staffId: input.staffId,
    workerType,
    workerReason: input.workerReason,
    current,
    history: history((r) => r.kind !== "overseas_convictions", current),
    overseas,
    overseasHistory: history((r) => r.kind === "overseas_convictions", overseas),
    inProgress,
    uploads: input.uploads,
    status,
    daysLeft,
    reminder: current && !notSuitable ? reminderBand(daysLeft) : null,
    overseasOutstanding,
    overseasByTeachingCouncil,
    needsManagementReview: status === "needs_review" || overseas?.outcome === "conviction_found",
    notSuitable,
  };
}

export function reminderWords(band: ReminderBand, daysLeft: number): string {
  if (band === "overdue") return `Overdue by ${-daysLeft} ${daysLeft === -1 ? "day" : "days"}`;
  if (daysLeft === 0) return "Due today";
  return `Due in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}

/** The overview's summary counts. */
export function summaryCounts(people: PersonSafety[]) {
  return {
    current: people.filter((p) => p.status === "current").length,
    dueSoon: people.filter((p) => p.status === "due_soon").length,
    inProgress: people.filter((p) => p.inProgress).length,
    overdue: people.filter((p) => p.status === "overdue").length,
    missing: people.filter((p) => p.status === "missing").length,
    review: people.filter((p) => p.needsManagementReview).length,
    overseasOutstanding: people.filter((p) => p.overseasOutstanding).length,
  };
}

