import "server-only";
// Loads everything a quarter's FamilyBoost statements need and works them
// out (src/lib/familyboost/statement.ts). Reads only.
import { createClient } from "@/lib/supabase/server";
import { getInvoicesList } from "@/lib/data/invoices";
import { getCentreDays } from "@/lib/data/centre-days";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import { loadHistoricalRows } from "@/lib/data/familyboost-historical";
import { quarterByKey, quarterOf, type Quarter } from "@/lib/familyboost/quarters";
import { buildFamilyStatement, touches, type CentreDetails, type FamilyStatement, type StatementChild } from "@/lib/familyboost/statement";
import { nzTodayDateString, addDays } from "@/lib/utils";
import { groupOf, holdsOn, type FamilyBoostGroup, type Hold, type Loaded } from "@/lib/familyboost/groups";
import type { HistoricalRow } from "@/lib/familyboost/historical";
import { changesSince, storedFromRow, type StatementChange, type StoredStatement } from "@/lib/familyboost/stored";

type Client = ReturnType<typeof createClient>;

/** The first quarter Earlydesk prepares statements for. */
export const FIRST_QUARTER = "2026-Q4";

/** Quarters to choose from: October–December 2026 up to the current one. */
export function quarterOptions(today: string): Quarter[] {
  const out: Quarter[] = [];
  let q = quarterByKey(FIRST_QUARTER)!;
  const current = quarterOf(today).key;
  for (let i = 0; i < 40; i++) {
    out.push(q);
    if (q.key === current) break;
    q = quarterOf(addDays(q.end, 1));
  }
  return out.reverse();
}

export type FamilyBoostQuarter = {
  quarter: Quarter;
  today: string;
  ended: boolean;
  centre: CentreDetails;
  /** Today's figures for every family charged in the quarter. */
  families: FamilyStatement[];
  /** One row per family: today's figures, and the statement approved for them (if any). */
  rows: FamilyBoostRow[];
  /** 0107 not run yet: weeks before Earlydesk can't be included. */
  historicalReady: boolean;
  /** 0108 not run yet: statements can be previewed but not approved or sent. */
  storedReady: boolean;
  /** What could be read. Anything false holds approving or sending rather than guessing. */
  loaded: Loaded;
};

export type FamilyBoostRow = {
  billPayerId: string;
  /** Today's figures (null if the family no longer has any charges this quarter). */
  current: FamilyStatement | null;
  /** The current approved or sent statement, if any. */
  stored: StoredStatement | null;
  /** Earlier versions (replaced by a correction). */
  history: StoredStatement[];
  /** What's different now from what was approved. */
  changes: StatementChange[];
  /** The family account's email address today. */
  email: string | null;
  optedOut: boolean;
  group: FamilyBoostGroup;
  /** Why an approved statement can't be emailed right now (empty: it can). */
  holds: Hold[];
};

/** Approved statements for a quarter (null before 0108). */
export async function loadStoredStatements(supabase: Client, quarterKey: string | null, billPayerId?: string): Promise<StoredStatement[] | null> {
  let q = (supabase.from("familyboost_statements") as any).select("*");
  if (quarterKey) q = q.eq("quarter_key", quarterKey);
  if (billPayerId) q = q.eq("bill_payer_id", billPayerId);
  const { data, error } = await q.order("approved_at", { ascending: true });
  if (error) return null;
  return ((data ?? []) as any[]).map(storedFromRow);
}

export async function getFamilyBoostQuarter(quarterKey: string, opts: { billPayerId?: string; client?: Client } = {}): Promise<FamilyBoostQuarter | null> {
  const quarter = quarterByKey(quarterKey);
  if (!quarter) return null;
  const supabase = opts.client ?? createClient();
  const today = nzTodayDateString();
  const [settings, { data: payers }, { data: kids }, { data: winz }, invoices, historical, prefRes] = await Promise.all([
    getBillingSettings(supabase),
    opts.billPayerId ? supabase.from("bill_payers").select("*").eq("id", opts.billPayerId) : supabase.from("bill_payers").select("*"),
    supabase.from("children").select("id, full_name, start_date, leaving_date, status, bill_payer_id"),
    supabase.from("child_winz_subsidies").select("child_id, weekly_payment"),
    getInvoicesList(opts.billPayerId ? { billPayerId: opts.billPayerId } : undefined, supabase),
    loadHistoricalRows(supabase),
    (supabase.from("family_billing_preferences") as any).select("bill_payer_id, familyboost_statements"),
  ]);
  const stored = await loadStoredStatements(supabase, quarter.key, opts.billPayerId);
  const centre: CentreDetails = { name: settings.centreName, address: settings.address, licenceNumber: settings.licenceNumber, gstRegistered: settings.gstRegistered, gstNumber: settings.gstNumber, email: settings.email, phone: settings.phone };
  const children = new Map<string, StatementChild>(
    ((kids ?? []) as any[]).map((k) => [k.id, { id: k.id, fullName: k.full_name, startDate: k.start_date ?? null, leavingDate: k.leaving_date ?? null, status: k.status, hasWinz: ((winz ?? []) as any[]).some((w) => w.child_id === k.id && Number(w.weekly_payment) > 0) }])
  );
  const optedOut = new Set<string>(((prefRes as any)?.error ? [] : ((prefRes as any)?.data ?? [])).filter((r: any) => r.familyboost_statements === false).map((r: any) => r.bill_payer_id));

  // Weeks that cross into or out of the quarter: which weekdays the centre was open.
  const touching = invoices.filter((i) => addDays(i.week_start_date, 4) >= quarter.start && i.week_start_date <= quarter.end);
  const crossing = Array.from(new Set(touching.map((i) => i.week_start_date).filter((w) => w < quarter.start || addDays(w, 4) > quarter.end)));
  const openDaysByWeek = new Map<string, string[]>();
  let calendar = true;
  for (const w of crossing) {
    const { days, complete } = await getCentreDays(w, addDays(w, 4), supabase as any);
    calendar = calendar && complete;
    openDaysByWeek.set(w, [0, 1, 2, 3, 4].map((i) => addDays(w, i)).filter((d) => days[d]?.state !== "closed"));
  }

  const byPayerInv = new Map<string, typeof invoices>();
  for (const i of touching.filter((x) => x.status !== "void" && touches(x, quarter, openDaysByWeek.get(x.week_start_date)))) byPayerInv.set(i.bill_payer_id, [...(byPayerInv.get(i.bill_payer_id) ?? []), i]);
  const byPayerHist = new Map<string, HistoricalRow[]>();
  for (const h of historical ?? []) if (h.periodEnd >= quarter.start && h.periodStart <= quarter.end) byPayerHist.set(h.billPayerId, [...(byPayerHist.get(h.billPayerId) ?? []), h]);

  const withCharges = ((payers ?? []) as any[]).filter((p) => byPayerInv.has(p.id) || byPayerHist.has(p.id));
  const families = withCharges
    .map((p) =>
      buildFamilyStatement({
        quarter,
        payer: { id: p.id, full_name: p.full_name, email: p.email, address: p.address, reference: bankReferenceOf(p) },
        children,
        invoices: byPayerInv.get(p.id) ?? [],
        historical: byPayerHist.get(p.id) ?? [],
        centre,
        openDaysByWeek,
      })
    )
    .sort((a, b) => a.caregiver.name.localeCompare(b.caregiver.name));

  // Merge with approved statements: one row per family.
  const ids = Array.from(new Set([...families.map((f) => f.billPayerId), ...(stored ?? []).map((st) => st.billPayerId)]));
  const loaded: Loaded = { preferences: !(prefRes as any)?.error, centre: settings.ready, history: historical !== null || quarter.key !== FIRST_QUARTER, calendar };
  const emailOf = new Map<string, string | null>(((payers ?? []) as any[]).map((p) => [p.id, p.email?.trim() || null]));
  const rows: FamilyBoostRow[] = ids.map((id) => {
    const current = families.find((f) => f.billPayerId === id) ?? null;
    const mine = (stored ?? []).filter((st) => st.billPayerId === id);
    const live = mine.find((st) => st.status !== "superseded") ?? null;
    const email = emailOf.get(id) ?? null;
    const base = { current, stored: live, changes: live ? changesSince(live, current, { email, centre }) : [], optedOut: optedOut.has(id) };
    return { billPayerId: id, ...base, history: mine.filter((st) => st.status === "superseded"), email, group: groupOf(base), holds: holdsOn({ ...base, email, loaded }) };
  });
  const nameOf = (r: FamilyBoostRow) => r.current?.caregiver.name ?? r.stored?.snapshot.statement.caregiver.name ?? "";
  rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

  return { quarter, today, ended: today > quarter.end, centre, families, rows, historicalReady: historical !== null, storedReady: stored !== null, loaded };
}

export async function getFamilyStatement(quarterKey: string, billPayerId: string, client?: Client): Promise<{ statement: FamilyStatement; data: FamilyBoostQuarter; row: FamilyBoostRow } | null> {
  const data = await getFamilyBoostQuarter(quarterKey, { billPayerId, client });
  const row = data?.rows.find((r) => r.billPayerId === billPayerId);
  const statement = row?.current ?? row?.stored?.snapshot.statement ?? null;
  return data && row && statement ? { statement, data, row } : null;
}
