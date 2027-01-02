import "server-only";
// Stage 5d: quick counts for a quarter's FamilyBoost statements (Home →
// Needs you, and the steps on Fees → FamilyBoost). Reads only, a handful
// of small queries; the full statements are worked out on Fees →
// FamilyBoost itself.
import { createClient } from "@/lib/supabase/server";
import { FIRST_SEASON_QUARTER, type SeasonCounts } from "@/lib/familyboost/season";
import { weeksTouching, type Quarter } from "@/lib/familyboost/quarters";

type Client = ReturnType<typeof createClient>;
const cents = (n: unknown) => Math.round(Number(n ?? 0) * 100);

/** null if the counts couldn't be read (then nothing is claimed either way). */
export async function getSeasonCounts(quarter: Quarter, client?: Client): Promise<SeasonCounts | null> {
  const supabase = client ?? createClient();
  const weeks = weeksTouching(quarter.start, quarter.end);
  const [invRes, prefRes, storedRes, histRes] = await Promise.all([
    supabase.from("invoices").select("id, bill_payer_id, status, total_due, week_start_date").in("week_start_date", weeks),
    (supabase.from("family_billing_preferences") as any).select("bill_payer_id, familyboost_statements"),
    (supabase.from("familyboost_statements") as any).select("bill_payer_id, status").eq("quarter_key", quarter.key).neq("status", "superseded"),
    quarter.key === FIRST_SEASON_QUARTER ? (supabase.from("familyboost_historical_fees") as any).select("bill_payer_id, status, net_fees") : Promise.resolve({ data: null, error: null }),
  ]);
  if (invRes.error) return null;
  const invoices = (invRes.data ?? []) as Array<{ bill_payer_id: string | null; status: string; total_due: number | string; week_start_date: string }>;
  const optedOut = new Set<string>(prefRes.error ? [] : ((prefRes.data ?? []) as any[]).filter((r) => r.familyboost_statements === false).map((r) => r.bill_payer_id));

  const charged = new Set<string>();
  // A week that starts before the quarter (28 Dec into January) is counted
  // with the quarter it starts in, so a family isn't expected twice.
  for (const i of invoices) {
    const inside = String(i.week_start_date).slice(0, 10) >= quarter.start;
    if (inside && (i.status === "sent" || i.status === "paid") && i.bill_payer_id && cents(i.total_due) > 0) charged.add(i.bill_payer_id);
  }

  let historical: SeasonCounts["historical"] = null;
  if (quarter.key === FIRST_SEASON_QUARTER && !histRes.error && histRes.data) {
    const rows = histRes.data as Array<{ bill_payer_id: string | null; status: string; net_fees: number | string }>;
    historical = { worked: rows.length > 0, estimates: rows.filter((r) => r.status === "estimate").length };
    for (const r of rows) if (r.status === "confirmed" && r.bill_payer_id && cents(r.net_fees) > 0) charged.add(r.bill_payer_id);
  }
  optedOut.forEach((id) => charged.delete(id));

  const storedReady = !storedRes.error;
  const stored = (storedReady ? storedRes.data ?? [] : []) as Array<{ bill_payer_id: string; status: string }>;
  const waiting = stored.filter((s) => s.status === "approved");
  const payers = waiting.length ? await supabase.from("bill_payers").select("id, email").in("id", waiting.map((s) => s.bill_payer_id)) : { data: [], error: null };
  const noEmail = new Set<string>(payers.error ? [] : ((payers.data ?? []) as any[]).filter((p) => !p.email?.trim()).map((p) => p.id));
  return {
    draftInvoices: invoices.filter((i) => i.status === "draft").length,
    families: charged.size,
    approved: waiting.length,
    byHand: waiting.filter((s) => noEmail.has(s.bill_payer_id) || optedOut.has(s.bill_payer_id)).length,
    sent: stored.filter((s) => s.status === "sent").length,
    historical,
    storedReady,
  };
}
