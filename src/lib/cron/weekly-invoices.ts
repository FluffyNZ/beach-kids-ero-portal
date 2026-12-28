import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWeeklyFeesByFamily, type FeesReadClient } from "@/lib/data/fees";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { insertInvoiceLines, invoiceLines, invoiceTotals } from "@/lib/invoice-build";
import { readFeePauses } from "@/lib/data/fee-pauses";
import { PAUSE_UNKNOWN, pauseCovering, pausedMessage } from "@/lib/fees/pause";

// Same billing terms as the manual draft flow (src/lib/actions/invoices.ts)
// — kept as a separate constant here rather than importing that file's,
// since this runs with no logged-in user and deliberately doesn't share
// any code path with the (session-authenticated) Server Actions.
const INVOICE_DUE_DAYS = 7;

export const WEEKLY_INVOICES_JOB = "weekly-invoices";

export type WeeklyAutoDraftResult = {
  weekStartDate: string;
  created: number;
  skippedNoFee: number;
  alreadyExisted: number;
  /** Active children with no family (bill payer) set — never invoiced
   * automatically, same as on Fees by family. */
  unassignedChildren: number;
  /** Drafted but flagged: a fee is an estimate (20 Hours ECE not confirmed) or needs checking. */
  held: number;
  failed: { billPayerName: string; error: string }[];
  /** Weekly fees are paused for this week (0160): nothing was drafted or posted. */
  paused?: { since: string; reason: string; note: string };
};

/** The Monday of the current Beach Kids week, in New Zealand time. The
 * Vercel schedule fires on Monday evening UTC, which is Tuesday morning
 * here, so this is the Monday of that same Tuesday's week — whichever day
 * it's run on, it never slips back a week because the server runs in UTC. */
export function currentBillingWeek(): string {
  return mondayOfDateString(nzTodayDateString());
}

/** Drafts this week's invoice for every active family that owes something
 * — same numbers, same uniqueness guarantee (one invoice per family per
 * week) as clicking "Create draft" by hand on Fees by Family, just done
 * for everyone at once. This function only DRAFTS. (The cron route then
 * posts that week's charge for the few families set to "post automatically";
 * everyone else's invoice still waits for a person to approve and send it.)
 * While weekly fees are paused (0160) it drafts nothing at all, and if the
 * pause can't be checked it stops with an error rather than guessing. Runs with the Supabase service-role
 * client since a cron-triggered request has no logged-in user/session for
 * ordinary RLS-protected reads and writes to authenticate as. */
export async function createWeeklyDraftInvoices(weekStartDate = currentBillingWeek()): Promise<WeeklyAutoDraftResult> {
  const supabase = createAdminClient();
  // Paused weeks are never drafted. An unreadable pause holds the run (it is recorded as failed).
  const pauseRead = await readFeePauses(supabase as unknown as FeesReadClient);
  if (!pauseRead.ok) throw new Error(`${PAUSE_UNKNOWN} No invoices were drafted for the week of ${weekStartDate}.`);
  const pause = pauseCovering(pauseRead.pauses, weekStartDate);
  if (pause) {
    return { weekStartDate, created: 0, skippedNoFee: 0, alreadyExisted: 0, unassignedChildren: 0, held: 0, failed: [], paused: { since: pause.starts_on, reason: pause.reason, note: `${pausedMessage(pause, weekStartDate)} No drafts were made and nothing was posted.` } };
  }
  // The fee reads must use the service-role client too. With the default
  // (session) client a cron request is anonymous, RLS returns no children,
  // and the run "succeeds" having drafted nothing — which is what happened
  // every Tuesday until December 2026. Both clients are the same untyped
  // Supabase client underneath; the cast only bridges the two packages'
  // declared types.
  const summary = await getWeeklyFeesByFamily(weekStartDate, supabase as unknown as FeesReadClient);

  // Estimates leave out the days the centre is closed. If the Calendar's
  // closures couldn't be read, drafting now could charge families for a
  // closed day — so draft nothing and record the run as failed instead.
  if (summary.feeStateComplete === false) {
    throw new Error(`Fee pauses and waivers couldn't be read, so no invoices were drafted for the week of ${weekStartDate}. Draft them from Finance → Fees once it loads.`);
  }
  if (!summary.closures.complete) {
    throw new Error(
      "Centre closures couldn't be read from the Calendar, so no invoices were drafted (fees could have included closed days). Draft this week's invoices from Finance → Fees once the Calendar loads."
    );
  }

  // Never report success for a run that could not see any children — that
  // is always a setup problem (key or RLS), not a quiet week.
  if (summary.families.length === 0 && summary.unassignedChildren.length === 0) {
    throw new Error(
      "No active children could be read, so no invoices were drafted. Check SUPABASE_SERVICE_ROLE_KEY in Vercel."
    );
  }

  const result: WeeklyAutoDraftResult = {
    weekStartDate,
    created: 0,
    skippedNoFee: 0,
    alreadyExisted: 0,
    unassignedChildren: summary.unassignedChildren.length,
    held: 0,
    failed: [],
  };

  // Dated in New Zealand time — the run happens on Monday evening UTC,
  // which would otherwise stamp Tuesday's invoices with Monday's date.
  const issuedDate = nzTodayDateString();
  const dueDate = addDays(issuedDate, INVOICE_DUE_DAYS);

  for (const family of summary.families) {
    const totals = invoiceTotals(family);
    // Nothing to invoice this family for this week (e.g. fully WINZ-covered,
    // or zero hours entered yet) — skip rather than draft a $0 invoice. A
    // family with a held fee is still drafted (on hold), so it's seen.
    if (totals.total_due <= 0 && !totals.hold_reason) {
      result.skippedNoFee++;
      continue;
    }
    if (totals.hold_reason && !summary.agreementsReady) {
      result.failed.push({ billPayerName: family.bill_payer_name, error: "fees need checking and the 0089 update isn't in place to hold the draft" });
      continue;
    }

    const { data: invoiceRow, error } = await supabase
      .from("invoices")
      .insert({
        bill_payer_id: family.bill_payer_id,
        week_start_date: weekStartDate,
        subtotal: totals.subtotal,
        winz_total: totals.winz_total,
        total_due: totals.total_due,
        issued_date: issuedDate,
        due_date: dueDate,
        // No logged-in user triggered this — left null rather than
        // attributed to whoever happens to be signed in when it runs.
        created_by: null,
        ...(totals.hold_reason ? { hold_reason: totals.hold_reason, held_child_ids: totals.held_child_ids } : {}),
      } as any)
      .select("id")
      .single();

    if (error || !invoiceRow) {
      if (/fees_paused/.test(error?.message ?? "")) {
        // Fees were paused while this run was under way: the database refused the draft. Stop here.
        result.paused = { since: weekStartDate, reason: "", note: `Weekly fees were paused during this run, so drafting stopped for the week of ${weekStartDate}.` };
        break;
      }
      if (error?.code === "23505") {
        // This family already has a draft, sent or paid invoice for this
        // week (made by hand, or by an earlier run) — left exactly as it
        // is. Only a voided invoice frees the week up for a new draft.
        result.alreadyExisted++;
      } else {
        result.failed.push({ billPayerName: family.bill_payer_name, error: error?.message ?? "unknown error" });
      }
      continue;
    }

    const lineItems = invoiceLines((invoiceRow as any).id, family);
    if (lineItems.length) {
      const { error: lineError } = await insertInvoiceLines(supabase, lineItems);
      if (lineError) {
        result.failed.push({ billPayerName: family.bill_payer_name, error: `line items: ${lineError.message}` });
        continue;
      }
    }

    if (totals.hold_reason) result.held++;
    result.created++;
  }

  return result;
}

/** Keeps a record of every scheduled run (migration 0072) so Settings can
 * show the last successful run from evidence rather than assuming the
 * schedule worked. Recording is best-effort: if the table isn't there yet
 * the drafts themselves are unaffected and the route still reports the
 * outcome in Vercel. */
export async function recordWeeklyInvoiceRun(run: {
  startedAt: string;
  result: WeeklyAutoDraftResult | null;
  error: string | null;
}): Promise<void> {
  try {
    const supabase = createAdminClient();
    const r = run.result;
    const { error } = await supabase.from("scheduled_job_runs").insert({
      job: WEEKLY_INVOICES_JOB,
      started_at: run.startedAt,
      finished_at: new Date().toISOString(),
      succeeded: Boolean(r) && !run.error && (r?.failed.length ?? 0) === 0,
      week_start_date: r?.weekStartDate ?? currentBillingWeek(),
      created_count: r?.created ?? 0,
      already_existed_count: r?.alreadyExisted ?? 0,
      skipped_no_fee_count: r?.skippedNoFee ?? 0,
      unassigned_children_count: r?.unassignedChildren ?? 0,
      failed_count: r?.failed.length ?? 0,
      // A paused week is a successful run with a note saying why nothing was drafted.
      error: run.error ?? (r && r.failed.length > 0 ? r.failed.map((f) => `${f.billPayerName}: ${f.error}`).join("; ").slice(0, 2000) : r?.paused ? r.paused.note : null),
    });
    if (error) console.error(`[weekly-invoices] couldn't record this run: ${error.message}`);
  } catch (err) {
    console.error("[weekly-invoices] couldn't record this run", err);
  }
}
