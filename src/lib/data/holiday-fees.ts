import "server-only";
// Holiday fees (p209): everything the pause, "No fees this week" and Clear
// drafts screens show before anything is changed, worked out fresh from the
// same fee calculation and invoices as Fees and Invoices. Reads only.
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { getInvoicesList } from "@/lib/data/invoices";
import { getWeeklyFeesWithFamilies } from "@/lib/data/fees";
import { readFeePauses } from "@/lib/data/fee-pauses";
import { currentPause, openPause, pauseCovering, pausedWeeks, type FeePause } from "@/lib/fees/pause";
import { unsentInvoice, lineEdited, draftBlock, type DraftBlock, type UnsentInvoice } from "@/lib/fees/holiday";
import { invoiceBalance } from "@/lib/finance-format";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import type { Invoice } from "@/lib/types";

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export type HolidayState = {
  /** False before the 0160 update. */
  ready: boolean;
  /** False when pauses couldn't be read. */
  ok: boolean;
  pauses: FeePause[];
  /** Still paused, no end set. */
  open: FeePause | null;
  /** The pause to show now (open, or one whose free weeks haven't finished). */
  current: FeePause | null;
  /** Only an admin login can pause, resume, waive or clear. */
  canManage: boolean;
  /** An admin login (shown the controls, or why they aren't available yet). */
  isAdmin: boolean;
  thisWeek: string;
  today: string;
};

export async function getHolidayState(): Promise<HolidayState> {
  const today = nzTodayDateString();
  const thisWeek = mondayOfDateString(today);
  const [read, me, names] = await Promise.all([readFeePauses(), getCurrentProfile(), getProfilesMap().catch(() => new Map<string, { id: string; full_name: string }>())]);
  const pauses = read.pauses;
  // Who started each one (names only shown to management, who can read them anyway).
  if (pauses.length) {
    const { data } = await ((createClient().from("fee_pauses") as any).select("id, created_by"));
    const by = new Map<string, string | null>(((data ?? []) as any[]).map((r) => [r.id, r.created_by]));
    pauses.forEach((p) => (p.created_by_name = by.get(p.id) ? names.get(by.get(p.id) as string)?.full_name ?? null : null));
  }
  return { ready: read.ready, ok: read.ok, pauses, open: openPause(pauses), current: currentPause(pauses, thisWeek), canManage: (me as any)?.role === "admin" && read.ready, isAdmin: (me as any)?.role === "admin", thisWeek, today };
}

// ---------------------------------------------------------------------------
// Before pausing: what the pause would cover.
// ---------------------------------------------------------------------------

export type PauseWeekPreview = {
  week: string;
  children: number;
  /** Children who would otherwise be charged something. */
  charged: number;
  families: number;
  /** What families would otherwise pay. */
  parentPays: number;
  winz: number;
  needsChecking: number;
};

export type IssuedInvoice = { id: string; number: string; week: string; familyId: string; familyName: string; children: string[]; total: number; paid: number; owing: number; sentAt: string | null; proposal: string };

export type PausePreview = {
  startsOn: string;
  thisWeek: string;
  weeks: PauseWeekPreview[];
  /** Unsent invoices in the covered weeks, with whether each can simply be cleared. */
  unsent: UnsentInvoice[];
  /** Invoices already issued for the covered weeks. Never changed here. */
  issued: IssuedInvoice[];
  problems: string[];
};

function proposalFor(inv: Invoice): string {
  const paid = r2(inv.status === "paid" ? inv.total_due : inv.paid_amount ?? 0);
  if (paid <= 0) return "Nothing has been paid on it. If it shouldn't have been charged, void it from the invoice and tell the family.";
  if (paid < r2(inv.total_due)) return `Partly paid (${money(paid)}). Talk to the family first: voiding needs the payment reversed, and any credit or refund is your decision.`;
  return `Paid in full (${money(paid)}). Leave it as it is, or agree a credit or refund with the family yourself. Nothing is changed automatically.`;
}
const money = (n: number) => `$${r2(n).toFixed(2)}`;

function issuedOf(inv: Invoice): IssuedInvoice {
  const paid = r2(inv.status === "paid" ? inv.total_due : inv.paid_amount ?? 0);
  return {
    id: inv.id,
    number: inv.invoice_number,
    week: String(inv.week_start_date).slice(0, 10),
    familyId: inv.bill_payer_id,
    familyName: inv.bill_payer_name,
    children: inv.line_items.map((l) => l.child_name),
    total: r2(inv.total_due),
    paid,
    owing: r2(invoiceBalance(inv) ?? 0),
    sentAt: inv.sent_at ?? null,
    proposal: proposalFor(inv),
  };
}

/** The weeks from a pause's first Monday that have started or start next week (at least its first week), at most 12. */
function weeksSoFar(startsOn: string, thisWeek: string, resumesOn: string | null = null): string[] {
  const out: string[] = [];
  // Up to next week, or the first paused week itself when the pause starts later than that.
  const last = startsOn > addDays(thisWeek, 7) ? startsOn : addDays(thisWeek, 7);
  for (let w = startsOn; w <= last && (resumesOn === null || w < resumesOn) && out.length < 12; w = addDays(w, 7)) out.push(w);
  return out;
}

export async function getPausePreview(startsOn: string): Promise<PausePreview> {
  const state = await getHolidayState();
  const problems: string[] = [];
  if (!state.ready) problems.push("This needs the 0160 database update (holiday fees) first.");
  if (!state.ok) problems.push("Earlydesk couldn't read the current pause. Try again in a moment.");
  if (state.open) problems.push("Fees are already paused. Switch them back on before starting another pause.");
  else if (state.pauses.some((p) => p.resumes_on !== null && p.resumes_on > startsOn && p.resumes_on > p.starts_on)) problems.push("An earlier pause already covers that week. Choose a later Monday.");
  const weeks = weeksSoFar(startsOn, state.thisWeek);
  const [fees, all] = await Promise.all([Promise.all(weeks.map((w) => getWeeklyFeesWithFamilies(w))), getInvoicesList()]);
  const now = new Date();
  const covered = all.filter((i) => String(i.week_start_date).slice(0, 10) >= startsOn);
  if (fees.some((f) => f.summary.feeStateComplete === false)) problems.push("Fee pauses and waivers couldn't be read for one of these weeks. Try again in a moment.");
  return {
    startsOn,
    thisWeek: state.thisWeek,
    weeks: weeks.map((week, i) => {
      const kids = fees[i].summary.children;
      const ok = kids.filter((c) => c.fee_status !== "needs_checking");
      return {
        week,
        children: kids.length,
        charged: ok.filter((c) => c.parent_pays > 0).length,
        families: fees[i].byFamily.families.length,
        parentPays: r2(ok.reduce((s, c) => s + c.parent_pays, 0)),
        winz: r2(ok.reduce((s, c) => s + c.winz_payment, 0)),
        needsChecking: kids.length - ok.length,
      };
    }),
    unsent: covered.filter((i) => i.status === "draft").map((i) => unsentInvoice(i, true, now)).sort(byWeekThenFamily),
    issued: covered.filter((i) => i.status === "sent" || i.status === "paid").map(issuedOf).sort(byWeekThenFamily),
    problems,
  };
}

const byWeekThenFamily = (a: { week: string; familyName: string }, b: { week: string; familyName: string }) => a.week.localeCompare(b.week) || a.familyName.localeCompare(b.familyName);

// ---------------------------------------------------------------------------
// Clear drafts: every unsent invoice, on every page, with why (not).
// ---------------------------------------------------------------------------

export type ClearDraftsData = { state: HolidayState; unsent: UnsentInvoice[] };

export async function getClearDrafts(): Promise<ClearDraftsData> {
  const [state, drafts] = await Promise.all([getHolidayState(), getInvoicesList({ status: "draft" })]);
  const now = new Date();
  return { state, unsent: drafts.map((i) => unsentInvoice(i, Boolean(pauseCovering(state.pauses, String(i.week_start_date).slice(0, 10))), now)).sort(byWeekThenFamily) };
}

// ---------------------------------------------------------------------------
// No fees this week: every child in the week's fees, by child id.
// ---------------------------------------------------------------------------

export type NoFeeStatus = "ok" | "paused" | "waived" | "partial_waiver" | "needs_checking" | "already_free";

export type NoFeeChild = {
  childId: string;
  name: string;
  room: string | null;
  familyId: string | null;
  familyName: string;
  /** What the family pays for this child this week as things stand. */
  parentPays: number;
  /** The fee before WINZ: what would be waived. */
  feeTotal: number;
  /** WINZ that goes against the fee now (not applied once the fee is waived). */
  winz: number;
  estimate: boolean;
  status: NoFeeStatus;
  /** The family-facing reason already recorded (paused or waived). */
  reason: string | null;
  /** The waiver to withdraw, when this child's week is already waived. */
  waiverId: string | null;
  /** The family's invoice for this week, if there is one. */
  invoice: { id: string; number: string; block: DraftBlock | null; held: boolean; edited: boolean; total: number } | null;
};

export type NoFeeWeek = { week: string; state: HolidayState; paused: FeePause | null; children: NoFeeChild[]; complete: boolean };

export async function getNoFeeWeek(weekStart: string): Promise<NoFeeWeek> {
  const supabase = createClient();
  const [state, fees, invoices, waiverRes] = await Promise.all([
    getHolidayState(),
    getWeeklyFeesWithFamilies(weekStart),
    getInvoicesList({ weekStart }),
    (supabase.from("child_fee_waivers") as any).select("id, child_id, kind, amount, public_reason").eq("week_start", weekStart).is("revoked_at", null),
  ]);
  const now = new Date();
  const waivers = new Map<string, any>(((waiverRes as any).error ? [] : ((waiverRes as any).data ?? [])).map((w: any) => [w.child_id, w]));
  const family = new Map<string, { id: string | null; name: string }>();
  fees.byFamily.families.forEach((f) => [...f.children, ...(f.heldChildren ?? [])].forEach((c) => family.set(c.child_id, { id: f.bill_payer_id, name: f.bill_payer_name })));
  const invByFamily = new Map(invoices.filter((i) => i.status !== "void").map((i) => [i.bill_payer_id, i]));
  const children: NoFeeChild[] = fees.summary.children.map((c) => {
    const fam = family.get(c.child_id) ?? { id: null, name: "No family account linked" };
    const w = waivers.get(c.child_id);
    const inv = fam.id ? invByFamily.get(fam.id) ?? null : null;
    const line = inv?.line_items.find((l) => l.child_id === c.child_id) ?? null;
    const status: NoFeeStatus =
      c.no_charge?.kind === "pause" ? "paused"
      : c.no_charge?.kind === "waiver" ? "waived"
      : w?.kind === "amount" ? "partial_waiver"
      : c.fee_status === "needs_checking" ? "needs_checking"
      : c.fee_total <= 0 ? "already_free"
      : "ok";
    return {
      childId: c.child_id,
      name: c.full_name,
      room: c.room_name,
      familyId: fam.id,
      familyName: fam.name,
      parentPays: r2(c.parent_pays),
      feeTotal: r2(c.no_charge ? c.no_charge.amount : c.fee_total),
      winz: r2(c.winz_payment),
      estimate: c.fee_status === "estimate",
      status,
      reason: c.no_charge?.reason ?? null,
      waiverId: w?.id ?? null,
      invoice: inv ? { id: inv.id, number: inv.invoice_number, block: draftBlock(inv, now), held: Boolean(inv.hold_reason), edited: line ? lineEdited(line) && !line.fee_detail?.waived : false, total: r2(inv.total_due) } : null,
    };
  });
  children.sort((a, b) => a.name.localeCompare(b.name));
  return { week: weekStart, state, paused: fees.summary.pause ?? null, children, complete: fees.summary.feeStateComplete !== false && !(waiverRes as any).error };
}

// ---------------------------------------------------------------------------
// The read-only exceptions report.
// ---------------------------------------------------------------------------

export type HolidayLogEntry = { id: string; at: string; who: string | null; action: string; week: string | null; reason: string | null; invoiceNumber: string | null; childName: string | null; familyName: string | null; before: any; after: any };

export type HolidayReport = {
  state: HolidayState;
  /** Each pause with the weeks it has covered so far. */
  pauses: Array<{ pause: FeePause; weeks: string[] }>;
  /** Unsent invoices inside a paused week. */
  unsent: UnsentInvoice[];
  /** Invoices already issued for a paused week. */
  issued: IssuedInvoice[];
  /** Waived children whose family's invoice still charges them. */
  waiverConflicts: Array<{ childName: string; week: string; familyName: string; invoiceId: string; number: string; state: string; amount: number }>;
  /** No-fee weeks recorded for individual children (not withdrawn), newest first. */
  waivers: Array<{ id: string; childId: string; childName: string; week: string; reason: string | null; note: string | null; by: string | null; at: string }>;
  log: HolidayLogEntry[];
  logAvailable: boolean;
};

export async function getHolidayReport(): Promise<HolidayReport> {
  const supabase = createClient();
  const state = await getHolidayState();
  const [all, names, waiverRes, logRes, kidsRes, payersRes] = await Promise.all([
    getInvoicesList(),
    getProfilesMap().catch(() => new Map<string, { id: string; full_name: string }>()),
    (supabase.from("child_fee_waivers") as any).select("*").is("revoked_at", null).eq("kind", "full").order("week_start", { ascending: false }).limit(300),
    (supabase.from("fee_change_log") as any).select("*").order("at", { ascending: false }).limit(200),
    supabase.from("children").select("id, full_name, bill_payer_id"),
    supabase.from("bill_payers").select("id, full_name"),
  ]);
  const now = new Date();
  const kid = new Map<string, any>(((kidsRes.data ?? []) as any[]).map((k) => [k.id, k]));
  const payer = new Map<string, string>(((payersRes.data ?? []) as any[]).map((p) => [p.id, p.full_name]));
  const inPause = (i: Invoice) => Boolean(pauseCovering(state.pauses, String(i.week_start_date).slice(0, 10)));
  const waiverRows = ((waiverRes as any).error ? [] : ((waiverRes as any).data ?? [])) as any[];
  const waiverConflicts: HolidayReport["waiverConflicts"] = [];
  for (const w of waiverRows) {
    const week = String(w.week_start).slice(0, 10);
    const child = kid.get(w.child_id);
    if (!child?.bill_payer_id) continue;
    const inv = all.find((i) => i.bill_payer_id === child.bill_payer_id && String(i.week_start_date).slice(0, 10) === week && i.status !== "void");
    const line = inv?.line_items.find((l) => l.child_id === w.child_id);
    if (!inv || !line || (Number(line.fee_total) <= 0 && Number(line.parent_pays) <= 0)) continue;
    const b = draftBlock(inv, now);
    waiverConflicts.push({ childName: child.full_name, week, familyName: inv.bill_payer_name, invoiceId: inv.id, number: inv.invoice_number, state: b === "issued" ? "Issued" : b ? "Unsent, locked" : "Draft", amount: r2(line.parent_pays) });
  }
  const invNumber = new Map(all.map((i) => [i.id, i.invoice_number]));
  const logRows = ((logRes as any).error ? [] : ((logRes as any).data ?? [])) as any[];
  return {
    state,
    pauses: state.pauses.map((pause) => ({ pause, weeks: pausedWeeks(pause, addDays(state.thisWeek, 7)) })),
    unsent: all.filter((i) => i.status === "draft" && inPause(i)).map((i) => unsentInvoice(i, true, now)).sort(byWeekThenFamily),
    issued: all.filter((i) => (i.status === "sent" || i.status === "paid") && inPause(i)).map(issuedOf).sort(byWeekThenFamily),
    waiverConflicts,
    waivers: waiverRows.map((w) => ({ id: w.id, childId: w.child_id, childName: kid.get(w.child_id)?.full_name ?? "Child", week: String(w.week_start).slice(0, 10), reason: w.public_reason ?? null, note: w.internal_note ?? null, by: w.created_by ? names.get(w.created_by)?.full_name ?? null : null, at: w.created_at })),
    log: logRows.map((l) => ({ id: l.id, at: l.at, who: l.actor ? names.get(l.actor)?.full_name ?? null : null, action: l.action, week: l.week_start ? String(l.week_start).slice(0, 10) : null, reason: l.reason ?? null, invoiceNumber: l.invoice_id ? invNumber.get(l.invoice_id) ?? (l.before?.number ?? null) : l.before?.number ?? null, childName: l.child_id ? kid.get(l.child_id)?.full_name ?? null : null, familyName: l.bill_payer_id ? payer.get(l.bill_payer_id) ?? null : null, before: l.before ?? null, after: l.after ?? null })),
    logAvailable: !(logRes as any).error,
  };
}

// ---------------------------------------------------------------------------
// No-fee weeks for one family: for the family account, a child's history,
// the printable summary, and the note on the next invoice.
// ---------------------------------------------------------------------------

export type NoFeeLine = { childId: string; childName: string; room: string | null; reason: string | null; kind: "pause" | "waiver"; usualFee: number | null };
export type FamilyNoFeeWeek = { week: string; reason: string; lines: NoFeeLine[]; /** Every child the family was billed for that week was free. */ whole: boolean; mention: boolean };

/**
 * The weeks from `from` to `to` (Mondays, inclusive) in which this family's
 * children weren't charged because fees were paused or their week was waived,
 * and for which the family has no issued invoice. Usual fees are left out
 * (null) unless `withFees`: working them out means running the fee
 * calculation for each week.
 */
export async function getFamilyNoFeeWeeks(billPayerId: string, from: string, to: string, opts: { withFees?: boolean; client?: ReturnType<typeof createClient> } = {}): Promise<FamilyNoFeeWeek[]> {
  const supabase = opts.client ?? createClient();
  const read = await readFeePauses(supabase);
  if (!read.ready || !read.ok) return [];
  const { data: kidRows } = await supabase.from("children").select("id, full_name, start_date, status, leaving_date").eq("bill_payer_id", billPayerId);
  const kids = (kidRows ?? []) as any[];
  if (!kids.length) return [];
  const ids = kids.map((k) => k.id);
  const [{ data: waiverRows }, { data: invRows }] = await Promise.all([
    (supabase.from("child_fee_waivers") as any).select("child_id, week_start, kind, public_reason, mention_on_next_invoice").in("child_id", ids).gte("week_start", from).lte("week_start", to).is("revoked_at", null).eq("kind", "full"),
    (supabase.from("invoices") as any).select("week_start_date, status").eq("bill_payer_id", billPayerId).gte("week_start_date", from).lte("week_start_date", to).in("status", ["sent", "paid"]),
  ]);
  const invoiced = new Set(((invRows ?? []) as any[]).map((r) => String(r.week_start_date).slice(0, 10)));
  const out: FamilyNoFeeWeek[] = [];
  for (let week = from; week <= to && out.length < 60; week = addDays(week, 7)) {
    if (invoiced.has(week)) continue;
    const pause = pauseCovering(read.pauses, week);
    // Enrolled that week: started by its Friday, and still active (or left on or after its Monday).
    const enrolled = kids.filter((k) => (!k.start_date || String(k.start_date).slice(0, 10) <= addDays(week, 4)) && (k.status === "active" || (Boolean(k.leaving_date) && String(k.leaving_date).slice(0, 10) >= week)));
    if (!enrolled.length) continue;
    const waived = ((waiverRows ?? []) as any[]).filter((w) => String(w.week_start).slice(0, 10) === week);
    const lines: NoFeeLine[] = pause
      ? enrolled.map((k) => ({ childId: k.id, childName: k.full_name, room: null, reason: pause.reason, kind: "pause" as const, usualFee: null }))
      : waived.filter((w) => enrolled.some((k) => k.id === w.child_id)).map((w) => ({ childId: w.child_id, childName: kids.find((k) => k.id === w.child_id)?.full_name ?? "Child", room: null, reason: w.public_reason ?? null, kind: "waiver" as const, usualFee: null }));
    if (!lines.length) continue;
    const whole = Boolean(pause) || lines.length === enrolled.length;
    out.push({ week, reason: pause?.reason ?? (lines.find((l) => l.reason)?.reason ?? "Fee waived"), lines, whole, mention: pause ? pause.mention_on_next_invoice : waived.some((w) => w.mention_on_next_invoice) });
  }
  if (opts.withFees) {
    for (const w of out) {
      try {
        const fees = await getWeeklyFeesWithFamilies(w.week, supabase as any);
        w.lines.forEach((l) => {
          const c = fees.summary.children.find((x) => x.child_id === l.childId);
          if (c) {
            l.room = c.room_name;
            l.usualFee = c.no_charge && c.fee_status !== "needs_checking" ? r2(c.no_charge.amount) : null;
          }
        });
      } catch {
        // Usual fees stay unknown: shown as no charge, without an amount.
      }
    }
  }
  return out;
}
