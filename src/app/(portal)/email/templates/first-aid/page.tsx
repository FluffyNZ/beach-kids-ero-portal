import Link from "next/link";
import { EmailShell } from "@/components/email/shell/email-shell";
import { BackLink } from "@/components/email/shell/back-link";
import { Chooser } from "@/components/email/templates/chooser";
import { FirstAidUnavailable } from "@/components/staff/first-aid/page-states";
import { firstAidState } from "@/lib/data/first-aid";
import { COURSE_LABEL } from "@/lib/first-aid/booking";
import { createClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/finance-format";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "First aid booking emails" };
export const dynamic = "force-dynamic";

// Email → Templates → First aid booking: choose an upcoming booking to open
// its email review, or start a new booking. Opening this never creates a
// booking or a calendar event.
export default async function FirstAidChooserPage() {
  const state = await firstAidState();
  if (state !== "ready") return <FirstAidUnavailable state={state} />;
  const db = createClient() as any;
  const today = nzTodayDateString();
  const { data: bookings } = await db.from("first_aid_bookings").select("id, provider, course_type, course_date, start_time, venue, status").eq("status", "active").gte("course_date", today).order("course_date");
  const ids = ((bookings ?? []) as any[]).map((b) => b.id);
  const { data: people } = ids.length ? await db.from("first_aid_booking_attendees").select("booking_id, staff_id, removed_at").in("booking_id", ids).is("removed_at", null) : { data: [] };
  const staffIds = Array.from(new Set(((people ?? []) as any[]).map((p) => p.staff_id)));
  const { data: staff } = staffIds.length ? await db.from("staff").select("id, full_name").in("id", staffIds) : { data: [] };
  const name = new Map(((staff ?? []) as any[]).map((s) => [s.id, String(s.full_name ?? "").trim()]));
  const rows = ((bookings ?? []) as any[]).map((b) => {
    const who = ((people ?? []) as any[]).filter((p) => p.booking_id === b.id).map((p) => name.get(p.staff_id) ?? "A staff member");
    return {
      id: b.id,
      title: `${fmtDate(String(b.course_date).slice(0, 10))} · ${b.provider} ${COURSE_LABEL[b.course_type as keyof typeof COURSE_LABEL]?.toLowerCase() ?? ""}`.trim(),
      detail: `${who.join(" and ") || "Nobody on it yet"} · ${b.venue}`,
      href: `/staff/first-aid/${b.id}/emails`,
    };
  });
  return (
    <EmailShell tab="templates" title="First aid booking" description="Choose a booking to review and send its emails, or start a new booking.">
      <BackLink href="/email/templates" label="Templates" />
      <Chooser
        rows={rows}
        label="Search bookings"
        empty="No upcoming first aid bookings."
        extra={
          <Link href="/staff/first-aid/new" className="btn-secondary min-h-[44px] md:min-h-0" data-first-aid-new>
            New booking
          </Link>
        }
      />
    </EmailShell>
  );
}
