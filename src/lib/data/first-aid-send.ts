import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getFirstAidBooking } from "@/lib/data/first-aid";
import { teacherAddressProblem } from "@/lib/data/pay-parity-email";

/** Whether a first aid booking email can still go: the booking is active and
 * unchanged since the email was prepared, the person is still on it, and the
 * address is still only theirs. Checked by the booking's own send and again
 * by sendEmail, whichever screen it's sent from. */
export async function firstAidSendProblem(emailId: string): Promise<string | null> {
  const db = createClient() as any;
  const { data: link } = await db.from("first_aid_booking_emails").select("booking_id, staff_id, booking_version").eq("email_id", emailId).maybeSingle();
  if (!link) return "This email isn't linked to a first aid booking any more.";
  const booking = await getFirstAidBooking(link.booking_id);
  if (!booking || booking.status !== "active") return "This booking has been cancelled.";
  if (booking.version !== link.booking_version) return "The booking changed after this email was prepared. Prepare the emails again.";
  if (!booking.attendees.some((a) => a.staffId === link.staff_id)) return "This person isn't on the booking any more.";
  return await teacherAddressProblem(link.staff_id, null);
}
