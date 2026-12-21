import { calendarBookingFor } from "@/lib/data/first-aid-public";
import { calendarFile } from "@/lib/first-aid/booking";

// earlydesk.nz/first-aid/calendar/<link>.ics: the "Add to calendar" button in
// a staff member's first aid booking email. Opens signed out (from a phone's
// mail app). A link that's unknown, for someone taken off the booking, or for
// a cancelled booking gets a plain "no longer available" answer and nothing else.
export const dynamic = "force-dynamic";

const common = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: { token: string } }) {
  const token = String(params.token ?? "").replace(/\.ics$/i, "");
  const booking = await calendarBookingFor(token);
  if (!booking) {
    return new Response("This calendar link is no longer available. Please check with your centre.", {
      status: 404,
      headers: { ...common, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(calendarFile(booking), {
    status: 200,
    headers: { ...common, "Content-Type": "text/calendar; charset=utf-8; method=PUBLISH", "Content-Disposition": 'attachment; filename="first-aid-training.ics"' },
  });
}
