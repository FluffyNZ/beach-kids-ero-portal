import "server-only";
// Sends approved invoices whose scheduled time has passed. Called every
// few minutes by the Supabase scheduler (migration 0099), so it works
// with nobody logged in. Each invoice is claimed before it's emailed, so
// overlapping runs or a "Send now" at the same moment can't send twice.
import { createAdminClient } from "@/lib/supabase/admin";
import { deliverInvoice, SEND_GAP_MS, sleep } from "@/lib/invoices/deliver";
import { currentBillingWeek } from "@/lib/cron/weekly-invoices";

export const SEND_SCHEDULED_JOB = "send-scheduled-invoices";

export type ScheduledSendResult = { due: number; sent: string[]; failed: Array<{ number: string; reason: string }>; skipped: number; leftForNextRun: number };

/** Stops starting new emails after this long; the next run picks up the rest. */
const RUN_BUDGET_MS = 45_000;

export async function sendScheduledInvoices(now: Date = new Date()): Promise<ScheduledSendResult> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("invoices")
    .select("id, scheduled_for")
    .eq("status", "draft")
    .not("approved_at", "is", null)
    .lte("scheduled_for", now.toISOString())
    .is("last_send_error", null)
    .order("scheduled_for", { ascending: true })
    .limit(200);
  if (error) throw new Error(`Couldn't read scheduled invoices: ${error.message}`);
  const due = (data ?? []) as Array<{ id: string }>;
  const result: ScheduledSendResult = { due: due.length, sent: [], failed: [], skipped: 0, leftForNextRun: 0 };
  const started = Date.now();
  let sentAny = false;
  for (const row of due) {
    if (Date.now() - started > RUN_BUDGET_MS) {
      result.leftForNextRun++;
      continue;
    }
    if (sentAny) await sleep(SEND_GAP_MS);
    const r = await deliverInvoice(supabase, row.id, { due: true, now: new Date() });
    if (r.outcome === "sent") {
      result.sent.push(r.number);
      sentAny = true;
    } else if (r.outcome === "failed") {
      result.failed.push({ number: r.number, reason: r.reason });
      sentAny = true;
    } else result.skipped++;
  }
  return result;
}

/** Recorded in the same run history as the weekly drafts (Settings). Runs with nothing due aren't recorded. */
export async function recordScheduledSendRun(startedAt: string, result: ScheduledSendResult | null, error: string | null): Promise<void> {
  if (result && result.due === 0 && !error) return;
  try {
    const supabase = createAdminClient();
    const { error: insertError } = await supabase.from("scheduled_job_runs").insert({
      job: SEND_SCHEDULED_JOB,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      succeeded: !error && (result?.failed.length ?? 0) === 0,
      week_start_date: currentBillingWeek(),
      created_count: result?.sent.length ?? 0,
      already_existed_count: result?.skipped ?? 0,
      skipped_no_fee_count: result?.leftForNextRun ?? 0,
      unassigned_children_count: 0,
      failed_count: result?.failed.length ?? 0,
      error: error ?? (result?.failed.length ? result.failed.map((f) => `${f.number}: ${f.reason}`).join("; ").slice(0, 2000) : null),
    } as any);
    if (insertError) console.error(`[send-scheduled-invoices] couldn't record this run: ${insertError.message}`);
  } catch (err) {
    console.error("[send-scheduled-invoices] couldn't record this run", err);
  }
}
