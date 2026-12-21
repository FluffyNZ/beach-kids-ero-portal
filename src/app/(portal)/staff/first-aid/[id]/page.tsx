import { FirstAidBookingForm } from "@/components/staff/first-aid/booking-form";
import { FirstAidUnavailable } from "@/components/staff/first-aid/page-states";
import { CancelledBooking } from "@/components/staff/first-aid/cancelled";
import { firstAidStaffOptions, firstAidState, getFirstAidBooking } from "@/lib/data/first-aid";
import { senderValues } from "@/lib/data/pay-parity-email";
import { emailLogoUrl } from "@/lib/email/template-email";

export const metadata = { title: "First aid booking" };
export const dynamic = "force-dynamic";

/** One booking (also where the Calendar's "Open booking" goes). */
export default async function FirstAidBookingPage({ params }: { params: { id: string } }) {
  const state = await firstAidState();
  if (state !== "ready") return <FirstAidUnavailable state={state} />;
  const [booking, staff, sender] = await Promise.all([getFirstAidBooking(params.id), firstAidStaffOptions(), senderValues()]);
  if (!booking) return <FirstAidUnavailable state="missing" />;
  if (booking.status === "cancelled") return <CancelledBooking booking={booking} />;
  // Someone on the booking who has since left stays visible in their picker.
  const options = [...staff, ...booking.attendees.filter((a) => !staff.some((s) => s.id === a.staffId)).map((a) => ({ id: a.staffId, name: a.name, firstName: a.name.split(/\s+/)[0] ?? "", email: a.email }))];
  return (
    <FirstAidBookingForm
      id={booking.id}
      version={booking.version}
      initial={{ provider: booking.provider, course: booking.course, date: booking.date, start: booking.start, end: booking.end, venue: booking.venue, note: booking.note, staffIds: booking.attendees.map((a) => a.staffId) }}
      staff={options}
      sender={sender}
      logoUrl={emailLogoUrl()}
      fromStaffId={booking.attendees[0]?.staffId ?? null}
    />
  );
}
