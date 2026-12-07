"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { CategoryTag, timeRange } from "@/components/calendar/calendar-item-ui";
import { deleteCentreEvent, deleteStaffLeave, setStaffLeaveStatus } from "@/lib/actions/calendar";
import { createDraftFromIdea } from "@/lib/actions/marketing";
import { CATEGORY_LABEL } from "@/lib/calendar/categories";
import { longDate, shortDate } from "@/lib/calendar/dates";
import type { CalendarItem } from "@/lib/calendar/types";
import type { StaffLeaveStatus } from "@/lib/supabase/database.types";

/** Everything about one calendar item, where it comes from, and what can
 * be done with it. Only centre events and staff leave can be changed here;
 * everything else links back to the record that owns the date. */
export function EventDetail({
  item,
  todayNz,
  onClose,
  onEdit,
  onEditLeave,
  onAddClosure,
  onChanged,
}: {
  item: CalendarItem;
  todayNz: string;
  onClose: () => void;
  onEdit: (item: CalendarItem) => void;
  onEditLeave: (item: CalendarItem) => void;
  onAddClosure: (item: CalendarItem) => void;
  onChanged: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const year = todayNz.slice(0, 4);

  const when =
    item.endDate > item.startDate ? `${shortDate(item.startDate, year)} – ${shortDate(item.endDate, year)}` : longDate(item.startDate);

  async function run(key: string, fn: () => Promise<{ success: boolean; error?: string }>, message: string) {
    setBusy(key);
    setError(null);
    const res = await fn();
    setBusy(null);
    if (!res.success) {
      setError(res.error ?? "That didn't work. Try again.");
      return;
    }
    onChanged(message);
  }

  const leave = item.leave;
  const footer = (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-xl border border-status-action/30 bg-status-actionBg p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-charcoal">Delete “{item.title}”? This can&apos;t be undone.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={busy !== null}
              onClick={() =>
                run(
                  "delete",
                  () => (item.editable === "centre_event" ? deleteCentreEvent(item.centreEvent!.id) : deleteStaffLeave(leave!.id)),
                  `Deleted “${item.title}”.`
                )
              }
            >
              {busy === "delete" ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {item.editable === "centre_event" && (
              <button type="button" className="btn-primary" onClick={() => onEdit(item)}>
                Edit event
              </button>
            )}
            {item.editable === "staff_leave" && (
              <button type="button" className="btn-primary" onClick={() => onEditLeave(item)}>
                Edit leave
              </button>
            )}
            {item.sourceHref && (
              <Link href={item.sourceHref} className="btn-secondary">
                {item.sourceLinkLabel ?? "Open record"}
              </Link>
            )}
          </div>
          {item.editable && (
            <button type="button" className="btn-ghost text-charcoal/80" onClick={() => setConfirmDelete(true)}>
              {item.editable === "centre_event" ? "Delete event" : "Delete leave"}
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <Drawer open onRequestClose={onClose} title={item.title} description={CATEGORY_LABEL[item.category]} footer={footer}>
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-[7rem_1fr]">
          <dt className="font-medium text-charcoal">Category</dt>
          <dd>
            <CategoryTag category={item.category} className="text-sm" />
          </dd>
          <dt className="font-medium text-charcoal">When</dt>
          <dd className="text-charcoal">{when}</dd>
          <dt className="font-medium text-charcoal">Time</dt>
          <dd className="text-charcoal">{timeRange(item)}</dd>
          {item.location && (
            <>
              <dt className="font-medium text-charcoal">Location</dt>
              <dd className="break-words text-charcoal">{item.location}</dd>
            </>
          )}
          {item.detail && (
            <>
              <dt className="font-medium text-charcoal">Details</dt>
              <dd className="text-charcoal">{item.detail}</dd>
            </>
          )}
          {item.notes && (
            <>
              <dt className="font-medium text-charcoal">Notes</dt>
              <dd className="whitespace-pre-line break-words text-charcoal">{item.notes}</dd>
            </>
          )}
          <dt className="font-medium text-charcoal">Recorded in</dt>
          <dd className="text-charcoal/80">{item.source}</dd>
        </dl>

        {item.category === "public_holiday" && (
          <div className="rounded-xl bg-canvas p-3.5 text-sm text-charcoal/80">
            <p>Public holidays are shown for reference. They don&apos;t mean Beach Kids has confirmed it&apos;s closed.</p>
            <button type="button" className="btn-secondary mt-3" onClick={() => onAddClosure(item)}>
              Add a centre closure for this day
            </button>
          </div>
        )}

        {!item.editable && item.sourceHref && (
          <p className="text-sm text-charcoal/70">To change this date, edit it on its own record — the Calendar doesn&apos;t keep a separate copy.</p>
        )}

        {leave && (
          <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3.5">
            <p className="text-sm font-medium text-charcoal">Leave status: {leave.status === "requested" ? "Requested" : "Approved"}</p>
            <div className="flex flex-wrap gap-2">
              {leave.status === "requested" && (
                <>
                  <LeaveStatusButton label="Approve" status="approved" busy={busy} onClick={() => run("approved", () => setStaffLeaveStatus(leave.id, "approved"), "Leave approved.")} />
                  <LeaveStatusButton label="Decline" status="declined" busy={busy} onClick={() => run("declined", () => setStaffLeaveStatus(leave.id, "declined"), "Leave declined.")} />
                </>
              )}
              {leave.status === "approved" && (
                <LeaveStatusButton label="Cancel leave" status="cancelled" busy={busy} onClick={() => run("cancelled", () => setStaffLeaveStatus(leave.id, "cancelled"), "Leave cancelled.")} />
              )}
            </div>
            <p className="text-sm text-charcoal/70">
              Declined and cancelled leave stays on record in Roster → Leave but no longer shows on the Calendar.
            </p>
          </div>
        )}

        {item.marketingIdeaKey && (
          <div className="flex flex-col gap-2 rounded-xl border border-lilac-200 bg-lilac-50 p-3.5">
            <p className="text-sm text-charcoal">
              This event also appears in Marketing ideas. Starting a draft only creates a draft — nothing is posted until someone reviews and schedules it.
            </p>
            <button
              type="button"
              className="btn-secondary self-start"
              disabled={busy !== null}
              onClick={async () => {
                setBusy("draft");
                setError(null);
                const res = await createDraftFromIdea(item.marketingIdeaKey!);
                setBusy(null);
                if (res.ok) router.push(`/marketing/posts/${res.id}`);
                else setError(res.error);
              }}
            >
              {busy === "draft" ? "Starting…" : "Start a Marketing draft"}
            </button>
          </div>
        )}
      </div>
    </Drawer>
  );
}

function LeaveStatusButton({ label, status, busy, onClick }: { label: string; status: StaffLeaveStatus; busy: string | null; onClick: () => void }) {
  return (
    <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={onClick}>
      {busy === status ? "Saving…" : label}
    </button>
  );
}
