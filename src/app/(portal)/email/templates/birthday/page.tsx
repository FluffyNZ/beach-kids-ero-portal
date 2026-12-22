import { notFound } from "next/navigation";
import { EmailShell } from "@/components/email/shell/email-shell";
import { BackLink } from "@/components/email/shell/back-link";
import { Chooser } from "@/components/email/templates/chooser";
import { isManagementLogin } from "@/lib/data/profiles";
import { birthdayFacts } from "@/lib/data/email";
import { createClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/finance-format";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Child birthday email" };
export const dynamic = "force-dynamic";

// Email → Templates → Child birthday: choose a child (soonest birthday
// first). It opens the same birthday email Home's reminders do, with the
// child, their birthday and the centre's chosen birthday design.
export default async function ChildBirthdayChooserPage() {
  if (!(await isManagementLogin())) notFound();
  const today = nzTodayDateString();
  const { data: kids } = await (createClient() as any).from("children").select("id, full_name, preferred_name, date_of_birth, status").eq("status", "active").is("archived_at", null).not("date_of_birth", "is", null);
  const rows = ((kids ?? []) as any[])
    .map((k) => {
      const { occurrence, turningAge } = birthdayFacts(k.date_of_birth, today, null);
      if (!occurrence) return null;
      return {
        id: k.id,
        title: String(k.preferred_name || k.full_name),
        detail: `${fmtDate(occurrence)}${turningAge ? ` · turning ${turningAge}` : ""}`,
        href: `/email/compose?template=birthday_wishes&childId=${k.id}&reminderKind=birthday&reminderDate=${occurrence}`,
        at: occurrence,
      };
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map(({ at: _at, ...r }) => r);
  return (
    <EmailShell tab="templates" title="Child birthday" description="Choose a child. Soonest birthdays first.">
      <BackLink href="/email/templates" label="Templates" />
      <Chooser rows={rows} label="Search children" empty="No current children with a date of birth on file." />
    </EmailShell>
  );
}
