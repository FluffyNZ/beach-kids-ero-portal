import "server-only";
import { loadTeacherCertificates } from "@/lib/certificates/load";
// Staff → Pay parity (0119). Read as the signed-in person: the database only
// returns these tables to an admin login. Before 0119 is run, `ready` is
// false and nothing is shown. Nothing here is logged.

import { createClient } from "@/lib/supabase/server";
import { nzTodayDateString } from "@/lib/utils";
import { maxStep, rateOn, stepForRate, type FundingLevel, type QualificationGroup, type ScaleRate } from "@/lib/pay-parity/scales";
import { payParityProgress, type Progress } from "@/lib/pay-parity/progress";
import type { ImportedRow, PlanLink, PlanStaff } from "@/lib/pay-parity/import-plan";

type Client = ReturnType<typeof createClient>;
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const d = (v: unknown): string | null => (v ? String(v).slice(0, 10) : null);

/** Every row, a page at a time (the API returns at most 1,000 per request). */
async function allRows(query: () => any): Promise<{ data: any[]; error: unknown }> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().order("id").range(from, from + 999);
    if (error) return { data: out, error };
    out.push(...((data ?? []) as any[]));
    if (!data || data.length < 1000) return { data: out, error: null };
  }
}

export type { BalanceSource } from "@/lib/pay-parity/balance";
import type { BalanceSource } from "@/lib/pay-parity/balance";
import { payParityAlerts, type PayParityAlert } from "@/lib/pay-parity/alerts";
import { lineHours } from "@/lib/pay-parity/import-plan";
export type PpBalance = {
  id: string;
  step: number;
  onStepSince: string | null;
  hoursTowardsNext: number;
  asAt: string;
  countPartWeek: boolean;
  source: BalanceSource;
  evidence: string | null;
  status: "draft" | "approved";
  approvedAt: string | null;
  supersededAt: string | null;
};

export type PpStepChange = {
  id: string;
  fromStep: number;
  toStep: number;
  reachedPeriodEnd: string;
  standardsConfirmedOn: string;
  standardsEvidence: string;
  hoursCompletedOn: string | null;
  eligibleFrom: string;
  effectiveFrom: string;
  agreementNote: string | null;
  carryOver: number;
  notes: string | null;
  recordedAt: string;
};

export type PpTeacher = {
  staffId: string;
  name: string;
  status: string;
  contractType: string | null;
  tracked: boolean;
  group: QualificationGroup | null;
  notes: string | null;
  payRate: number | null;
  profileStep: string | null;
  approved: PpBalance | null;
  draft: PpBalance | null;
  progress: Progress | null;
  /** Progress the draft would give, for checking before approval. */
  draftProgress: Progress | null;
  maxStep: number;
  rateCheck: { stepMinimum: number | null; rateMeetsStep: number | null; below: boolean } | null;
  /** Earlier approved starting figures, newest first (kept, marked replaced). */
  history: PpBalance[];
  stepChanges: PpStepChange[];
  /** Hours (paid + leave) in their last 12 imported pay periods, oldest first. */
  recentWeeks: Array<{ periodEnd: string; hours: number }>;
  /** Their practising certificate, for reference beside the step (Teaching Council registration). Never changes the step or pay. */
  certificate?: { label: string; expiry: string | null; state: string; awaiting: boolean; source: "records" | "notes" } | null;
};

export type PpImport = { id: string; fileName: string | null; periodFrom: string | null; periodTo: string | null; rows: number; approvedAt: string };

export type PayParityView = {
  ready: boolean;
  settings: { fundingLevel: FundingLevel; attestedSince: string | null; hoursPerStep: number };
  rates: ScaleRate[];
  teachers: PpTeacher[];
  others: Array<{ id: string; name: string }>;
  imports: PpImport[];
  today: string;
  /** False before 0121: step changes can't be recorded yet. */
  stepChangesReady: boolean;
  lastImportTo: string | null;
  alerts: PayParityAlert[];
};

const balanceFrom = (b: any): PpBalance => ({
  id: b.id,
  step: Number(b.step),
  onStepSince: d(b.on_step_since),
  hoursTowardsNext: Number(b.hours_towards_next),
  asAt: d(b.as_at)!,
  countPartWeek: b.count_part_week === true,
  source: b.source,
  evidence: b.evidence ?? null,
  status: b.status,
  approvedAt: b.approved_at ?? null,
  supersededAt: b.superseded_at ?? null,
});

export async function getPayParityView(client?: Client): Promise<PayParityView> {
  const supabase = client ?? createClient();
  const today = nzTodayDateString();
  const certsP = loadTeacherCertificates(supabase, today).catch(() => null);
  const [settings, rates, teachers, balances, imports, staff, quals, changes] = await Promise.all([
    (supabase.from("pay_parity_settings") as any).select("funding_level, attested_since, hours_per_step").eq("id", "default").maybeSingle(),
    (supabase.from("pay_parity_scale_rates") as any).select("scale, step, annual_salary, effective_from"),
    (supabase.from("pay_parity_teachers") as any).select("staff_id, tracked, qualification_group, notes"),
    (supabase.from("pay_parity_balances") as any).select("*"),
    (supabase.from("pay_history_imports") as any).select("id, file_name, period_from, period_to, row_count, approved_at").order("approved_at", { ascending: false }),
    supabase.from("staff").select("id, full_name, status, contract_type, pay_rate").order("full_name"),
    (supabase.from("staff_qualifications") as any).select("staff_id, pay_parity_step"),
    (supabase.from("pay_parity_step_changes") as any).select("*").order("recorded_at", { ascending: false }),
  ]);
  const ready = !settings.error && !rates.error && !teachers.error && !balances.error && !imports.error && Boolean(settings.data);
  const s = (settings.data ?? {}) as any;
  const view: PayParityView = {
    ready,
    settings: { fundingLevel: (s.funding_level ?? "full_parity") as FundingLevel, attestedSince: d(s.attested_since), hoursPerStep: Number(s.hours_per_step ?? 2080) },
    rates: ((rates.data ?? []) as any[]).map((r) => ({ scale: r.scale, step: String(r.step), annualSalary: Number(r.annual_salary), effectiveFrom: d(r.effective_from)! })),
    teachers: [],
    others: [],
    imports: ((imports.data ?? []) as any[]).map((i) => ({ id: i.id, fileName: i.file_name ?? null, periodFrom: d(i.period_from), periodTo: d(i.period_to), rows: Number(i.row_count ?? 0), approvedAt: i.approved_at })),
    today,
    stepChangesReady: !changes.error,
    lastImportTo: null,
    alerts: [],
  };
  if (!ready) return view;

  const tracked = ((teachers.data ?? []) as any[]).map((t) => ({ staffId: t.staff_id as string, tracked: t.tracked !== false, group: (t.qualification_group ?? null) as QualificationGroup | null, notes: t.notes ?? null }));
  const trackedIds = tracked.map((t) => t.staffId);
  const rows = trackedIds.length ? (await allRows(() => (supabase.from("pay_history_rows") as any).select("id, staff_id, period_end, hours_paid, leave_hours").in("staff_id", trackedIds))).data : [];
  const staffById = new Map(((staff.data ?? []) as any[]).map((x) => [x.id, x]));
  const profileStep = new Map(((quals.data ?? []) as any[]).map((q) => [q.staff_id, q.pay_parity_step ?? null]));
  const allBal = (balances.data ?? []) as any[];
  const bal = allBal.filter((b) => !b.superseded_at);
  const changeRows = (changes.error ? [] : ((changes.data ?? []) as any[])).map((c) => ({
    staffId: c.staff_id as string,
    change: {
      id: c.id,
      fromStep: Number(c.from_step),
      toStep: Number(c.to_step),
      reachedPeriodEnd: d(c.hours_reached_period_end)!,
      standardsConfirmedOn: d(c.standards_confirmed_on)!,
      standardsEvidence: c.standards_evidence,
      hoursCompletedOn: d(c.hours_completed_on),
      eligibleFrom: d(c.eligible_from ?? c.effective_from)!,
      effectiveFrom: d(c.effective_from)!,
      agreementNote: c.agreement_note ?? null,
      carryOver: Number(c.carry_over_hours ?? 0),
      notes: c.notes ?? null,
      recordedAt: c.recorded_at,
    } as PpStepChange,
  }));

  const certs = await certsP;
  view.teachers = tracked
    .filter((t) => staffById.has(t.staffId))
    .map((t): PpTeacher => {
      const st = staffById.get(t.staffId);
      const approvedRow = bal.find((b) => b.staff_id === t.staffId && b.status === "approved");
      const draftRow = bal.filter((b) => b.staff_id === t.staffId && b.status === "draft").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
      const approved = approvedRow ? balanceFrom(approvedRow) : null;
      const draft = draftRow ? balanceFrom(draftRow) : null;
      const top = maxStep(t.group, view.settings.fundingLevel);
      const history = rows.filter((r) => r.staff_id === t.staffId).map((r) => ({ periodEnd: d(r.period_end)!, hoursPaid: n(r.hours_paid), leaveHours: n(r.leave_hours) }));
      const byWeek = new Map<string, number>();
      history.forEach((h) => byWeek.set(h.periodEnd, (byWeek.get(h.periodEnd) ?? 0) + lineHours(h)));
      const recentWeeks = Array.from(byWeek.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .slice(-12)
        .map(([periodEnd, hours]) => ({ periodEnd, hours: Math.round(hours * 100) / 100 }));
      const opts = { hoursPerStep: view.settings.hoursPerStep, maxStep: top, today };
      const payRate = n(st.pay_rate);
      const current = approved ?? draft;
      const min = current ? rateOn(view.rates, view.settings.fundingLevel, current.step, today) : null;
      return {
        staffId: t.staffId,
        name: st.full_name,
        status: String(st.status),
        contractType: st.contract_type ?? null,
        tracked: t.tracked,
        group: t.group,
        notes: t.notes,
        payRate,
        profileStep: profileStep.get(t.staffId) ?? null,
        approved,
        draft,
        progress: approved ? payParityProgress(approved, history, opts) : null,
        draftProgress: draft ? payParityProgress(draft, history, opts) : null,
        maxStep: top,
        rateCheck:
          current && payRate !== null
            ? { stepMinimum: min?.hourly ?? null, rateMeetsStep: stepForRate(view.rates, view.settings.fundingLevel, payRate, today), below: Boolean(min && payRate + 0.005 < min.hourly) }
            : null,
        history: allBal
          .filter((b) => b.staff_id === t.staffId && b.status === "approved" && b.superseded_at)
          .map(balanceFrom)
          .sort((a, b) => String(b.supersededAt).localeCompare(String(a.supersededAt))),
        stepChanges: changeRows.filter((c) => c.staffId === t.staffId).map((c) => c.change),
        recentWeeks,
        certificate: (() => {
          const c = certs?.get(t.staffId);
          return c ? { label: c.label, expiry: c.expiry, state: c.state, awaiting: c.awaiting, source: c.source } : null;
        })(),
      };
    })
    .sort((a, b) => Number(b.tracked) - Number(a.tracked) || a.name.localeCompare(b.name));
  view.lastImportTo = rows.length ? rows.map((r) => d(r.period_end)!).sort().pop()! : null;
  view.alerts = payParityAlerts({
    teachers: view.teachers.map((t) => ({
      staffId: t.staffId,
      name: t.name,
      tracked: t.tracked,
      active: t.status === "active",
      hasApproved: Boolean(t.approved),
      hasDraft: Boolean(t.draft),
      progress: t.progress,
      rateBelow: t.rateCheck?.below && t.approved && t.payRate !== null && t.rateCheck.stepMinimum !== null ? { step: t.approved.step, minimum: t.rateCheck.stepMinimum, rate: t.payRate } : null,
    })),
    lastImportTo: view.lastImportTo,
    today,
  });
  view.others = ((staff.data ?? []) as any[]).filter((x) => x.status === "active" && !trackedIds.includes(x.id)).map((x) => ({ id: x.id, name: x.full_name }));
  return view;
}

/** What a pay-history import plan is checked against. */
export async function getPayImportContext(client?: Client): Promise<{ ready: boolean; staff: PlanStaff[]; links: PlanLink[]; trackedIds: string[]; imported: ImportedRow[] }> {
  const supabase = client ?? createClient();
  const [staff, links, teachers, rows] = await Promise.all([
    supabase.from("staff").select("id, full_name, status"),
    (supabase.from("staff_payroll_links") as any).select("staff_id, employee_code"),
    (supabase.from("pay_parity_teachers") as any).select("staff_id, tracked"),
    allRows(() => (supabase.from("pay_history_rows") as any).select("id, staff_id, period_end, row_key")),
  ]);
  return {
    ready: !staff.error && !teachers.error && !rows.error,
    staff: ((staff.data ?? []) as any[]).map((s) => ({ id: s.id, fullName: s.full_name, status: String(s.status) })),
    links: ((links.data ?? []) as any[]).map((l) => ({ staffId: l.staff_id, code: String(l.employee_code) })),
    trackedIds: ((teachers.data ?? []) as any[]).filter((t) => t.tracked !== false).map((t) => t.staff_id),
    imported: ((rows.data ?? []) as any[]).map((r) => ({ staffId: r.staff_id, periodEnd: d(r.period_end)!, rowKey: r.row_key })),
  };
}

export async function payImportedBefore(sha: string, client?: Client): Promise<string | null> {
  const { data } = await ((client ?? createClient()).from("pay_history_imports") as any).select("approved_at").eq("file_sha256", sha).order("approved_at", { ascending: false }).limit(1);
  return ((data ?? []) as any[])[0]?.approved_at ?? null;
}
