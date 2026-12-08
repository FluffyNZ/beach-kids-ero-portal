import Link from "next/link";
import { sessionLabel } from "@/lib/booking-times";
import type { ChildBookingToCheck } from "@/lib/data/booking-checks";

/** Lists booked sessions whose times can't be counted, with a link to fix
 * each one. Shown wherever booked children or hours are counted, so a
 * session like 8:30am–2:30am is never silently left out of one page. */
export function BookingTimesNotice({ items, context }: { items: ChildBookingToCheck[]; context: "roster" | "attendance" | "roll" | "sunblock" }) {
  if (items.length === 0) return null;
  const count = items.reduce((n, c) => n + c.sessions.length, 0);
  const effect =
    context === "sunblock"
      ? "Those days are left open on the chart so staff can still tick them."
      : "They aren't counted as booked here, on the Roster, in Attendance, in fee estimates or on the booked roll until the times are fixed.";
  return (
    <section role="status" aria-label="Booking times to check" className="rounded-2xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal print:hidden">
      <p className="font-semibold">
        {count} booked session{count === 1 ? "" : "s"} {count === 1 ? "has" : "have"} times to check
      </p>
      <p className="mt-0.5 text-charcoal/80">{effect}</p>
      <ul className="mt-2 flex flex-col gap-1">
        {items.map((c) => (
          <li key={c.childId} className="flex flex-wrap items-baseline gap-x-2">
            <Link href={`/children/${c.childId}?tab=bookings`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              {c.name}
            </Link>
            <span className="text-charcoal/80">
              {c.sessions
                .map((s) => `${s.dayShort} ${s.start && s.end ? sessionLabel(s.start, s.end) : s.start ? `${sessionLabel(s.start, null).split("–")[0]} – no finish` : "no start time"}`)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
