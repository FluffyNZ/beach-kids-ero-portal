"use server";
// Holiday fees (p209): pausing and resuming weekly fees, "No fees this
// week", and clearing draft invoices. Every change is made by one database
// function (0160) that checks the login, rechecks each record as it stands
// now, and does its whole job or nothing. These actions only prepare what
// to ask for, refuse a stale review, and say what happened in plain words.
// Nothing here emails anyone, touches a payment or credit, or changes an
// issued invoice.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getClearDrafts, getNoFeeWeek, getPausePreview, type ClearDraftsData, type NoFeeWeek, type PausePreview } from "@/lib/data/holiday-fees";
import { NO_FEE_NOTE_MAX, NO_FEE_REASON_MAX, holidayFeeError, isMondayDate } from "@/lib/fees/pause";
import { BLOCK_LABEL, NO_FEE_SKIP, draftActionText, type DraftAction, type DraftBlock } from "@/lib/fees/holiday";
import { returnInvoicesToDraft } from "@/lib/actions/invoice-workflow";

export type HolidayResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_ONLY = "Only an admin login can change fees.";

async function feesAdmin(): Promise<boolean> {
  const p = await getCurrentProfile();
  return (p as any)?.role === "admin";
}
async function management(): Promise<boolean> {
  const p = await getCurrentProfile();
  return (p as any)?.role === "admin" || (p as any)?.role === "manager";
}
const friendly = (message: string | undefined) => holidayFeeError(message) ?? (message?.trim() ? `Nothing was changed: ${message}` : "Something went wrong. Nothing was changed.");
const cleanReason = (r: string) => r.replace(/\s+/g, " ").trim();

function refresh() {
  revalidatePath("/finances/fees", "layout");
  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/clients", "layout");
  revalidatePath("/children", "layout");
  revalidatePath("/settings");
}

// ---- Pause ----------------------------------------------------------------

export async function previewFeePause(startsOn: string): Promise<HolidayResult<{ preview: PausePreview }>> {
  if (!(await management())) return { ok: false, error: ADMIN_ONLY };
  if (!isMondayDate(startsOn)) return { ok: false, error: "Choose the Monday the pause starts." };
  try {
    return { ok: true, preview: await getPausePreview(startsOn) };
  } catch (err) {
    return { ok: false, error: `The preview couldn't be worked out: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function startFeePause(input: { startsOn: string; reason: string; note: string; mention: boolean; requestKey: string }): Promise<HolidayResult<{ startsOn: string; reason: string }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  const reason = cleanReason(input.reason);
  if (!isMondayDate(input.startsOn)) return { ok: false, error: "Choose the Monday the pause starts." };
  if (!reason || reason.length > NO_FEE_REASON_MAX) return { ok: false, error: `Add the reason families will see (up to ${NO_FEE_REASON_MAX} characters).` };
  if (input.note.length > NO_FEE_NOTE_MAX) return { ok: false, error: `Keep the private note under ${NO_FEE_NOTE_MAX} characters.` };
  if (!UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  const { data, error } = await (createClient() as any).rpc("fee_pause_start", { p_starts_on: input.startsOn, p_reason: reason, p_note: input.note.trim() || null, p_mention: input.mention, p_request: input.requestKey });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, startsOn: String((data as any)?.starts_on ?? input.startsOn).slice(0, 10), reason };
}

export async function resumeFeePause(input: { pauseId: string; resumesOn: string; requestKey: string }): Promise<HolidayResult<{ resumesOn: string }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  if (!UUID.test(input.pauseId) || !UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  if (!isMondayDate(input.resumesOn)) return { ok: false, error: "Choose the first Monday to charge again." };
  const { error } = await (createClient() as any).rpc("fee_pause_resume", { p_pause: input.pauseId, p_resumes_on: input.resumesOn, p_request: input.requestKey });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, resumesOn: input.resumesOn };
}

// ---- No fees this week ------------------------------------------------------

export async function loadNoFeeWeek(weekStart: string): Promise<HolidayResult<{ data: NoFeeWeek }>> {
  if (!(await management())) return { ok: false, error: ADMIN_ONLY };
  if (!isMondayDate(weekStart)) return { ok: false, error: "Choose the Monday of the week." };
  try {
    return { ok: true, data: await getNoFeeWeek(weekStart) };
  } catch (err) {
    return { ok: false, error: `This week's fees couldn't be loaded: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export type NoFeeOutcome = { childId: string; name: string; familyName: string; done: boolean; waived: number; message: string; invoiceId?: string | null };

/**
 * Makes the week free for the chosen children (by child id). `expected` is
 * the fee each was showing when the person reviewed it: a child whose fee
 * has changed since is left alone and reported, never waived at a figure
 * nobody saw. A sibling who wasn't chosen is never touched.
 */
export async function applyNoFeeWeek(input: { weekStart: string; children: Array<{ childId: string; expected: number }>; reason: string; note: string; mention: boolean; requestKey: string }): Promise<HolidayResult<{ outcomes: NoFeeOutcome[]; waived: number; total: number }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  const reason = cleanReason(input.reason);
  if (!isMondayDate(input.weekStart)) return { ok: false, error: "Choose the Monday of the week." };
  if (!reason || reason.length > NO_FEE_REASON_MAX) return { ok: false, error: `Choose the reason families will see (up to ${NO_FEE_REASON_MAX} characters).` };
  if (input.note.length > NO_FEE_NOTE_MAX) return { ok: false, error: `Keep the private note under ${NO_FEE_NOTE_MAX} characters.` };
  if (!UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  const asked = new Map(input.children.filter((c) => UUID.test(c.childId)).map((c) => [c.childId, Number(c.expected)]));
  if (asked.size === 0) return { ok: false, error: "Choose at least one child." };
  if (asked.size > 500) return { ok: false, error: "Choose at most 500 children at a time." };

  // Fresh figures, not the ones on the screen.
  let fresh: NoFeeWeek;
  try {
    fresh = await getNoFeeWeek(input.weekStart);
  } catch (err) {
    return { ok: false, error: `This week's fees couldn't be checked, so nothing was changed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!fresh.complete || !fresh.state.ok) return { ok: false, error: "Fee pauses and waivers couldn't be checked, so nothing was changed. Try again in a moment." };
  if (!fresh.state.ready) return { ok: false, error: "This needs the 0160 database update (holiday fees) first." };
  const byId = new Map(fresh.children.map((c) => [c.childId, c]));
  const outcomes: NoFeeOutcome[] = [];
  const go: string[] = [];
  for (const [childId, expected] of Array.from(asked)) {
    const c = byId.get(childId);
    const base = { childId, name: c?.name ?? "Child", familyName: c?.familyName ?? "", done: false, waived: 0 };
    if (!c) outcomes.push({ ...base, message: NO_FEE_SKIP.not_listed });
    else if (c.status !== "ok") outcomes.push({ ...base, message: NO_FEE_SKIP[c.status === "paused" ? "week_paused" : c.status === "waived" ? "already_waived" : c.status] ?? "Not changed" });
    else if (!Number.isFinite(expected) || Math.abs(expected - c.feeTotal) > 0.005) outcomes.push({ ...base, message: NO_FEE_SKIP.changed });
    else go.push(childId);
  }

  if (go.length) {
    const { data, error } = await (createClient() as any).rpc("fee_no_charge_week", { p_week: input.weekStart, p_child_ids: go, p_public_reason: reason, p_note: input.note.trim() || null, p_mention: input.mention, p_request: input.requestKey });
    if (error) return { ok: false, error: friendly(error.message) };
    for (const r of (((data as any)?.children ?? []) as any[])) {
      const c = byId.get(r.child_id);
      const base = { childId: r.child_id, name: c?.name ?? "Child", familyName: c?.familyName ?? "" };
      if (r.outcome === "waived") {
        const action = (r.draft?.action ?? "none") as DraftAction;
        outcomes.push({ ...base, done: true, waived: c?.feeTotal ?? 0, invoiceId: r.draft?.id ?? null, message: draftActionText(action, r.draft?.number) ?? (c?.familyId ? "No invoice had been drafted for this week." : "No family account is linked, so there's no invoice.") });
      } else outcomes.push({ ...base, done: false, waived: 0, message: NO_FEE_SKIP[r.reason] ?? "Not changed" });
    }
  }
  refresh();
  outcomes.sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name));
  const done = outcomes.filter((o) => o.done);
  return { ok: true, outcomes, waived: done.length, total: Math.round(done.reduce((s, o) => s + o.waived, 0) * 100) / 100 };
}

export async function withdrawNoFeeWeek(waiverId: string, requestKey: string): Promise<HolidayResult<{ message: string }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  if (!UUID.test(waiverId) || !UUID.test(requestKey)) return { ok: false, error: "Refresh the page and try again." };
  const { data, error } = await (createClient() as any).rpc("fee_no_charge_withdraw", { p_waiver: waiverId, p_request: requestKey });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  const d = (data as any)?.draft ?? {};
  return { ok: true, message: `Withdrawn: this week is charged as usual again. ${draftActionText((d.action ?? "none") as DraftAction, d.number) ?? "Create the draft from Fees when you're ready."}` };
}

// ---- Clear drafts -----------------------------------------------------------

export async function loadClearDrafts(): Promise<HolidayResult<{ data: ClearDraftsData }>> {
  if (!(await management())) return { ok: false, error: ADMIN_ONLY };
  try {
    return { ok: true, data: await getClearDrafts() };
  } catch (err) {
    return { ok: false, error: `The drafts couldn't be loaded: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export type ClearOutcome = { id: string; number: string; done: boolean; total: number; week: string | null; message: string };

/** Clears the chosen drafts. `expected` is each draft's total as reviewed; one that has changed since is left alone. */
export async function clearDraftInvoices(input: { invoices: Array<{ id: string; expected: number }>; reason: string; requestKey: string }): Promise<HolidayResult<{ outcomes: ClearOutcome[]; cleared: number; total: number }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: "Add a reason for clearing these drafts." };
  if (!UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  const picked = input.invoices.filter((i) => UUID.test(i.id) && Number.isFinite(Number(i.expected)));
  if (picked.length === 0) return { ok: false, error: "Choose at least one draft." };
  if (picked.length > 500) return { ok: false, error: "Clear at most 500 drafts at a time." };
  const expected = Object.fromEntries(picked.map((i) => [i.id, Math.round(Number(i.expected) * 100) / 100]));
  const { data, error } = await (createClient() as any).rpc("fee_drafts_clear", { p_ids: picked.map((i) => i.id), p_reason: reason.slice(0, 300), p_request: input.requestKey, p_expected: expected });
  if (error) return { ok: false, error: friendly(error.message) };
  const outcomes: ClearOutcome[] = [
    ...((((data as any)?.cleared ?? []) as any[]).map((c) => ({ id: c.id, number: c.number ?? "Invoice", done: true, total: Number(c.total) || 0, week: c.week ?? null, message: "Cleared" }))),
    ...((((data as any)?.skipped ?? []) as any[]).map((c) => ({ id: c.id, number: c.number ?? "Invoice", done: false, total: Number(c.total) || 0, week: c.week ?? null, message: BLOCK_LABEL[c.reason as DraftBlock] ?? "Not cleared" }))),
  ];
  refresh();
  const done = outcomes.filter((o) => o.done);
  return { ok: true, outcomes, cleared: done.length, total: Math.round(done.reduce((s, o) => s + o.total, 0) * 100) / 100 };
}

/** The separate, reviewed step before an approved or scheduled invoice can be cleared: back to a plain draft. Nothing is sent. */
export async function returnHolidayInvoicesToDraft(ids: string[]): Promise<HolidayResult<{ message: string }>> {
  if (!(await feesAdmin())) return { ok: false, error: ADMIN_ONLY };
  const r = await returnInvoicesToDraft(ids.filter((id) => UUID.test(id)));
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
}
