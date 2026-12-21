// A scheduled email is locked (Email redesign, stage 1). Until its schedule
// is cancelled, nothing may edit, delete, attach to, or send it through any
// of the ordinary draft paths: only Change time, Return to Drafts or Cancel
// schedule & edit (changeSchedule, migration 0153) can touch it.
//
// NOT_SCHEDULED is a PostgREST filter added to every write on a draft, so
// the rule holds at the moment of the change, even from a stale tab: the
// row must be a failed send (no longer waiting) or have no schedule.

export const NOT_SCHEDULED = "status.eq.failed,scheduled_for.is.null";

export const SCHEDULED_LOCKED = "This email is scheduled, so it can't be changed, sent or deleted from here. Open it and choose Cancel schedule & edit first.";

/** Waiting to send at a scheduled time (a draft with a time set). */
export function isScheduledRow(r: { status?: string | null; scheduled_for?: string | null; scheduledFor?: string | null }): boolean {
  return r.status === "draft" && Boolean(r.scheduled_for ?? r.scheduledFor);
}
