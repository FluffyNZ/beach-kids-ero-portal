"use server";

// One absence workflow (p213), used from a child's profile, Attendance and
// fee reviews. It always shows what a change does before it is saved: the
// roll, this child's fee, each sibling's fee and the family's total for every
// week touched. Saving checks again that nothing moved since the preview.
//
// Who can do what stays as it was:
//   * an admin decides the fee treatment (no charge / charge as booked);
//   * a manager records time away, and the fee decision waits for an admin
//     (until then the day is charged as booked, as before);
//   * past dates, confirmed weekly hours and invoices keep their locks. An
//     ordinary draft can be brought up to date in the same reviewed step.
// Nothing is issued, emailed, voided or refunded from here.

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";
import { absenceId, absenceNote } from "@/lib/data/absence-records";
import { loadFamilyWeek, weekInvoiceOf, type WeekInvoice } from "@/lib/data/child-week";
import { getInvoicesList } from "@/lib/data/invoices";
import { calcWeek, dayEffectNote, familyTotal, moneyOf, stamp, weekDays, withDayChoices, type DayChoice } from "@/lib/children/child-week";
import type { Day } from "@/lib/fees/agreement";
import { updateDraftToRecalculated } from "@/lib/actions/weekly-fees";
import { AWAY_REASON_LABEL, type AwayReason } from "@/lib/time-away";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export type AbsenceChoice = DayChoice | "undecided" | "remove";
export type AbsenceDayInput = { date: string; choice: AbsenceChoice };

export type AbsenceDayPreview = {
  date: string;
  choice: AbsenceChoice;
  /** Why this day can't be changed here, and where to go instead. */
  locked: { reason: string; href: string | null; linkLabel: string | null } | null;
  /** Nothing would change (already recorded this way). */
  same: boolean;
  note: string | null;
};

export type AbsenceWeekPreview = {
  weekStart: string;
  days: AbsenceDayPreview[];
  children: Array<{ id: string; name: string; before: number | null; after: number | null; self: boolean }>;
  familyBefore: number | null;
  familyAfter: number | null;
  invoice: (Pick<WeekInvoice, "id" | "number" | "stage" | "unissued" | "total" | "edited" | "held">) | null;
  /** The saved draft can be brought up to date in this step. */
  canUpdateDraft: boolean;
  draftAfter: number | null;
  firstBack: string | null;
};

export type AbsencePreview =
  | { ok: true; canDecide: boolean; weeks: AbsenceWeekPreview[]; stamp: string; anyChange: boolean; anyLocked: boolean }
  | { ok: false; error: string };

export type AbsenceSaveResult =
  | { ok: true; saved: number; draftsUpdated: number; message: string }
  | { ok: false; error: string; stale?: boolean };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNAVAILABLE = "Bookings, time away or fees couldn't be checked just now, so nothing was changed. Refresh and try again.";
const first = (name: string) => name.trim().split(/\s+/)[0];

async function who() {
  const profile = await getCurrentProfile();
  if (!profile || !isManagementRole(profile.role) || ("active" in profile && (profile as any).active === false)) return null;
  return { id: profile.id as string, admin: profile.role === "admin" };
}

async function childRow(childId: string) {
  if (!UUID.test(childId)) return null;
  const { data } = await (createClient().from("children") as any).select("id, full_name, preferred_name, bill_payer_id, start_date, leaving_date, status").eq("id", childId).maybeSingle();
  return (data as any) ?? null;
}

type Plan = {
  preview: AbsenceWeekPreview;
  /** Rows to cancel, then rows to add, for this week. */
  cancel: Array<{ id: string; start: string; end: string; reason: string; note: string | null }>;
  insert: Array<Record<string, unknown>>;
  stampParts: string;
};

/** Works out one week: what each requested day would do, and exactly which rows would be written. */
async function planWeek(child: any, weekStart: string, wanted: AbsenceDayInput[], me: { id: string; admin: boolean }, reason: AwayReason, note: string): Promise<Plan | null> {
  const fam = await loadFamilyWeek(child, weekStart);
  if (!fam || !fam.absences.ok || fam.inputs.feeStateComplete === false || !fam.inputs.closuresComplete || !fam.inputs.plannerDataComplete) return null;
  const today = nzTodayDateString();
  const member = fam.members[0];
  const away = fam.awayBy.get(child.id) ?? [];
  const before = calcWeek(member);
  const days = weekDays(member, before, away);
  let invoice: WeekInvoice | null = null;
  if (child.bill_payer_id) {
    const list = await getInvoicesList({ billPayerId: child.bill_payer_id, weekStart }, fam.supabase as any);
    const inv = list.find((i) => i.status !== "void") ?? null;
    invoice = inv ? weekInvoiceOf(inv) : null;
  }
  // Cancelled planner rows for these dates: the next one needs the next id (see absence-records).
  const { data: goneRows, error: goneError } = await (fam.supabase.from("child_time_away") as any).select("id, start_date, end_date, cancelled_at").eq("child_id", child.id).lte("start_date", addDays(weekStart, 4)).gte("end_date", weekStart);
  if (goneError) return null;
  const gone = new Map<string, number>();
  for (const r of (goneRows ?? []) as any[]) {
    if (!r.cancelled_at || String(r.id)[14] !== "8") continue;
    const k = String(r.start_date).slice(0, 10);
    gone.set(k, (gone.get(k) ?? 0) + 1);
  }

  const ordinaryDraft = Boolean(invoice && invoice.stage === "draft" && !invoice.held);
  const invoiceLock = (): AbsenceDayPreview["locked"] => {
    if (!invoice) return null;
    if (ordinaryDraft) return me.admin ? null : { reason: "This week already has a draft invoice. An admin can change this day and bring the draft up to date.", href: null, linkLabel: null };
    if (invoice.stage === "draft") return { reason: "This week's draft is on hold. Sort out the hold in Weekly fees first.", href: `/finances/fees?week=${weekStart}`, linkLabel: "Open Weekly fees" };
    if (invoice.stage === "approved" || invoice.stage === "scheduled" || invoice.stage === "sending") return { reason: `This week's invoice is ${invoice.stage === "approved" ? "approved" : invoice.stage === "scheduled" ? "scheduled to send" : "being sent"}. Return it to a draft in the invoice review before changing this day.`, href: `/finances/invoices/${invoice.id}`, linkLabel: "Open the invoice" };
    if (invoice.paid > 0) return { reason: `Invoice ${invoice.number} for this week has a payment on it. A change here needs a payment review first.`, href: `/finances/invoices/${invoice.id}`, linkLabel: "Open the invoice" };
    return { reason: `Invoice ${invoice.number} for this week has been issued, and issued invoices keep their amount. Make the correction from the invoice.`, href: `/finances/invoices/${invoice.id}`, linkLabel: "Open the invoice" };
  };

  const changes: Array<{ day: Day; choice: DayChoice | "remove" }> = [];
  const cancel: Plan["cancel"] = [];
  const insert: Plan["insert"] = [];
  const cancelled = new Set<string>();
  const out: AbsenceDayPreview[] = [];
  const who2 = first(member.name);
  const pieces = (rec: { start: string; end: string; reason: string; note: string | null }, without: Set<string>) => {
    // What's left of a longer time away once some of its days get their own decision.
    const rows: Array<Record<string, unknown>> = [];
    let run: string | null = null;
    for (let d = rec.start; d <= rec.end; d = addDays(d, 1)) {
      if (without.has(d)) {
        if (run) rows.push({ id: randomUUID(), child_id: child.id, start_date: run, end_date: addDays(d, -1), reason: rec.reason, note: rec.note, created_by: me.id });
        run = null;
      } else if (!run) run = d;
    }
    if (run) rows.push({ id: randomUUID(), child_id: child.id, start_date: run, end_date: rec.end, reason: rec.reason, note: rec.note, created_by: me.id });
    return rows;
  };
  const splitOut = new Map<string, Set<string>>();

  for (const w of wanted) {
    const d = days.find((x) => x.date === w.date);
    if (!d) return null;
    const current: AbsenceChoice | "none" = d.away ? d.away.charge ?? "undecided" : "none";
    const same = (w.choice === "remove" && current === "none") || w.choice === current;
    let locked: AbsenceDayPreview["locked"] = null;
    if (!same) {
      if (d.state === "not_booked") locked = { reason: "Not a booked day.", href: null, linkLabel: null };
      else if (d.state === "closed") locked = { reason: `The centre is closed${d.closedReason ? ` (${d.closedReason})` : ""}. Nothing is charged for this day.`, href: null, linkLabel: null };
      else if (d.state === "not_started") locked = { reason: "Before their start date.", href: null, linkLabel: null };
      else if (d.state === "left") locked = { reason: "After their leaving date.", href: null, linkLabel: null };
      else if (d.state === "to_confirm") locked = { reason: "Their booking times are still to be confirmed.", href: null, linkLabel: null };
      else if (w.date < today) locked = { reason: "This day has passed. Record what happened in Attendance.", href: `/children/hours?week=${weekStart}`, linkLabel: "Open Attendance" };
      else if (member.ctx.actualHours) locked = { reason: "Weekly hours are already confirmed for this week. Change the hours in Attendance.", href: `/children/hours?week=${weekStart}`, linkLabel: "Open Attendance" };
      else if (!me.admin && (w.choice === "waive" || w.choice === "charge")) locked = { reason: "Only an admin can decide whether a day is charged.", href: null, linkLabel: null };
      else if (!me.admin && d.away && d.away.charge) locked = { reason: "This day has a fee decision on it, so only an admin can change it.", href: null, linkLabel: null };
      else locked = invoiceLock();
    }
    const feeChoice: DayChoice | "remove" = w.choice === "waive" || w.choice === "charge" ? w.choice : "remove";
    let effect: string | null = null;
    if (!same && !locked) {
      changes.push({ day: d.day, choice: feeChoice });
      if (d.away && !cancelled.has(d.away.id)) {
        if (d.away.start === d.away.end) {
          cancel.push({ id: d.away.id, start: d.away.start, end: d.away.end, reason: d.away.reason, note: d.away.note });
          cancelled.add(d.away.id);
        } else {
          const set = splitOut.get(d.away.id) ?? new Set<string>();
          set.add(w.date);
          splitOut.set(d.away.id, set);
        }
      } else if (d.away && d.away.start !== d.away.end) {
        splitOut.get(d.away.id)?.add(w.date);
      }
      if (w.choice === "waive" || w.choice === "charge") {
        const n = (gone.get(w.date) ?? 0) + (d.away && d.away.id[14] === "8" ? 1 : 0);
        insert.push({ id: absenceId(child.id, w.date, n), child_id: child.id, start_date: w.date, end_date: w.date, reason, note: absenceNote(w.choice, note), created_by: me.id });
      } else if (w.choice === "undecided") {
        insert.push({ id: randomUUID(), child_id: child.id, start_date: w.date, end_date: w.date, reason, note: note.trim().slice(0, 300) || null, created_by: me.id });
      }
      const after1 = calcWeek(member, withDayChoices(member.ctx, [{ day: d.day, choice: feeChoice }]));
      effect = w.choice === "undecided" ? `${who2} is off the expected roll for the day. It stays charged as booked until an admin decides the fee.` : dayEffectNote(before, after1, d.day, feeChoice, who2);
    }
    out.push({ date: w.date, choice: w.choice, locked, same, note: effect });
  }
  // Longer time away with some days taken out: the original is kept (cancelled, with who and when) and the rest goes back as it was.
  for (const [id, set] of splitOut) {
    const rec = away.find((a) => a.id === id)!;
    cancel.push({ id: rec.id, start: rec.start, end: rec.end, reason: rec.reason, note: rec.note });
    insert.push(...pieces(rec, set));
  }

  const afterCtx = withDayChoices(member.ctx, changes);
  const after = calcWeek(member, afterCtx);
  const sibs = fam.members.slice(1).map((m) => moneyOf(m, calcWeek(m), m.ctx.winzWeekly));
  const b = moneyOf(member, before, member.ctx.winzWeekly);
  const a = moneyOf(member, after, member.ctx.winzWeekly);
  const familyBefore = familyTotal([b.share, ...sibs.map((s) => s.share)]);
  const familyAfter = familyTotal([a.share, ...sibs.map((s) => s.share)]);
  const canUpdateDraft = Boolean(me.admin && ordinaryDraft && !invoice?.edited && changes.length && familyAfter !== null && invoice && Math.round(invoice.total * 100) !== Math.round(familyAfter * 100));
  // The first day they're expected back after the last day away in this change.
  const lastAway = wanted.filter((w, i) => w.choice !== "remove" && !out[i].locked).map((w) => w.date).sort().pop() ?? null;
  let firstBack: string | null = null;
  if (lastAway) {
    const awayDates = new Set([...days.filter((d) => d.away).map((d) => d.date), ...wanted.filter((w) => w.choice !== "remove").map((w) => w.date)]);
    wanted.filter((w) => w.choice === "remove").forEach((w) => awayDates.delete(w.date));
    firstBack = days.find((d) => d.date > lastAway && (d.state === "booked" || d.state === "away") && !awayDates.has(d.date))?.date ?? null;
  }
  return {
    preview: {
      weekStart,
      days: out,
      children: [{ id: member.id, name: member.name, before: b.share, after: a.share, self: true }, ...sibs.map((s) => ({ id: s.id, name: s.name, before: s.share, after: s.share, self: false }))],
      familyBefore,
      familyAfter,
      invoice: invoice ? { id: invoice.id, number: invoice.number, stage: invoice.stage, unissued: invoice.unissued, total: invoice.total, edited: invoice.edited, held: invoice.held } : null,
      canUpdateDraft,
      draftAfter: canUpdateDraft ? familyAfter : null,
      firstBack,
    },
    cancel,
    insert,
    stampParts: stamp([weekStart, JSON.stringify(member.ctx.absenceCharges ?? {}), JSON.stringify(member.ctx.actualHours ?? null), away.map((x) => `${x.id}:${x.charge ?? ""}`).join(","), invoice ? `${invoice.id}:${invoice.stage}:${invoice.total}` : "none", b.share, familyBefore, member.booking?.id ?? "", member.ctx.waiver?.id ?? "", member.ctx.pause ? "p" : ""]),
  };
}

function checkInput(input: { childId: string; days: AbsenceDayInput[]; reason: string; note: string }): string | null {
  if (!input || !UUID.test(input.childId) || !Array.isArray(input.days) || !input.days.length || input.days.length > 60) return "Choose at least one day.";
  if (typeof input.reason !== "string" || !Object.prototype.hasOwnProperty.call(AWAY_REASON_LABEL, input.reason)) return "Choose a reason.";
  if (typeof input.note !== "string" || input.note.length > 220) return "Keep the note under 220 characters.";
  const seen = new Set<string>();
  for (const d of input.days) {
    if (!d || !DATE.test(d.date) || !["waive", "charge", "undecided", "remove"].includes(d.choice)) return "Check the days and try again.";
    if (seen.has(d.date)) return "Each day can only be chosen once.";
    seen.add(d.date);
  }
  return null;
}

async function plan(input: { childId: string; days: AbsenceDayInput[]; reason: AwayReason; note: string }) {
  const me = await who();
  if (!me) return { error: "Only a manager or admin login can record time away." } as const;
  const bad = checkInput(input);
  if (bad) return { error: bad } as const;
  const child = await childRow(input.childId);
  if (!child) return { error: "That child couldn't be found." } as const;
  if (child.status !== "active") return { error: "Time away can only be recorded for a child who's enrolled now." } as const;
  const byWeek = new Map<string, AbsenceDayInput[]>();
  for (const d of input.days) {
    const w = mondayOfDateString(d.date);
    byWeek.set(w, [...(byWeek.get(w) ?? []), d]);
  }
  if (byWeek.size > 8) return { error: "That's more than eight weeks. For longer, change their regular days or leaving date." } as const;
  const plans: Plan[] = [];
  for (const [week, days] of Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const p = await planWeek(child, week, days, me, input.reason, input.note).catch(() => null);
    if (!p) return { error: UNAVAILABLE } as const;
    plans.push(p);
  }
  return { me, child, plans, stamp: stamp(plans.map((p) => p.stampParts)) } as const;
}

/** What recording (or changing, or removing) these days of time away would do. Changes nothing. */
export async function previewChildAbsence(input: { childId: string; days: AbsenceDayInput[]; reason: AwayReason; note: string }): Promise<AbsencePreview> {
  const p = await plan(input);
  if ("error" in p) return { ok: false, error: p.error as string };
  const days = p.plans.flatMap((x) => x.preview.days);
  return { ok: true, canDecide: p.me.admin, weeks: p.plans.map((x) => x.preview), stamp: p.stamp, anyChange: days.some((d) => !d.same && !d.locked), anyLocked: days.some((d) => d.locked) };
}

function refresh(childId: string) {
  for (const path of [`/children/${childId}`, "/children", "/children/hours/absences", "/children/hours", "/dashboard", "/calendar", "/roster/attendance-roll", "/roster/ratios", "/my", "/finances", "/finances/fees"]) revalidatePath(path);
}

/**
 * Saves exactly what was previewed. Refused, with nothing changed, when
 * anything it depends on has moved since (another person's edit, a new
 * invoice, confirmed hours) or when any chosen day is locked.
 */
export async function saveChildAbsence(input: { childId: string; days: AbsenceDayInput[]; reason: AwayReason; note: string; stamp: string; updateDrafts: boolean }): Promise<AbsenceSaveResult> {
  const p = await plan(input);
  if ("error" in p) return { ok: false, error: p.error as string };
  if (p.stamp !== input.stamp) return { ok: false, stale: true, error: "Something changed since this was worked out (someone else may have edited this week), so nothing was saved. Check the new figures and save again." };
  const all = p.plans.flatMap((x) => x.preview.days);
  if (all.some((d) => d.locked)) return { ok: false, error: "One of the days can't be changed here, so nothing was saved. Take that day out and try again." };
  if (!all.some((d) => !d.same)) return { ok: false, error: "That's already recorded. Nothing was changed." };
  const supabase = createClient();
  const cancels = p.plans.flatMap((x) => x.cancel);
  const inserts = p.plans.flatMap((x) => x.insert);
  const at = new Date().toISOString();
  const done: string[] = [];
  for (const c of cancels) {
    const { data, error } = await (supabase.from("child_time_away") as any).update({ cancelled_at: at, cancelled_by: p.me.id }).eq("id", c.id).eq("child_id", input.childId).is("cancelled_at", null).select("id");
    if (error || ((data ?? []) as any[]).length !== 1) {
      // Put back anything already cancelled in this step, so a failure leaves the week as it was.
      for (const id of done) await (supabase.from("child_time_away") as any).update({ cancelled_at: null, cancelled_by: null }).eq("id", id).eq("child_id", input.childId);
      return { ok: false, stale: true, error: "That time away was changed by someone else just now, so nothing was saved. Refresh and check the week." };
    }
    done.push(c.id);
  }
  if (inserts.length) {
    // One insert for every new row: if any can't be saved, none are.
    const { error } = await (supabase.from("child_time_away") as any).insert(inserts);
    if (error) {
      let restored = true;
      for (const id of done) {
        const r = await (supabase.from("child_time_away") as any).update({ cancelled_at: null, cancelled_by: null }).eq("id", id).eq("child_id", input.childId).select("id");
        if (r.error) restored = false;
      }
      return { ok: false, stale: error.code === "23505", error: restored ? (error.code === "23505" ? "Time away was just saved for one of these days by someone else, so nothing was changed. Refresh and check the week." : "The time away couldn't be saved, so nothing was changed. Refresh and try again.") : "The time away couldn't be saved, and the earlier entry couldn't be put back. Refresh and check this week before doing anything else." };
    }
  }
  // Bring each ordinary draft up to date, only when asked and only by the amounts that were shown.
  let draftsUpdated = 0;
  const draftProblems: string[] = [];
  if (input.updateDrafts && p.me.admin) {
    for (const x of p.plans) {
      const pv = x.preview;
      if (!pv.canUpdateDraft || !pv.invoice || pv.draftAfter === null) continue;
      const r = await updateDraftToRecalculated({ invoiceId: pv.invoice.id, expectedSaved: pv.invoice.total, expectedNew: pv.draftAfter }).catch((e) => ({ ok: false as const, error: String(e?.message ?? e) }));
      if (r.ok) draftsUpdated += 1;
      else draftProblems.push((r as any).error);
    }
  }
  refresh(input.childId);
  const n = all.filter((d) => !d.same).length;
  if (draftProblems.length) {
    return { ok: false, error: `The time away is saved, but the draft invoice wasn't updated: ${draftProblems[0]} The draft still shows its old amount. Weekly fees lists it as changed, ready to review.` };
  }
  return { ok: true, saved: n, draftsUpdated, message: `${n === 1 ? "1 day" : `${n} days`} saved.${draftsUpdated ? ` Draft updated.` : ""} Nothing was sent.` };
}

/** The dates of a child's booked, open days between two dates (inclusive), for choosing a longer time away. */
export async function bookedDatesBetween(childId: string, from: string, to: string): Promise<{ ok: true; dates: string[] } | { ok: false; error: string }> {
  const me = await who();
  if (!me) return { ok: false, error: "Only a manager or admin login can record time away." };
  if (!UUID.test(childId) || !DATE.test(from) || !DATE.test(to) || to < from) return { ok: false, error: "Choose the first and last day they'll be away." };
  if (to > addDays(from, 55)) return { ok: false, error: "That's more than eight weeks. For longer, change their regular days or leaving date." };
  const child = await childRow(childId);
  if (!child) return { ok: false, error: "That child couldn't be found." };
  const dates: string[] = [];
  for (let w = mondayOfDateString(from); w <= to; w = addDays(w, 7)) {
    const fam = await loadFamilyWeek(child, w).catch(() => null);
    if (!fam) return { ok: false, error: UNAVAILABLE };
    const m = fam.members[0];
    for (const d of weekDays(m, calcWeek(m), fam.awayBy.get(childId) ?? [])) {
      if (d.date >= from && d.date <= to && (d.state === "booked" || d.state === "away")) dates.push(d.date);
    }
  }
  return { ok: true, dates };
}
