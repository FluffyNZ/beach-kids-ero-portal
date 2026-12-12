"use server";
// Applying (and undoing) the starting-balances preview. Only a management
// login pressing the button on Fees → Starting balances runs this. It
// never sends an email and never touches Xero. Everything it changes is
// recorded on the run so it can be undone; nothing is ever deleted.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { getTransitionPreview } from "@/lib/data/finance-transition";
import { TRANSITION_DUE_DAYS, transitionPlan } from "@/lib/finance-transition";
import { addDays, nzTodayDateString } from "@/lib/utils";

export type TransitionResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_READY = "The starting-balances update (0100) hasn't been run in Supabase yet. Nothing was changed.";

function revalidate() {
  for (const p of ["/finances/transition", "/finances/invoices", "/finances/statements", "/finances/fees", "/finances/clients", "/finances/payments"]) revalidatePath(p);
}

/**
 * Creates the historical invoices exactly as the preview shows them
 * (issued, not emailed) and sets aside unpaid invoices from before the
 * start date. `fingerprint` is the one from the page the person was
 * looking at: if any figure has changed since, nothing is done.
 */
export async function applyTransition(fingerprint: string): Promise<TransitionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused };
  const supabase = createClient();
  const probe = await (supabase.from("finance_transition_runs") as any).select("id, status").limit(50);
  if (probe.error) return { ok: false, message: NOT_READY };
  if (((probe.data ?? []) as Array<{ status: string }>).some((r) => r.status === "applying")) {
    return { ok: false, message: "A run is already in progress or didn't finish. Undo it below before starting another." };
  }

  const data = await getTransitionPreview();
  if (!data.closuresComplete || !data.agreementsReady) return { ok: false, message: "Closures or fee arrangements couldn't be loaded, so the figures can't be trusted. Nothing was changed — refresh and try again." };
  const plan = transitionPlan(data.preview);
  if (plan.fingerprint !== fingerprint) return { ok: false, message: "The figures have changed since this page was loaded. Nothing was changed — refresh, review them again, then apply." };
  if (plan.create.length === 0 && plan.setAside.length === 0) return { ok: false, message: "There's nothing to create or set aside." };

  const { data: auth } = await supabase.auth.getUser();
  const userId = auth?.user?.id ?? null;
  const today = nzTodayDateString();
  const now = new Date().toISOString();

  // 1. Back up what's about to be set aside, and record the run, before changing anything.
  const setAsideIds = plan.setAside.map((s) => s.id);
  let backup: unknown[] = [];
  if (setAsideIds.length) {
    const [inv, lines] = await Promise.all([
      (supabase.from("invoices") as any).select("*").in("id", setAsideIds),
      supabase.from("invoice_line_items").select("*").in("invoice_id", setAsideIds),
    ]);
    if (inv.error || lines.error) return { ok: false, message: `Couldn't take the backup copy (${inv.error?.message ?? lines.error?.message}). Nothing was changed.` };
    backup = ((inv.data ?? []) as any[]).map((row) => ({ invoice: row, lines: ((lines.data ?? []) as any[]).filter((l) => l.invoice_id === row.id) }));
    if (backup.length !== setAsideIds.length) return { ok: false, message: "Couldn't take a complete backup copy. Nothing was changed." };
  }
  const { data: run, error: runError } = await (supabase.from("finance_transition_runs") as any)
    .insert({
      created_by: userId,
      start_date: data.preview.startDate,
      reference_week: data.preview.referenceWeek,
      status: "applying",
      fingerprint,
      summary: { create: plan.create.map((c) => ({ billPayerId: c.billPayerId, familyName: c.familyName, week: c.week, totalDue: c.totalDue })), waiting: plan.waiting, leftAlone: plan.leftAlone, setAside: plan.setAside },
      backup,
    })
    .select("id")
    .single();
  if (runError || !run) return { ok: false, message: `Couldn't record the run (${runError?.message ?? "unknown error"}). Nothing was changed.` };
  const runId = (run as { id: string }).id;
  const failRun = async (error: string) => {
    await (supabase.from("finance_transition_runs") as any).update({ status: "failed", error: error.slice(0, 900) }).eq("id", runId);
  };
  const restoreSetAside = async () => {
    for (const b of backup as Array<{ invoice: { id: string; status: string } }>) {
      await (supabase.from("invoices") as any).update({ status: b.invoice.status }).eq("id", b.invoice.id).eq("status", "void");
    }
  };

  // 2. Set aside unpaid invoices from before the start date (void: kept, no longer owed).
  if (setAsideIds.length) {
    const { data: voided, error } = await (supabase.from("invoices") as any).update({ status: "void" }).in("id", setAsideIds).in("status", ["sent", "draft"]).select("id");
    if (error || (voided ?? []).length !== setAsideIds.length) {
      await restoreSetAside();
      await failRun(error?.message ?? "Some invoices had changed.");
      return { ok: false, message: `Couldn't set aside the earlier invoices (${error?.message ?? "they changed meanwhile"}). Everything was put back.` };
    }
  }

  // 3. Create the historical invoices in one go: all of them or none.
  let createdIds: string[] = [];
  if (plan.create.length) {
    const rows = plan.create.map((c) => ({
      bill_payer_id: c.billPayerId,
      week_start_date: c.week,
      status: "sent",
      subtotal: c.subtotal,
      winz_total: c.winzTotal,
      total_due: c.totalDue,
      issued_date: today,
      due_date: addDays(today, TRANSITION_DUE_DAYS),
      // Issued, never emailed: sent_to_email stays empty.
      sent_at: now,
      sent_to_email: null,
      approved_at: now,
      approved_by: userId,
      created_by: userId,
      transition_run_id: runId,
    }));
    const { data: made, error } = await (supabase.from("invoices") as any).insert(rows).select("id, bill_payer_id, week_start_date");
    if (error || !made || made.length !== rows.length) {
      await restoreSetAside();
      await failRun(error?.message ?? "Not every invoice was created.");
      if (made?.length) await (supabase.from("invoices") as any).update({ status: "void" }).eq("transition_run_id", runId);
      return {
        ok: false,
        message:
          error?.code === "23505"
            ? "A family already has an invoice for one of these weeks, so nothing was created (no duplicates). Refresh and review the figures again."
            : `Couldn't create the invoices (${error?.message ?? "unknown error"}). Nothing was created.`,
      };
    }
    const idOf = new Map((made as Array<{ id: string; bill_payer_id: string; week_start_date: string }>).map((m) => [`${m.bill_payer_id}|${String(m.week_start_date).slice(0, 10)}`, m.id]));
    createdIds = Array.from(idOf.values());
    const lines = plan.create.flatMap((c) => c.lines.map((l) => ({ invoice_id: idOf.get(`${c.billPayerId}|${c.week}`), ...l, is_estimated: false })));
    const lineError = lines.some((l) => !l.invoice_id) ? { message: "an invoice couldn't be matched to its lines" } : (await supabase.from("invoice_line_items").insert(lines as any)).error;
    if (lineError) {
      await (supabase.from("invoices") as any).update({ status: "void" }).eq("transition_run_id", runId);
      await restoreSetAside();
      await failRun(lineError.message);
      return { ok: false, message: `The invoice lines couldn't be saved (${lineError.message}), so the new invoices were voided and everything else was put back.` };
    }
  }

  await (supabase.from("finance_transition_runs") as any)
    .update({ status: "applied", created_count: createdIds.length, created_total: plan.createTotal, set_aside_count: setAsideIds.length })
    .eq("id", runId);
  revalidate();
  const parts = [`${createdIds.length} historical ${createdIds.length === 1 ? "invoice" : "invoices"} created ($${plan.createTotal.toFixed(2)}), not emailed.`];
  if (setAsideIds.length) parts.push(`${setAsideIds.length} earlier ${setAsideIds.length === 1 ? "invoice" : "invoices"} set aside.`);
  if (plan.waiting.length) parts.push(`${plan.waiting.length} family ${plan.waiting.length === 1 ? "week is" : "weeks are"} still waiting (a fee to confirm, or your decision) — apply again for those afterwards.`);
  return { ok: true, message: parts.join(" ") };
}

/** Puts a run back: voids the invoices it created and restores the ones it set aside. */
export async function undoTransition(runId: string): Promise<TransitionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused };
  const supabase = createClient();
  const { data: run, error } = await (supabase.from("finance_transition_runs") as any).select("*").eq("id", runId).maybeSingle();
  if (error) return { ok: false, message: NOT_READY };
  if (!run) return { ok: false, message: "That run wasn't found." };
  if (run.status === "undone") return { ok: false, message: "That run has already been undone." };

  const { data: created } = await (supabase.from("invoices") as any).select("id, invoice_number, status").eq("transition_run_id", runId).neq("status", "void");
  const ids = ((created ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (ids.length) {
    const paid = ((created ?? []) as Array<{ invoice_number: string; status: string }>).filter((c) => c.status === "paid");
    const { data: allocs, error: allocError } = await (supabase.from("fee_payment_allocations") as any).select("invoice_id").in("invoice_id", ids).is("reversed_at", null);
    const matched = new Set(((allocError ? [] : allocs ?? []) as Array<{ invoice_id: string }>).map((a) => a.invoice_id));
    if (paid.length || matched.size) {
      const names = ((created ?? []) as Array<{ id: string; invoice_number: string; status: string }>).filter((c) => c.status === "paid" || matched.has(c.id)).map((c) => c.invoice_number);
      return { ok: false, message: `${names.length} of this run's invoices have payments recorded (${names.slice(0, 8).join(", ")}${names.length > 8 ? "…" : ""}). Reverse those payments first, then undo. Nothing was changed.` };
    }
    const { error: voidError } = await (supabase.from("invoices") as any).update({ status: "void" }).in("id", ids);
    if (voidError) return { ok: false, message: `Couldn't undo (${voidError.message}). Nothing was changed.` };
  }
  let restored = 0;
  for (const b of (run.backup ?? []) as Array<{ invoice: { id: string; status: string } }>) {
    const { data: back } = await (supabase.from("invoices") as any).update({ status: b.invoice.status }).eq("id", b.invoice.id).eq("status", "void").select("id");
    restored += back?.length ?? 0;
  }
  const { data: auth } = await supabase.auth.getUser();
  await (supabase.from("finance_transition_runs") as any).update({ status: "undone", undone_at: new Date().toISOString(), undone_by: auth?.user?.id ?? null }).eq("id", runId);
  revalidate();
  return { ok: true, message: `Undone: ${ids.length} ${ids.length === 1 ? "invoice" : "invoices"} voided${restored ? `, ${restored} earlier ${restored === 1 ? "invoice" : "invoices"} restored` : ""}. They stay in the invoice list as void.` };
}
