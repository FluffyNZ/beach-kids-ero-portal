import type { PolicyReviewCycle } from "@/lib/supabase/database.types";

// Approval and review timing are worked out separately: a policy can be
// approved and overdue for review at the same time. Both read only what's
// recorded on the policy and its versions.

export type PolicyVersionView = {
  id: string;
  versionNumber: number;
  originalFilename: string;
  /** As recorded at upload. The file itself is only ever reached through /policies/<id>/file/<version>. */
  mimeType: string | null;
  fileSizeBytes: number | null;
  changeSummary: string | null;
  status: "draft" | "approved";
  approvedAt: string | null;
  approvedByName: string | null;
  createdAt: string;
  createdByName: string | null;
};

export type PolicyRow = {
  id: string;
  title: string;
  owner: string | null;
  category: string | null;
  description: string | null;
  archived: boolean;
  reviewCycle: PolicyReviewCycle | null;
  nextReviewDate: string | null;
  lastReviewedAt: string | null;
  /** The current approved version (policies.current_version_id), if any. */
  approved: PolicyVersionView | null;
  /** The newest draft uploaded after the approved version, if any. */
  pendingDraft: PolicyVersionView | null;
  versionCount: number;
};

export type ApprovalKey = "approved" | "awaiting" | "no_document";

export function approvalOf(p: Pick<PolicyRow, "approved" | "pendingDraft">): { key: ApprovalKey; label: string } {
  if (p.approved) return { key: "approved", label: "Approved" };
  if (p.pendingDraft) return { key: "awaiting", label: "Awaiting approval" };
  return { key: "no_document", label: "No approved document" };
}

export type ReviewKey = "overdue" | "due_soon" | "scheduled" | "none";

export const DUE_SOON_DAYS = 30;

function toUtc(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function daysFrom(todayNz: string, date: string): number {
  return Math.round((toUtc(date) - toUtc(todayNz)) / 86_400_000);
}

export function reviewOf(nextReviewDate: string | null, todayNz: string): { key: ReviewKey; label: string } {
  if (!nextReviewDate) return { key: "none", label: "No review date" };
  const days = daysFrom(todayNz, nextReviewDate);
  if (days < 0) return { key: "overdue", label: `Overdue · ${shortDate(nextReviewDate, todayNz)}` };
  if (days === 0) return { key: "due_soon", label: "Review due today" };
  if (days <= DUE_SOON_DAYS) return { key: "due_soon", label: `Due in ${days} day${days === 1 ? "" : "s"}` };
  return { key: "scheduled", label: `Next review ${shortDate(nextReviewDate, todayNz)}` };
}

export type PolicyFilter = "overdue" | "due_soon" | "awaiting" | "no_document";

export const POLICY_FILTERS: PolicyFilter[] = ["overdue", "due_soon", "awaiting", "no_document"];

export const POLICY_FILTER_META: Record<PolicyFilter, { label: string; definition: string }> = {
  overdue: { label: "Overdue", definition: "The next review date has passed." },
  due_soon: { label: "Due in next 30 days", definition: "The next review date is today or within the next 30 days." },
  awaiting: { label: "Awaiting approval", definition: "A newer draft has been uploaded and hasn’t been approved yet." },
  no_document: { label: "No approved document", definition: "No version of this policy has been approved yet." },
};

export function matchesFilter(p: PolicyRow, f: PolicyFilter, todayNz: string): boolean {
  switch (f) {
    case "overdue":
      return reviewOf(p.nextReviewDate, todayNz).key === "overdue";
    case "due_soon":
      return reviewOf(p.nextReviewDate, todayNz).key === "due_soon";
    case "awaiting":
      return Boolean(p.pendingDraft);
    case "no_document":
      return !p.approved;
  }
}

export function isPolicyFilter(v: string | null | undefined): v is PolicyFilter {
  return Boolean(v && (POLICY_FILTERS as string[]).includes(v));
}

export function matchesPolicySearch(p: PolicyRow, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [p.title, p.owner, p.category, p.description].some((v) => (v ?? "").toLowerCase().includes(t));
}

/** "Tue 8 Dec" (year added when it isn't this year). */
export function shortDate(date: string, todayNz?: string): string {
  const sameYear = todayNz ? todayNz.slice(0, 4) === date.slice(0, 4) : false;
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(
    new Date(toUtc(date))
  );
}

/** "8 December 2026" */
export function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(toUtc(date)));
}

/** NZ date and time of a timestamp, e.g. "8 Dec 2026, 2:15 pm". */
export function nzDateTime(ts: string): string {
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(
    new Date(ts)
  );
}

/** Adds whole years to a date (29 Feb → 28 Feb when needed). */
export function addYears(date: string, years: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

/** Years implied by a review cycle, where the label is unambiguous. "Bi-annual" isn't, so it's left to the person. */
export const CYCLE_YEARS: Partial<Record<PolicyReviewCycle, number>> = { annual: 1, three_yearly: 3 };

export function policyQuery(state: { q?: string; filter?: string; archived?: boolean }): string {
  const p = new URLSearchParams();
  if (state.filter) p.set("filter", state.filter);
  if (state.q?.trim()) p.set("q", state.q.trim());
  if (state.archived) p.set("archived", "1");
  return p.toString();
}
