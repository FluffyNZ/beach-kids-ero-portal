import "server-only";
// Loads and works out the fees before Earlydesk (1 October – 22 November
// 2026) for FamilyBoost. See src/lib/familyboost/historical.ts for the rules.
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { loadFeeInputs } from "@/lib/data/fee-agreements";
import { calculateFee, inEffect } from "@/lib/fees/agreement";
import { startsByWeekEnd } from "@/lib/attending";
import { weeksTouching } from "@/lib/familyboost/quarters";
import { HISTORICAL_PERIOD, historicalAmounts, summariseChild, type HistoricalAmounts, type HistoricalChildSummary, type HistoricalRow } from "@/lib/familyboost/historical";

type Client = ReturnType<typeof createClient>;

export type HistoricalEstimate = HistoricalAmounts & {
  childId: string;
  childName: string;
  billPayerId: string;
  weekStart: string;
  basis: Record<string, unknown>;
};

export type HistoricalProblem = { childName: string; weekStart: string; reason: string };

/**
 * Each current child's fees for every week of the period, from their current
 * arrangements. Reads only; nothing is saved here.
 */
export async function estimateHistoricalFees(client?: Client): Promise<{ estimates: HistoricalEstimate[]; problems: HistoricalProblem[] }> {
  const supabase = client ?? createClient();
  const { from, to } = HISTORICAL_PERIOD;
  const all = (await getChildrenList({ status: "active", photos: false }, supabase as any)) as any[];
  const estimates: HistoricalEstimate[] = [];
  const problems: HistoricalProblem[] = [];
  for (const child of all.filter((c) => !c.bill_payer_id)) problems.push({ childName: child.full_name, weekStart: from, reason: "No family account is linked, so there's no one to give a statement to." });
  const children = all.filter((c) => c.bill_payer_id);

  for (const week of weeksTouching(from, to)) {
    const started = children.filter((c) => startsByWeekEnd(c.start_date, week));
    if (!started.length) continue;
    const inputs = await loadFeeInputs(started, week, supabase);
    for (const child of started) {
      const input = inputs.byChild.get(child.id)!;
      // Their current arrangements, applied back: the earliest version on file
      // if none was in effect yet that week (nothing is saved or backdated).
      const recorded = input.agreements.filter((a) => a.id !== null);
      const earliest = <T extends { effective_from: string | null; created_at: string }>(list: T[]) =>
        [...list].sort((a, b) => (a.effective_from ?? "").localeCompare(b.effective_from ?? "") || a.created_at.localeCompare(b.created_at))[0] ?? null;
      const agreement = inEffect(recorded, week) ?? earliest(recorded) ?? input.agreement;
      const booking = inEffect(input.bookings, week) ?? earliest(input.bookings) ?? input.booking;
      const calc = calculateFee(agreement, booking, input.ctx, "week");
      if (calc.status === "needs_checking" || calc.feeTotal === null) {
        problems.push({ childName: child.full_name, weekStart: week, reason: calc.problems.join(" ") || "The fee couldn't be worked out." });
        continue;
      }
      const amounts = historicalAmounts(calc, week, from, to);
      // Nothing booked on the period's days of a part week: no row.
      if (!amounts || amounts.share === 0) continue;
      estimates.push({
        ...amounts,
        childId: child.id,
        childName: child.full_name,
        billPayerId: child.bill_payer_id,
        weekStart: week,
        basis: {
          feeType: calc.feeType,
          hourlyRate: calc.hourlyRate,
          bookedHours: calc.bookedHours,
          countedHours: calc.countedHours,
          eceHours: calc.fundedHours,
          chargedHours: calc.chargedHours,
          eceStatus: calc.eceStatus,
          estimate20Hours: calc.status === "estimate",
          arrangementFrom: agreement?.effective_from ?? null,
          appliedBack: !inEffect(recorded, week),
          differences: calc.differences,
          share: amounts.share,
        },
      });
    }
  }
  return { estimates, problems };
}

export type HistoricalFamily = {
  billPayerId: string;
  familyName: string;
  children: HistoricalChildSummary[];
  fees: number;
  discounts: number;
  winz: number;
  net: number;
  status: "estimate" | "confirmed" | "mixed";
};

export type HistoricalReview =
  | { ready: false }
  | {
      ready: true;
      families: HistoricalFamily[];
      totals: { families: number; children: number; weeks: number; net: number; confirmedNet: number; confirmedWeeks: number; estimateWeeks: number };
    };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Every saved week before Earlydesk, with the child's name; null before 0107. */
export async function loadHistoricalRows(client?: Client): Promise<HistoricalRow[] | null> {
  const supabase = client ?? createClient();
  const { data, error } = await (supabase.from("familyboost_historical_fees") as any).select("*").order("week_start_date");
  if (error) return null;
  const { data: kids } = await supabase.from("children").select("id, full_name");
  const kidName = new Map<string, string>(((kids ?? []) as any[]).map((k) => [k.id, k.full_name]));
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id,
    childId: r.child_id,
    childName: kidName.get(r.child_id) ?? "Child",
    billPayerId: r.bill_payer_id,
    weekStart: String(r.week_start_date).slice(0, 10),
    periodStart: String(r.period_start).slice(0, 10),
    periodEnd: String(r.period_end).slice(0, 10),
    fees: Number(r.fees),
    discounts: Number(r.discounts),
    winz: Number(r.winz),
    net: Number(r.net_fees),
    status: r.status,
    edited: r.edited === true,
    note: r.note ?? null,
    basis: r.basis ?? null,
  }));
}

export async function getHistoricalReview(client?: Client): Promise<HistoricalReview> {
  const supabase = client ?? createClient();
  const rows = await loadHistoricalRows(supabase);
  if (!rows) return { ready: false };
  const { data: payers } = await supabase.from("bill_payers").select("id, full_name");
  const payerName = new Map<string, string>(((payers ?? []) as any[]).map((p) => [p.id, p.full_name]));
  const byFamily = new Map<string, Map<string, HistoricalRow[]>>();
  for (const r of rows) {
    const fam = byFamily.get(r.billPayerId) ?? new Map<string, HistoricalRow[]>();
    fam.set(r.childId, [...(fam.get(r.childId) ?? []), r]);
    byFamily.set(r.billPayerId, fam);
  }
  const families: HistoricalFamily[] = Array.from(byFamily.entries())
    .map(([billPayerId, kidsMap]) => {
      const children = Array.from(kidsMap.values()).map(summariseChild).sort((a, b) => a.childName.localeCompare(b.childName));
      const sum = (f: (c: HistoricalChildSummary) => number) => round2(children.reduce((n, c) => n + f(c), 0));
      const states = new Set(children.map((c) => c.status));
      return {
        billPayerId,
        familyName: payerName.get(billPayerId) ?? "Family account",
        children,
        fees: sum((c) => c.fees),
        discounts: sum((c) => c.discounts),
        winz: sum((c) => c.winz),
        net: sum((c) => c.net),
        status: (states.size === 1 ? Array.from(states)[0] : "mixed") as HistoricalFamily["status"],
      };
    })
    .sort((a, b) => a.familyName.localeCompare(b.familyName));
  const counted = rows.filter((r) => r.status !== "excluded");
  return {
    ready: true,
    families,
    totals: {
      families: families.length,
      children: new Set(rows.map((r) => r.childId)).size,
      weeks: counted.length,
      net: round2(counted.reduce((n, r) => n + r.net, 0)),
      confirmedNet: round2(rows.filter((r) => r.status === "confirmed").reduce((n, r) => n + r.net, 0)),
      confirmedWeeks: rows.filter((r) => r.status === "confirmed").length,
      estimateWeeks: rows.filter((r) => r.status === "estimate").length,
    },
  };
}
