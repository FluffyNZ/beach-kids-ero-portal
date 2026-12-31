"use server";

// Change regular days (p213, 0163): a child's booked days from a chosen
// Monday. "Away this Friday" is an absence and never comes here; this is
// "dropping Fridays from next week".
//
//   * From a later Monday: saved as a scheduled change. Nothing about the
//     current week, its roll, its fee or its invoice moves.
//   * From this week: saved straight to the booking, exactly as before.
// Either way the change is previewed first (the first week's fee for the
// child and the family, the signed 20 Hours ECE allocation, time away and
// invoices already in the weeks it covers) and saved only if nothing moved
// since. Nothing is issued or emailed from here.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";
import { loadFamilyWeek } from "@/lib/data/child-week";
import { readPendingBookingChanges } from "@/lib/data/booking-changes";
import { calcWeek, familyTotal, moneyOf, stamp } from "@/lib/children/child-week";
import { allocationFitProblems, DAYS, hoursOf, type BookingVersion, type Day } from "@/lib/fees/agreement";
import { validateBookingFields } from "@/lib/booking-times";
import { updateChildEnrolledSchedule } from "@/lib/actions/children";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export type DayTimes = Record<Day, { start: string | null; end: string | null }>;

export type RegularDaysPreview =
  | {
      ok: true;
      from: string;
      /** From this week: saved straight to the booking (the roll changes now). */
      immediate: boolean;
      /** 0163 isn't in place, so a later Monday can't be saved yet. */
      needsUpdate: boolean;
      same: boolean;
      hoursBefore: number;
      hoursAfter: number;
      children: Array<{ id: string; name: string; before: number | null; after: number | null; self: boolean }>;
      familyBefore: number | null;
      familyAfter: number | null;
      /** The signed 20 Hours ECE allocation against the new days. */
      ece: { status: "fits" | "review" | "none"; total: number; problems: string[] };
      /** Single days of time away that land on a day no longer booked. */
      clashes: Array<{ date: string; id: string }>;
      /** Invoices already made for weeks the change covers. */
      invoices: Array<{ id: string; number: string; weekStart: string; issued: boolean; total: number }>;
      pendingId: string | null;
      stamp: string;
    }
  | { ok: false; error: string };

export type RegularDaysResult = { ok: true; message: string; from: string } | { ok: false; error: string; stale?: boolean };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (name: string) => name.trim().split(/\s+/)[0];

async function manager() {
  const profile = await getCurrentProfile();
  if (!profile || !isManagementRole(profile.role) || ("active" in profile && (profile as any).active === false)) return null;
  return profile;
}

const fields = (t: DayTimes) => Object.fromEntries(DAYS.flatMap((d) => [[`${d}_start`, t[d]?.start || null], [`${d}_end`, t[d]?.end || null]])) as Record<string, string | null>;
const sameTimes = (a: DayTimes | null | undefined, b: DayTimes) => DAYS.every((d) => (a?.[d]?.start ?? null) === (b[d]?.start ?? null) && (a?.[d]?.end ?? null) === (b[d]?.end ?? null));
const norm = (t: DayTimes): DayTimes => Object.fromEntries(DAYS.map((d) => [d, { start: t?.[d]?.start ? String(t[d].start).slice(0, 5) : null, end: t?.[d]?.end ? String(t[d].end).slice(0, 5) : null }])) as DayTimes;

async function work(childId: string, fromRaw: string, timesRaw: DayTimes) {
  const me = await manager();
  if (!me) return { error: "Only a manager or admin login can change booked days." } as const;
  if (!UUID.test(childId) || !DATE.test(fromRaw) || !timesRaw) return { error: "Choose the Monday the change starts." } as const;
  const from = mondayOfDateString(fromRaw);
  const thisWeek = mondayOfDateString(nzTodayDateString());
  if (from < thisWeek) return { error: "Choose this week or a later Monday. To correct an earlier week, use the correction form on Bookings." } as const;
  if (from > addDays(thisWeek, 371)) return { error: "That's more than a year away." } as const;
  const times = norm(timesRaw);
  const problem = validateBookingFields(fields(times) as any);
  if (problem) return { error: problem } as const;
  const supabase = createClient();
  const { data: child } = await (supabase.from("children") as any).select("id, full_name, preferred_name, bill_payer_id, start_date, leaving_date, status").eq("id", childId).maybeSingle();
  if (!child) return { error: "That child couldn't be found." } as const;
  if (child.leaving_date && child.leaving_date < from) return { error: "That Monday is after their leaving date." } as const;
  const fam = await loadFamilyWeek(child, from).catch(() => null);
  if (!fam || !fam.absences.ok) return { error: "Bookings and fees couldn't be checked just now, so nothing was changed. Refresh and try again." } as const;
  const member = fam.members[0];
  const current = member.booking;
  const next: BookingVersion = { id: null, effective_from: from, created_at: new Date().toISOString(), times, tbc: false };
  const before = calcWeek(member);
  const after = calcWeek(member, member.ctx, next);
  const sibs = fam.members.slice(1).map((m) => moneyOf(m, calcWeek(m), m.ctx.winzWeekly));
  const b = moneyOf(member, before, member.ctx.winzWeekly);
  const a = moneyOf(member, after, member.ctx.winzWeekly);
  const eceProblems = member.agreement ? allocationFitProblems(member.agreement, next) : [];
  const eceTotal = member.agreement?.ece_status === "confirmed_allocation" ? DAYS.reduce((n, d) => n + (member.agreement!.here[d] ?? 0), 0) : 0;
  const dropped = new Set(DAYS.filter((d) => current?.times[d].start && current?.times[d].end && !(times[d].start && times[d].end)));
  const { data: awayRows, error: awayError } = await (supabase.from("child_time_away") as any).select("id, start_date, end_date, cancelled_at").eq("child_id", childId).gte("end_date", from);
  if (awayError) return { error: "Time away couldn't be checked just now, so nothing was changed." } as const;
  const clashes = ((awayRows ?? []) as any[])
    .filter((r) => !r.cancelled_at && String(r.start_date).slice(0, 10) === String(r.end_date).slice(0, 10))
    .map((r) => ({ id: r.id as string, date: String(r.start_date).slice(0, 10) }))
    .filter((r) => r.date >= from && dropped.has(DAYS[(new Date(`${r.date}T00:00:00Z`).getUTCDay() + 6) % 7] as Day))
    .sort((x, y) => x.date.localeCompare(y.date));
  let invoices: Array<{ id: string; number: string; weekStart: string; issued: boolean; total: number }> = [];
  if (child.bill_payer_id) {
    const { data: inv, error: invError } = await (supabase.from("invoices") as any).select("id, invoice_number, week_start_date, status, total_due").eq("bill_payer_id", child.bill_payer_id).gte("week_start_date", from).neq("status", "void");
    if (invError) return { error: "Invoices couldn't be checked just now, so nothing was changed." } as const;
    invoices = ((inv ?? []) as any[]).map((i) => ({ id: i.id, number: i.invoice_number, weekStart: String(i.week_start_date).slice(0, 10), issued: i.status !== "draft", total: Number(i.total_due) })).sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  }
  const pending = await readPendingBookingChanges(supabase as any, [childId]);
  const pendingRow = pending.rows.find((r) => r.effective_from === from) ?? null;
  const immediate = from <= thisWeek;
  const preview: Extract<RegularDaysPreview, { ok: true }> = {
    ok: true,
    from,
    immediate,
    needsUpdate: !immediate && !pending.ready,
    same: sameTimes(current?.times as DayTimes | undefined, times) && !current?.tbc,
    hoursBefore: DAYS.reduce((n, d) => n + hoursOf(current?.times[d].start ?? null, current?.times[d].end ?? null), 0),
    hoursAfter: DAYS.reduce((n, d) => n + hoursOf(times[d].start, times[d].end), 0),
    children: [{ id: member.id, name: member.name, before: b.share, after: a.share, self: true }, ...sibs.map((s) => ({ id: s.id, name: s.name, before: s.share, after: s.share, self: false }))],
    familyBefore: familyTotal([b.share, ...sibs.map((s) => s.share)]),
    familyAfter: familyTotal([a.share, ...sibs.map((s) => s.share)]),
    ece: { status: member.agreement?.ece_status !== "confirmed_allocation" ? "none" : eceProblems.length ? "review" : "fits", total: eceTotal, problems: eceProblems },
    clashes,
    invoices,
    pendingId: pendingRow?.id ?? null,
    stamp: stamp([from, current?.id ?? "", JSON.stringify(current?.times ?? null), member.agreement?.id ?? "", b.share, clashes.map((c) => c.id).join(","), invoices.map((i) => `${i.id}:${i.issued}:${i.total}`).join(","), pendingRow?.id ?? "", JSON.stringify(times)]),
  };
  return { me, child, preview, times, from, supabase, name: first(child.preferred_name || child.full_name) } as const;
}

/** What changing the regular days from this Monday would do. Changes nothing. */
export async function previewRegularDays(input: { childId: string; from: string; times: DayTimes }): Promise<RegularDaysPreview> {
  const w = await work(input.childId, input.from, input.times);
  if ("error" in w) return { ok: false, error: w.error as string };
  return w.preview;
}

function refresh(childId: string) {
  for (const path of [`/children/${childId}`, "/children", "/children/hours", "/children/sunblock", "/dashboard", "/finances/fees", "/calendar"]) revalidatePath(path);
  revalidatePath("/roster", "layout");
}

export async function saveRegularDays(input: { childId: string; from: string; times: DayTimes; stamp: string; requestKey: string }): Promise<RegularDaysResult> {
  const w = await work(input.childId, input.from, input.times);
  if ("error" in w) return { ok: false, error: w.error as string };
  const p = w.preview;
  if (p.stamp !== input.stamp) return { ok: false, stale: true, error: "Something changed since this was worked out, so nothing was saved. Check the new figures and save again." };
  if (p.same && !p.pendingId) return { ok: false, error: "Those are already their booked days from that week." };
  if (p.clashes.length) return { ok: false, error: `Time away is already recorded on a day this change removes (${p.clashes.map((c) => c.date).join(", ")}). Review that day first.` };
  if (p.immediate) {
    const r = await updateChildEnrolledSchedule(input.childId, fields(w.times) as any, w.from);
    if (r.error) return { ok: false, error: r.error };
    refresh(input.childId);
    return { ok: true, from: w.from, message: `${w.name}'s booked days are changed from this week. Nothing was sent.` };
  }
  if (p.needsUpdate) return { ok: false, error: "Saving a change for a later week needs the 0163 database update. Nothing was changed." };
  if (!UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  const { error } = await (w.supabase as any).rpc("booking_change_schedule", { p_child: input.childId, p_from: w.from, p_times: fields(w.times), p_request: input.requestKey });
  if (error) {
    const m = String(error.message ?? "");
    if (/booking_change_not_future/.test(m)) return { ok: false, stale: true, error: "That week has now started. Check the figures and save again." };
    if (/booking_change_after_leaving/.test(m)) return { ok: false, error: "That Monday is after their leaving date." };
    if (/not_allowed/.test(m)) return { ok: false, error: "Only a manager or admin login can change booked days." };
    if (/booking_change_schedule|schema cache|does not exist|PGRST202|42883/i.test(`${error.code ?? ""} ${m}`)) return { ok: false, error: "Saving a change for a later week needs the 0163 database update. Nothing was changed." };
    return { ok: false, error: "The change couldn't be saved. Nothing was changed. Refresh and try again." };
  }
  refresh(input.childId);
  return { ok: true, from: w.from, message: `${w.name}'s booked days change from that Monday. Earlier weeks stay as they are. Nothing was sent.` };
}

/** Cancels a change that hasn't started yet. The current booking is untouched. */
export async function cancelRegularDaysChange(input: { childId: string; changeId: string }): Promise<RegularDaysResult> {
  const me = await manager();
  if (!me) return { ok: false, error: "Only a manager or admin login can change booked days." };
  const id = input.changeId.replace(/^change:/, "");
  if (!UUID.test(input.childId) || !UUID.test(id)) return { ok: false, error: "Refresh the page and try again." };
  const supabase = createClient();
  const { data: row } = await (supabase.from("child_booking_changes") as any).select("id, child_id, effective_from").eq("id", id).maybeSingle();
  if (!row || row.child_id !== input.childId) return { ok: false, error: "That change couldn't be found. Refresh the page." };
  const { error } = await (supabase as any).rpc("booking_change_cancel", { p_id: id });
  if (error) return { ok: false, error: /booking_change_started/.test(String(error.message)) ? "That change has already started. Change the booked days instead." : "The change couldn't be cancelled. Refresh and try again." };
  refresh(input.childId);
  return { ok: true, from: String(row.effective_from).slice(0, 10), message: "The scheduled change is cancelled. Their booked days stay as they are." };
}
