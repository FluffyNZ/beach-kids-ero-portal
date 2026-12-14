"use server";

// Fees before Earlydesk, for FamilyBoost: work out, correct, confirm.
// Only touches familyboost_historical_fees (0107): no invoice, payment,
// balance, fee arrangement, booking, attendance or 20 Hours ECE record.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { estimateHistoricalFees, type HistoricalProblem } from "@/lib/data/familyboost-historical";
import { checkAmounts } from "@/lib/familyboost/historical";

export type HistoricalActionResult = { ok: true; message: string; problems?: HistoricalProblem[] } | { ok: false; error: string };

const NOT_READY = "FamilyBoost history needs the 0107 update in Supabase first. Nothing was saved.";
const notReady = (e: any) => e?.code === "42P01" || /familyboost_historical_fees/.test(e?.message ?? "") && /does not exist/.test(e?.message ?? "");
const PAGE = "/finances/familyboost";

/**
 * Works out every current child's weeks from 1 October to 22 November.
 * New weeks are added; weeks still at "estimate" and not edited by hand are
 * updated; confirmed, excluded and hand-edited weeks are never changed.
 */
export async function generateHistoricalEstimates(): Promise<HistoricalActionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: existing, error } = await (supabase.from("familyboost_historical_fees") as any).select("id, child_id, week_start_date, status, edited");
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : `Couldn't load the history: ${error.message}` };
  const { data: auth } = await supabase.auth.getUser();
  const me = auth?.user?.id ?? null;
  const { estimates, problems } = await estimateHistoricalFees(supabase);
  const key = (child: string, week: string) => `${child}|${week}`;
  const have = new Map<string, any>(((existing ?? []) as any[]).map((r) => [key(r.child_id, String(r.week_start_date).slice(0, 10)), r]));
  let added = 0;
  let updated = 0;
  let kept = 0;
  const inserts: any[] = [];
  for (const e of estimates) {
    const row = {
      child_id: e.childId,
      bill_payer_id: e.billPayerId,
      week_start_date: e.weekStart,
      period_start: e.periodStart,
      period_end: e.periodEnd,
      fees: e.fees,
      discounts: e.discounts,
      winz: e.winz,
      net_fees: e.net,
      basis: e.basis,
    };
    const prior = have.get(key(e.childId, e.weekStart));
    if (!prior) {
      inserts.push({ ...row, source: "discover_estimate", status: "estimate", edited: false, created_by: me, updated_by: me });
      added++;
    } else if (prior.status === "estimate" && !prior.edited) {
      const { data: changed, error: upErr } = await (supabase.from("familyboost_historical_fees") as any).update({ ...row, updated_by: me }).eq("id", prior.id).eq("status", "estimate").eq("edited", false).select("id");
      if (upErr) return { ok: false, error: `Couldn't update an estimate: ${upErr.message}` };
      if (changed?.length) updated++;
      else kept++;
    } else kept++;
  }
  if (inserts.length) {
    const { error: insErr } = await (supabase.from("familyboost_historical_fees") as any).insert(inserts);
    if (insErr) return { ok: false, error: `Couldn't save the estimates: ${insErr.message}` };
  }
  revalidatePath(PAGE);
  const parts = [`${added} week${added === 1 ? "" : "s"} added`, `${updated} updated`];
  if (kept) parts.push(`${kept} confirmed, excluded or corrected by hand left as they are`);
  return { ok: true, message: `${parts.join(", ")}.`, problems };
}

/** Confirm, put back to estimate, or exclude (no fee that week) the chosen weeks. */
export async function setHistoricalStatus(ids: string[], status: "confirmed" | "estimate" | "excluded"): Promise<HistoricalActionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return { ok: false, error: "Tick at least one week." };
  if (unique.length > 2000) return { ok: false, error: "Too many at once." };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const me = auth?.user?.id ?? null;
  const now = new Date().toISOString();
  const patch = status === "confirmed" ? { status, confirmed_at: now, confirmed_by: me, updated_by: me } : { status, confirmed_at: null, confirmed_by: null, updated_by: me };
  let q = (supabase.from("familyboost_historical_fees") as any).update(patch).in("id", unique);
  // Only weeks that change: confirming skips ones already confirmed (keeps who confirmed them and when).
  q = q.neq("status", status);
  const { data, error } = await q.select("id");
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : `Couldn't save: ${error.message}` };
  revalidatePath(PAGE);
  const n = (data ?? []).length;
  const verb = status === "confirmed" ? "confirmed" : status === "excluded" ? "excluded" : "set back to estimate";
  return { ok: true, message: `${n} week${n === 1 ? "" : "s"} ${verb}.` };
}

/** Corrects one week by hand (it must be at "estimate"). Marked as edited so "Work out estimates" won't overwrite it. */
export async function updateHistoricalWeek(id: string, input: { fees: number; discounts: number; winz: number; note: string }): Promise<HistoricalActionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const checked = checkAmounts({ fees: Math.round(input.fees * 100) / 100, discounts: Math.round(input.discounts * 100) / 100, winz: Math.round(input.winz * 100) / 100 });
  if (!checked.ok) return { ok: false, error: checked.error };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("familyboost_historical_fees") as any)
    .update({
      fees: Math.round(input.fees * 100) / 100,
      discounts: Math.round(input.discounts * 100) / 100,
      winz: Math.round(input.winz * 100) / 100,
      net_fees: checked.net,
      note: input.note.trim().slice(0, 500) || null,
      edited: true,
      updated_by: auth?.user?.id ?? null,
    })
    .eq("id", id)
    .eq("status", "estimate")
    .select("id");
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : `Couldn't save: ${error.message}` };
  if (!data?.length) return { ok: false, error: "Only a week at Estimate can be changed. Set it back to estimate first." };
  revalidatePath(PAGE);
  return { ok: true, message: "Saved." };
}
