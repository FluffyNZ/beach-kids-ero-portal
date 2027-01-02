"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, formatShortDate, formatDateTime } from "@/lib/utils";
import { rosterHref } from "@/lib/roster-links";
import { duplicateRosterWeek, approveRosterWeek, revertRosterWeekToDraft } from "@/lib/actions/roster";
import { PrintButton } from "@/components/audit-pack/print-button";
import { ShareRosterButton } from "@/components/roster/share-roster";
import type { RosterWeekStatus } from "@/lib/supabase/database.types";

/** The Roster header bar: Draft/Approved status, week navigation, Copy
 * previous week, Print and Approve roster — the brief's required controls,
 * all above the grid so they're visible on both screen and the print
 * layout (print:hidden hides the editing controls only, not the status/
 * date heading — see the print:hidden/print:block split below). */
export function RosterWeekNav({
  weekStartDate,
  thisWeek,
  roomId,
  rooms,
  weekId,
  hasWeekData,
  status,
  approvedByName,
  approvedAt,
  needsReview,
  lastModifiedAt,
  duplicateFromWeekId,
  duplicateFromLabel,
}: {
  weekStartDate: string;
  /** Monday of the current NZ week, worked out on the server. */
  thisWeek: string;
  /** Selected room, or null for All rooms. */
  roomId: string | null;
  rooms: { id: string; name: string }[];
  weekId: string | null;
  hasWeekData: boolean;
  status: RosterWeekStatus | null;
  approvedByName: string | null;
  approvedAt: string | null;
  needsReview: boolean;
  lastModifiedAt: string | null;
  duplicateFromWeekId: string | null;
  duplicateFromLabel: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Week and room both live in the URL, so refresh and Back/Forward always
  // show the same room and week as the heading and the grid.
  function goToWeek(date: string) {
    router.push(rosterHref("/roster", date, roomId));
  }

  function goToRoom(id: string) {
    router.push(rosterHref("/roster", weekStartDate, id || null));
  }

  function handleDuplicate() {
    if (!duplicateFromWeekId) return;
    startTransition(async () => {
      await duplicateRosterWeek(duplicateFromWeekId, weekStartDate);
      router.refresh();
    });
  }

  function handleApprove() {
    if (!weekId) return;
    startTransition(async () => {
      await approveRosterWeek(weekId);
      router.refresh();
    });
  }

  function handleRevert() {
    if (!weekId) return;
    startTransition(async () => {
      await revertRosterWeekToDraft(weekId);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => goToWeek(addDays(weekStartDate, -7))} className="btn-ghost px-2.5">
            ← Prev week
          </button>
          <span className="px-2 text-sm font-semibold text-charcoal">
            {formatShortDate(weekStartDate)} – {formatShortDate(addDays(weekStartDate, 4))}
          </span>
          <button type="button" onClick={() => goToWeek(addDays(weekStartDate, 7))} className="btn-ghost px-2.5">
            Next week →
          </button>
          <button type="button" onClick={() => goToWeek(thisWeek)} className="btn-ghost px-2.5 text-xs">
            This week
          </button>
          <label className="ml-1 flex items-center gap-2 text-sm text-charcoal">
            Room
            <select value={roomId ?? ""} onChange={(e) => goToRoom(e.target.value)} className="input w-auto py-1.5">
              <option value="">All rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasWeekData && duplicateFromWeekId && (
            <button type="button" onClick={handleDuplicate} disabled={pending} className="btn-secondary">
              {pending
                ? "Copying…"
                : `Copy previous week${duplicateFromLabel ? ` (${formatShortDate(duplicateFromLabel)})` : ""}`}
            </button>
          )}
          <PrintButton />
          <ShareRosterButton />
          {hasWeekData && status === "draft" && (
            <button type="button" onClick={handleApprove} disabled={pending} className="btn-primary">
              {pending ? "Approving…" : "✓ Approve roster"}
            </button>
          )}
          {hasWeekData && status === "approved" && (
            <button type="button" onClick={handleRevert} disabled={pending} className="btn-ghost text-xs">
              Revert to draft
            </button>
          )}
        </div>
      </div>

      {hasWeekData && status === "approved" && needsReview && (
        <div className="card border-l-4 border-l-status-attention px-4 py-2.5 text-sm text-charcoal/70 print:hidden">
          This week was approved, then changed{lastModifiedAt ? ` (last on ${formatDateTime(lastModifiedAt)})` : ""} —
          worth a quick re-check before relying on it as final.
        </div>
      )}

      {hasWeekData && status === "approved" && approvedByName && approvedAt && (
        <p className="hidden px-1 text-xs text-charcoal/40 print:block">
          Approved by {approvedByName} on {formatDateTime(approvedAt)}
        </p>
      )}
    </div>
  );
}
