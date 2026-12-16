import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { getCurrentProfile } from "@/lib/data/profiles";
import { loadFeeInputs, type FeeInputs, type ChildFeeInputs } from "@/lib/data/fee-agreements";
import { readWeekAbsences, type AbsenceRecord } from "@/lib/data/absence-records";
import { openSessionHours, reducedHoursLabel } from "@/lib/centre-days";
import { calculateFee, DAYS, round2 } from "@/lib/fees/agreement";
import { addDays, nzTodayDateString } from "@/lib/utils";
import type { AbsenceCell, AbsenceWeek } from "@/lib/planned-absences";
import type { ChildMember } from "@/lib/types";

// All open booked days have the same share of a fixed fee. Use the billing
// calculator for each possible count so the preview includes rounding,
// prior no-charge days, discounts and overlapping weekly waivers.
function fixedReductions(input: ChildFeeInputs, cells: AbsenceCell[]) {
  const { agreement, booking, ctx } = input;
  const initial = calculateFee(agreement, booking, ctx, "week").feeTotal;
  if (initial === null) return null;
  const charges = { ...ctx.absenceCharges };
  const amounts = [0];
  for (const [index, cell] of cells.entries()) {
    if (cell.blocked || cell.existing) continue;
    charges[DAYS[index]] = "waive";
    const after = calculateFee(agreement, booking, { ...ctx, absenceCharges: charges }, "week").feeTotal;
    if (after === null) return null;
    amounts.push(round2(initial - after));
  }
  return amounts;
}

export function buildAbsenceWeek(
  children: ChildMember[], inputs: FeeInputs, records: AbsenceRecord[],
  invoicedFamilies: Set<string>, invoicedChildren: Set<string>, today: string
): AbsenceWeek {
  const { weekStart, centre } = inputs;
  const dates = DAYS.map((day, i) => {
    const info = centre[day];
    return {
      date: addDays(weekStart, i),
      closed: info?.state === "closed" ? info.reason || "Closed" : null,
      reduced: info?.state === "reduced" ? reducedHoursLabel(info) : null,
    };
  });
  const active = new Map<string, AbsenceRecord[]>();
  for (const record of records) {
    if (!record.cancelled) active.set(record.childId, [...active.get(record.childId) ?? [], record]);
  }
  const rows: AbsenceWeek["rows"] = [];
  for (const child of children) {
    const existing = active.get(child.id) ?? [];
    if (!existing.length && ((child.start_date && child.start_date > dates[4].date) ||
        (child.leaving_date && child.leaving_date < weekStart))) continue;
    const input = inputs.byChild.get(child.id)!;
    const { booking, ctx, agreement } = input;
    const invoiced = invoicedChildren.has(child.id) || (!!child.bill_payer_id && invoicedFamilies.has(child.bill_payer_id));
    const cells = dates.map(({ date, closed }, index): AbsenceCell => {
      const day = DAYS[index];
      const away = existing.find((r) => r.start <= date && r.end >= date);
      const session = booking?.times[day];
      const hours = session ? openSessionHours(centre[day], session.start, session.end) : 0;
      const locked = date < today ? "Past date" : invoiced ? "Invoice already exists for this week" :
        ctx.actualHours ? "Weekly hours already confirmed" : null;
      const blocked = locked ?? (away ? "Already away" : closed ? "Centre closed" :
        child.start_date && child.start_date > date ? "Not started" :
        child.leaving_date && child.leaving_date < date ? "Enrolment ended" :
        booking?.tbc ? "Booking to confirm" : !(hours > 0) ? "Not booked" : null);
      return {
        date, hours, blocked, canCancel: !locked && !!away && away.start === away.end,
        existing: away ? { id: away.id, charge: away.charge, reason: away.reason, note: away.note, start: away.start, end: away.end } : null,
      };
    });
    const fixed = agreement?.fee_type === "fixed";
    rows.push({
      childId: child.id, name: child.full_name, roomId: child.room_id, roomName: child.room_name,
      roomColor: child.room_color, fixed, fixedWaiverAmounts: fixed ? fixedReductions(input, cells) : null, cells,
    });
  }
  return { weekStart, today, dates, rows };
}

export async function loadAbsencePlanner(weekStart: string) {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin" || ("active" in profile && profile.active === false)) throw new Error("Admin required");
  const db = createClient();
  const children = await getChildrenList({ status: "active", photos: false }, db);
  const ids = children.map((child) => child.id);
  const absenceRead = readWeekAbsences(db, weekStart, ids, true);
  const [inputs, absences, invoices] = await Promise.all([
    loadFeeInputs(children, weekStart, db, absenceRead),
    absenceRead,
    db.from("invoices").select("id,bill_payer_id,invoice_line_items(child_id)").eq("week_start_date", weekStart).neq("status", "void"),
  ]);
  if (!absences.ok || !inputs.closuresComplete || !inputs.plannerDataComplete ||
      invoices.error || !invoices.data || invoices.data.length >= 1000) throw new Error("Incomplete absence data");
  const families = new Set<string>();
  const billed = new Set<string>();
  for (const invoice of invoices.data) {
    if (invoice.bill_payer_id) families.add(invoice.bill_payer_id);
    for (const line of invoice.invoice_line_items ?? []) if (line.child_id) billed.add(line.child_id);
  }
  const cancelledCounts = new Map<string, number>();
  for (const row of absences.records) {
    if (!row.cancelled || !row.charge) continue;
    const key = row.childId + ":" + row.start;
    cancelledCounts.set(key, (cancelledCounts.get(key) ?? 0) + 1);
  }
  const week = buildAbsenceWeek(children, inputs, absences.records, families, billed, nzTodayDateString());
  return { week, cancelledCounts };
}
