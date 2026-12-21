import { FirstAidCrumbs } from "./parts";
import { COURSE_LABEL, longDate, namesAnd, timeRange } from "@/lib/first-aid/booking";
import type { FirstAidBooking } from "@/lib/data/first-aid";

/** A cancelled booking: kept for the record, read only. */
export function CancelledBooking({ booking }: { booking: FirstAidBooking }) {
  return (
    <div className="mx-auto flex w-full max-w-[600px] flex-col gap-3" data-first-aid-cancelled>
      <FirstAidCrumbs staffId={booking.attendees[0]?.staffId ?? null} />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] text-charcoal sm:text-[34px]">First aid booking</h1>
      <section className="rounded-[20px] border border-[#E6E2EC] bg-white px-6 py-5 text-[15px] text-charcoal">
        <p className="font-semibold">This booking was cancelled.</p>
        <p className="mt-1 text-charcoal/70">
          {booking.provider} · {COURSE_LABEL[booking.course]} · {longDate(booking.date)}, {timeRange(booking.start, booking.end)} · {booking.venue}
          {booking.attendees.length ? ` · ${namesAnd(booking.attendees.map((a) => a.name))}` : ""}
        </p>
        <p className="mt-3 text-sm text-charcoal/60">It&apos;s off the Calendar and the staff profiles, and its calendar links no longer work. Certificates weren&apos;t changed.</p>
      </section>
    </div>
  );
}
