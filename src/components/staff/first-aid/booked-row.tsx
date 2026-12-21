import Link from "next/link";
import { COURSE_LABEL, firstNameOf, longDate, timeRange } from "@/lib/first-aid/booking";
import type { FirstAidBooking } from "@/lib/data/first-aid";

/** "Booked" line in a profile's First aid card. A booking never changes the certificate or expiry shown above it. */
export function FirstAidBookedRow({ booking, staffId }: { booking: FirstAidBooking; staffId: string }) {
  const other = booking.attendees.find((a) => a.staffId !== staffId);
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-t border-charcoal/10 px-5 py-3.5 text-[0.95rem] sm:px-6" data-first-aid-booked={booking.id}>
      <span className="min-w-0">
        <span className="block text-charcoal">
          <span className="text-charcoal/70">Booked: </span>
          {COURSE_LABEL[booking.course]} with {booking.provider}
        </span>
        <span className="block text-sm text-charcoal/70">
          {longDate(booking.date)}, {timeRange(booking.start, booking.end)}
          {other ? ` · with ${firstNameOf(other.name)}` : ""}
        </span>
      </span>
      <Link href={`/staff/first-aid/${booking.id}`} className="text-sm font-medium text-lilac-700 hover:underline">Open booking</Link>
    </div>
  );
}
