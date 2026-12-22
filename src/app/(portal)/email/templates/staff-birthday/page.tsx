import { notFound } from "next/navigation";
import { EmailShell } from "@/components/email/shell/email-shell";
import { BackLink } from "@/components/email/shell/back-link";
import { Chooser } from "@/components/email/templates/chooser";
import { isManagementLogin } from "@/lib/data/profiles";
import { birthdayFacts } from "@/lib/data/email";
import { createClient } from "@/lib/supabase/server";
import { STAFF_BIRTHDAY_TEMPLATE_KEY } from "@/lib/email-design/presets";
import { fmtDate } from "@/lib/finance-format";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Staff birthday email" };
export const dynamic = "force-dynamic";

// Email → Templates → Staff birthday: choose a staff member (soonest
// birthday first). It opens the staff birthday design for them, as Home does.
export default async function StaffBirthdayChooserPage() {
  if (!(await isManagementLogin())) notFound();
  const today = nzTodayDateString();
  const { data: staff } = await (createClient() as any).from("staff").select("id, full_name, date_of_birth, email, status").eq("status", "active").not("date_of_birth", "is", null);
  const rows = ((staff ?? []) as any[])
    .map((s) => {
      const { occurrence } = birthdayFacts(s.date_of_birth, today, null);
      if (!occurrence) return null;
      return {
        id: s.id,
        title: String(s.full_name ?? "").trim(),
        detail: `${fmtDate(occurrence)}${s.email ? "" : " · no email address on file"}`,
        href: `/email/design?template=${STAFF_BIRTHDAY_TEMPLATE_KEY}&staffId=${s.id}&reminderKind=birthday&reminderDate=${occurrence}`,
        at: occurrence,
      };
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map(({ at: _at, ...r }) => r);
  return (
    <EmailShell tab="templates" title="Staff birthday" description="Choose a staff member. Soonest birthdays first.">
      <BackLink href="/email/templates" label="Templates" />
      <Chooser rows={rows} label="Search staff" empty="No current staff with a date of birth on file." />
    </EmailShell>
  );
}
