"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createStaffLeave } from "@/lib/actions/calendar";
import { formatShortDate } from "@/lib/utils";
import type { LeaveOverHoliday } from "@/lib/data/public-holiday-leave";

/** Leave & availability: annual or sick leave that spans a public holiday.
 * By law that day isn't annual or sick leave; it's a statutory holiday if
 * it's a day they'd otherwise work. Recording it adds a one-day Statutory
 * Holiday Taken; the leave booking itself isn't changed, and the stat day
 * takes priority that day so it's never counted twice. */
export function LeaveOverHolidays({ items }: { items: LeaveOverHoliday[] }) {
  if (!items.length) return null;
  return (
    <section className="card flex flex-col gap-3 p-4 text-sm" aria-labelledby="leave-holidays-title" data-leave-over-holidays>
      <div>
        <h2 id="leave-holidays-title" className="font-display text-lg font-semibold text-charcoal">
          Leave over public holidays
        </h2>
        <p className="text-charcoal/70">
          These public holidays fall inside annual or sick leave. If it&apos;s a day the person would otherwise work, it&apos;s a paid statutory holiday, not a day of
          annual or sick leave. Recording it keeps the leave booking as it is; for that day only, the statutory holiday counts instead.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-charcoal/10">
        {items.map((i) => (
          <OverlapRow key={`${i.leaveId}-${i.date}`} item={i} />
        ))}
      </ul>
    </section>
  );
}

function OverlapRow({ item }: { item: LeaveOverHoliday }) {
  const router = useRouter();
  const [hours, setHours] = useState(item.hours === null ? "" : String(item.hours));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const save = (confirmed: boolean) => {
    setError(null);
    startT(async () => {
      const fd = new FormData();
      fd.set("staff_id", item.staffId);
      fd.set("leave_type", "stat_taken");
      fd.set("status", "approved");
      fd.set("start_date", item.date);
      fd.set("end_date", item.date);
      fd.set("paid_hours", hours);
      fd.set("notes", "");
      if (confirmed) fd.set("confirm_shift", "1");
      const r = await createStaffLeave(fd);
      if (!r.success) return r.confirmShift ? setConfirm(r.error) : setError(r.error);
      router.refresh();
    });
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-2.5" data-overlap={`${item.name} ${item.date}`}>
      <span className="min-w-0">
        <span className="block font-medium text-charcoal">
          {item.name} · {item.holidayName}, {formatShortDate(item.date)}
        </span>
        <span className="text-xs text-charcoal/70">
          Inside {item.leaveType} leave {formatShortDate(item.leaveStart)}–{formatShortDate(item.leaveEnd)}. {item.basis}
        </span>
        {error && (
          <span className="mt-1 block text-xs font-medium text-status-action" role="alert">
            {error}
          </span>
        )}
        {confirm && (
          <span className="mt-1 block text-xs text-charcoal">
            {confirm}{" "}
            <button type="button" className="font-semibold underline" onClick={() => save(true)}>
              Save anyway
            </button>
          </span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <label className="sr-only" htmlFor={`ov-${item.leaveId}-${item.date}`}>
          Paid hours
        </label>
        <input
          id={`ov-${item.leaveId}-${item.date}`}
          type="number"
          inputMode="decimal"
          min="0.25"
          max="24"
          step="0.25"
          className="input w-20 py-1"
          value={hours}
          placeholder="Hours"
          onChange={(e) => setHours(e.target.value)}
          data-overlap-hours
        />
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={pending || !(Number(hours) > 0)} onClick={() => save(false)} data-overlap-record>
          {pending ? "Saving…" : "Record as Statutory Holiday Taken"}
        </button>
      </span>
    </li>
  );
}
