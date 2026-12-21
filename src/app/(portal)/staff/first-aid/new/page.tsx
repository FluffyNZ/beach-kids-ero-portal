import { randomUUID } from "crypto";
import { FirstAidBookingForm } from "@/components/staff/first-aid/booking-form";
import { FirstAidUnavailable } from "@/components/staff/first-aid/page-states";
import { firstAidStaffOptions, firstAidState } from "@/lib/data/first-aid";
import { senderValues } from "@/lib/data/pay-parity-email";
import { emailLogoUrl } from "@/lib/email/template-email";
import { DEFAULT_PROVIDER } from "@/lib/first-aid/booking";

export const metadata = { title: "First aid booking" };
export const dynamic = "force-dynamic";

/** Staff → Qualifications → First aid → Book first aid. Starts with the staff member it was opened from. */
export default async function NewFirstAidBookingPage({ searchParams }: { searchParams: { staff?: string } }) {
  const state = await firstAidState();
  if (state !== "ready") return <FirstAidUnavailable state={state} />;
  const [staff, sender] = await Promise.all([firstAidStaffOptions(), senderValues()]);
  const from = staff.find((s) => s.id === searchParams.staff) ?? null;
  return (
    <FirstAidBookingForm
      id={randomUUID()}
      version={null}
      initial={{ provider: DEFAULT_PROVIDER, course: "recertification", date: "", start: "", end: "", venue: "", note: "", staffIds: from ? [from.id] : [] }}
      staff={staff}
      sender={sender}
      logoUrl={emailLogoUrl()}
      fromStaffId={from?.id ?? null}
    />
  );
}
