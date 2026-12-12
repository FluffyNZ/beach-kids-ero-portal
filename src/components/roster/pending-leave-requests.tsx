"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { setStaffLeaveStatus } from "@/lib/actions/calendar";
import { STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { leaveDatesLabel, weekdaysIn } from "@/lib/my/day";
import { formatTime, mondayOfDateString } from "@/lib/utils";
import type { StaffLeave } from "@/lib/types";

/** Leave requests waiting for a decision, whatever week they're in, with
 * Approve and Decline. Approving here is the same as approving it in the
 * list below — one record, and only approved leave affects the roster. */
export function PendingLeaveRequests({ requests }: { requests: StaffLeave[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (requests.length === 0) return null;

  function decide(id: string, status: "approved" | "declined") {
    setError(null);
    setBusyId(id);
    startTransition(async () => {
      const result = await setStaffLeaveStatus(id, status);
      setBusyId(null);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="pending-leave-title" className="card flex flex-col gap-3 border-status-attention/40 p-5">
      <div>
        <h2 id="pending-leave-title" className="font-display text-sm font-semibold text-charcoal">
          Leave requests waiting for a decision ({requests.length})
        </h2>
        <p className="mt-0.5 text-sm text-charcoal/70">Asked for by staff. Nothing changes on the roster until a request is approved.</p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}
      <ul className="flex flex-col divide-y divide-charcoal/10">
        {requests.map((l) => {
          const days = weekdaysIn(l.start_date, l.end_date);
          const dates = leaveDatesLabel(l.start_date, l.end_date);
          return (
            <li key={l.id} data-request={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm text-charcoal">
                <p className="font-medium">
                  <Link href={`/staff/${l.staff_id}`} className="hover:underline">
                    {l.staff_name}
                  </Link>
                  <span className="font-normal text-charcoal/70"> — {STAFF_LEAVE_TYPE_LABEL[l.leave_type]}</span>
                </p>
                <p className="text-charcoal/70">
                  {dates}
                  {l.start_time && l.end_time ? ` · ${formatTime(l.start_time)}–${formatTime(l.end_time)}` : ` · ${days} ${days === 1 ? "weekday" : "weekdays"}`}
                </p>
                {l.notes && <p className="mt-0.5 whitespace-pre-line text-charcoal/80">{l.notes}</p>}
                <Link href={`/roster?week=${mondayOfDateString(l.start_date)}`} className="mt-1 inline-block text-xs font-medium text-lilac-700 underline-offset-4 hover:underline">
                  See that week&apos;s roster
                </Link>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" className="btn-primary min-h-[44px]" disabled={pending} onClick={() => decide(l.id, "approved")} aria-label={`Approve ${l.staff_name}'s leave, ${dates}`}>
                  {busyId === l.id && pending ? "Saving…" : "Approve"}
                </button>
                <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => decide(l.id, "declined")} aria-label={`Decline ${l.staff_name}'s leave, ${dates}`}>
                  Decline
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
