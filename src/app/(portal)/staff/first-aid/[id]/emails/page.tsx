import { FirstAidReview, type ReviewPerson } from "@/components/staff/first-aid/review";
import { FirstAidUnavailable } from "@/components/staff/first-aid/page-states";
import { CancelledBooking } from "@/components/staff/first-aid/cancelled";
import { firstAidState, getFirstAidBooking, getFirstAidEmails } from "@/lib/data/first-aid";
import { teacherAddressProblem } from "@/lib/data/pay-parity-email";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { emailLogoUrl } from "@/lib/email/template-email";
import { normalizeDesign } from "@/lib/email-design/model";
import { renderDesignEmail } from "@/lib/email-design/render";
import { COURSE_LABEL, firstNameOf, longDate, namesAnd, timeRange } from "@/lib/first-aid/booking";

export const metadata = { title: "Review first aid emails" };
export const dynamic = "force-dynamic";

/** Each person's email for a booking: review, edit, test and send. */
export default async function FirstAidEmailsPage({ params }: { params: { id: string } }) {
  const state = await firstAidState();
  if (state !== "ready") return <FirstAidUnavailable state={state} />;
  const booking = await getFirstAidBooking(params.id);
  if (!booking) return <FirstAidUnavailable state="missing" />;
  if (booking.status === "cancelled") return <CancelledBooking booking={booking} />;
  const [emails, testTo] = await Promise.all([getFirstAidEmails(booking.id), getAuthorisedTestAddresses().then((a) => a[0] ?? null).catch(() => null)]);
  const logoUrl = emailLogoUrl();
  const people: ReviewPerson[] = [];
  for (const a of booking.attendees) {
    const other = booking.attendees.find((x) => x.staffId !== a.staffId);
    const mine = emails.filter((e) => e.staffId === a.staffId);
    // This version's email (sent or not), else nothing yet (Prepare makes it).
    const e = mine.filter((x) => x.bookingVersion === booking.version).pop() ?? null;
    const problem = e && (e.status === "sent" || e.status === "sending") ? null : await teacherAddressProblem(a.staffId, null);
    people.push({
      staffId: a.staffId,
      name: a.name,
      firstName: firstNameOf(a.name),
      withLine: other ? `Attending with ${firstNameOf(other.name)}` : "On their own",
      emailId: e?.emailId ?? null,
      status: (e?.status as ReviewPerson["status"]) ?? "none",
      subject: e?.subject ?? "",
      html: e?.design ? renderDesignEmail(normalizeDesign(e.design), { subject: e.subject, previewText: e.previewText, logoUrl }) : "",
      problem,
      lastError: e?.status === "failed" ? e.errorMessage ?? null : null,
      sentAt: e?.sentAt ?? null,
    });
  }
  return (
    <FirstAidReview
      bookingId={booking.id}
      version={booking.version}
      fromStaffId={booking.attendees[0]?.staffId ?? null}
      testTo={testTo}
      summary={[
        { label: "Provider", value: booking.provider },
        { label: "Course", value: COURSE_LABEL[booking.course] },
        { label: "Date", value: longDate(booking.date) },
        { label: "Time", value: timeRange(booking.start, booking.end) },
        { label: "Venue", value: booking.venue },
        { label: "Staff", value: namesAnd(booking.attendees.map((a) => a.name)) },
      ]}
      people={people}
    />
  );
}
