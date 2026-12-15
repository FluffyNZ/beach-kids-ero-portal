import "server-only";
// Smartly payroll links and leave balances (0113). Read as the signed-in
// person: the database only returns these to an admin login (or, through
// my_leave_balances, a staff member's own published figures). Nothing here
// is logged. Before 0113 is run, `ready` is false and nothing is shown.

import { createClient } from "@/lib/supabase/server";
import type { BalanceFigures, CurrentBalance, LinkLite, PlanContext, StaffLite } from "@/lib/payroll/smartly";
import { nzTodayDateString } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const d = (v: unknown): string | null => (v ? String(v).slice(0, 10) : null);

export function figuresFromRow(r: any): BalanceFigures {
  return {
    annual_reported: r.annual_reported === true,
    annual_earned_weeks: n(r.annual_earned_weeks),
    annual_accrued_weeks: n(r.annual_accrued_weeks),
    annual_taken_weeks: n(r.annual_taken_weeks),
    annual_balance_weeks: n(r.annual_balance_weeks),
    annual_equivalent_hours: n(r.annual_equivalent_hours),
    annual_reported_anniversary: d(r.annual_reported_anniversary),
    sick_reported: r.sick_reported === true,
    sick_earned_days: n(r.sick_earned_days),
    sick_taken_days: n(r.sick_taken_days),
    sick_balance_days: n(r.sick_balance_days),
    sick_reported_anniversary: d(r.sick_reported_anniversary),
  };
}

/** Everything a plan is worked out against. `ready` false before 0113 (or for a login that can't see payroll). */
export async function getPayrollContext(client?: Client): Promise<{ ready: boolean; ctx: PlanContext }> {
  const supabase = client ?? createClient();
  const [staff, links, settings, balances] = await Promise.all([
    supabase.from("staff").select("id, full_name, status, start_date"),
    (supabase.from("staff_payroll_links") as any).select("staff_id, employer_name, employee_code, payroll_position, payroll_tenure"),
    (supabase.from("payroll_settings") as any).select("employer_name").eq("id", true).maybeSingle(),
    (supabase.from("staff_leave_balances") as any).select("*").is("superseded_at", null),
  ]);
  const ready = !links.error && !settings.error && !balances.error && !staff.error;
  return {
    ready,
    ctx: {
      staff: ((staff.data ?? []) as any[]).map((s): StaffLite => ({ id: s.id, fullName: s.full_name, status: String(s.status), startDate: d(s.start_date) })),
      links: ((links.data ?? []) as any[]).map((l): LinkLite => ({ staffId: l.staff_id, employer: l.employer_name, code: l.employee_code, position: l.payroll_position ?? null, tenure: l.payroll_tenure ?? null })),
      employer: (settings.data as { employer_name?: string } | null)?.employer_name ?? null,
      balances: ((balances.data ?? []) as any[]).map((b): CurrentBalance => ({ id: b.id, staffId: b.staff_id, periodEnd: d(b.period_end)!, figures: figuresFromRow(b) })),
    },
  };
}

export type BalanceEntry = { id: string; periodEnd: string; figures: BalanceFigures; importedAt: string | null; publishedAt: string | null; superseded: boolean; kind: string | null };

export type StaffLeaveView = {
  ready: boolean;
  link: { code: string; employer: string; position: string | null; tenure: string | null } | null;
  /** The latest pay period on file (published or not). */
  current: BalanceEntry | null;
  /** When the latest period has no sick (or annual) row: the last period that did, for history only. */
  lastSick: BalanceEntry | null;
  lastAnnual: BalanceEntry | null;
  history: BalanceEntry[];
  /** Approved leave from today on (roster), shown separately and never subtracted. */
  upcoming: Array<{ id: string; type: string; start: string; end: string; startTime: string | null; endTime: string | null }>;
};

export async function getStaffLeaveView(staffId: string, client?: Client): Promise<StaffLeaveView> {
  const supabase = client ?? createClient();
  const today = nzTodayDateString();
  const [link, balances, imports, leave] = await Promise.all([
    (supabase.from("staff_payroll_links") as any).select("employee_code, employer_name, payroll_position, payroll_tenure").eq("staff_id", staffId).maybeSingle(),
    (supabase.from("staff_leave_balances") as any).select("*").eq("staff_id", staffId).order("period_end", { ascending: false }),
    (supabase.from("payroll_imports") as any).select("id, kind, approved_at, published_at"),
    supabase.from("staff_leave").select("id, leave_type, start_date, end_date, start_time, end_time, status").eq("staff_id", staffId).eq("status", "approved").gte("end_date", today).order("start_date"),
  ]);
  const ready = !link.error && !balances.error && !imports.error;
  const byImport = new Map(((imports.data ?? []) as any[]).map((i) => [i.id, i]));
  const entries: BalanceEntry[] = ((balances.data ?? []) as any[]).map((b) => {
    const imp = byImport.get(b.import_id);
    return { id: b.id, periodEnd: d(b.period_end)!, figures: figuresFromRow(b), importedAt: imp?.approved_at ?? null, publishedAt: imp?.published_at ?? null, superseded: Boolean(b.superseded_at), kind: imp?.kind ?? null };
  });
  const live = entries.filter((e) => !e.superseded);
  const current = live[0] ?? null;
  const l = link.data as any;
  return {
    ready,
    link: l ? { code: l.employee_code, employer: l.employer_name, position: l.payroll_position ?? null, tenure: l.payroll_tenure ?? null } : null,
    current,
    lastSick: current && !current.figures.sick_reported ? live.find((e) => e.figures.sick_reported) ?? null : null,
    lastAnnual: current && !current.figures.annual_reported ? live.find((e) => e.figures.annual_reported) ?? null : null,
    history: entries,
    upcoming: ((leave.data ?? []) as any[])
      .filter((r) => r.leave_type !== "unavailable" && r.leave_type !== "day_off" && r.leave_type !== "ph_worked")
      .map((r) => ({ id: r.id, type: r.leave_type, start: r.start_date, end: r.end_date, startTime: r.start_time ? String(r.start_time).slice(0, 5) : null, endTime: r.end_time ? String(r.end_time).slice(0, 5) : null })),
  };
}

export type MyBalances = { ready: boolean; current: { periodEnd: string; figures: BalanceFigures } | null };

/** The signed-in staff member's own published balances (the database decides). */
export async function getMyLeaveBalances(client?: Client): Promise<MyBalances> {
  const { data, error } = await ((client ?? createClient()).from("my_leave_balances") as any).select("*").order("period_end", { ascending: false }).limit(1);
  if (error) return { ready: false, current: null };
  const r = ((data ?? []) as any[])[0];
  return { ready: true, current: r ? { periodEnd: d(r.period_end)!, figures: figuresFromRow(r) } : null };
}

export type ImportSummary = { id: string; kind: string; periodEnd: string; printedOn: string | null; rows: number; approvedAt: string; publishedAt: string | null; latestForPeriod: boolean };

export async function getPayrollImports(client?: Client): Promise<{ ready: boolean; employer: string | null; imports: ImportSummary[]; csvColumns: Record<string, string> | null }> {
  const supabase = client ?? createClient();
  const [imp, settings] = await Promise.all([
    (supabase.from("payroll_imports") as any).select("id, kind, period_end, printed_on, rows_applied, approved_at, published_at").order("approved_at", { ascending: false }).limit(20),
    (supabase.from("payroll_settings") as any).select("employer_name, leave_csv_columns").eq("id", true).maybeSingle(),
  ]);
  if (imp.error) return { ready: false, employer: null, imports: [], csvColumns: null };
  const rows = (imp.data ?? []) as any[];
  return {
    ready: true,
    employer: (settings.data as any)?.employer_name ?? null,
    csvColumns: ((settings.data as any)?.leave_csv_columns as Record<string, string> | null) ?? null,
    imports: rows.map((r, i) => ({
      id: r.id,
      kind: r.kind,
      periodEnd: d(r.period_end)!,
      printedOn: d(r.printed_on),
      rows: r.rows_applied,
      approvedAt: r.approved_at,
      publishedAt: r.published_at,
      latestForPeriod: !rows.slice(0, i).some((o) => d(o.period_end) === d(r.period_end)),
    })),
  };
}

/** Has this exact file been imported before? */
export async function importedBefore(sha: string, client?: Client): Promise<string | null> {
  const { data } = await ((client ?? createClient()).from("payroll_imports") as any).select("approved_at").eq("file_sha256", sha).order("approved_at", { ascending: false }).limit(1);
  return ((data ?? []) as any[])[0]?.approved_at ?? null;
}

/** IRD number and bank account (0118). Admin logins only — the database
 * returns nothing to anyone else. */
export async function getPayrollDetails(staffId: string, client?: Client): Promise<{ ready: boolean; ird: string | null; bank: string | null; updatedAt: string | null }> {
  const { data, error } = await ((client ?? createClient()).from("staff_payroll_details") as any).select("ird_number, bank_account, updated_at").eq("staff_id", staffId).maybeSingle();
  if (error) return { ready: false, ird: null, bank: null, updatedAt: null };
  return { ready: true, ird: data?.ird_number ?? null, bank: data?.bank_account ?? null, updatedAt: data?.updated_at ?? null };
}
