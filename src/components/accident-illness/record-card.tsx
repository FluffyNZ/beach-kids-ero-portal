import Link from "next/link";
import { ChildAvatar } from "@/components/children/child-avatar";
import { StatusPill } from "@/components/ui/status-pill";
import { ChevronRightIcon } from "@/components/icons";
import { formatShortDate, formatTime } from "@/lib/utils";
import type { AccidentIllnessRecord, ChildMember } from "@/lib/types";

/** One row in the records list: who, when, who recorded it and what still
 * needs doing. What happened stays in the record itself — the list doesn't
 * repeat injury or illness details. */
export function RecordCard({ record, child }: { record: AccidentIllnessRecord; child?: ChildMember }) {
  const needsFollowUp = record.further_first_aid_required === true;

  return (
    <Link
      href={`/records/accidents-illness/${record.id}`}
      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
    >
      <ChildAvatar
        fullName={record.child_name}
        roomColor={child?.room_color ?? null}
        photoUrl={child?.photo_url ?? null}
        size="md"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-charcoal">{record.child_name}</span>
        <span className="mt-0.5 block text-sm text-charcoal/70">
          {formatShortDate(record.incident_date)}
          {record.incident_time ? ` · ${formatTime(record.incident_time)}` : ""}
          {record.staff_name ? ` · ${record.staff_name}` : ""}
        </span>
        {(needsFollowUp || !record.evidence_id || !record.parent_signed) && (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {!record.parent_signed && (
              <StatusPill tone="action">
                <span data-needs-signature>Parent signature needed</span>
              </StatusPill>
            )}
            {needsFollowUp && <StatusPill tone="attention">Further first aid required</StatusPill>}
            {!record.evidence_id && <StatusPill tone="neutral">No signed photo yet</StatusPill>}
          </span>
        )}
      </span>
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
    </Link>
  );
}
