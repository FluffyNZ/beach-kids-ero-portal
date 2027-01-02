import { EmailShell } from "@/components/email/shell/email-shell";
import { MonthHome } from "@/components/staff-update/month-home";
import { NotReady } from "@/components/staff-update/parts";
import { getStaffUpdateHome } from "@/lib/staff-update/data";
import { addMonth, firstOfMonth } from "@/lib/staff-update/words";

export const metadata = { title: "Staff Update" };
export const dynamic = "force-dynamic";

export default async function StaffUpdatePage({ searchParams }: { searchParams: { month?: string } }) {
  const r = await getStaffUpdateHome();
  let month = /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.month ?? "") ? `${searchParams.month}-01` : null;
  if (!month && r.kind === "ok") {
    // Open on what needs attention: a draft or scheduled update, then a review that's still running, then the month to prepare.
    const live = r.data.editions.filter((e) => e.kind === "monthly"), now = firstOfMonth(r.data.today);
    month = (live.filter((e) => e.status !== "published" && e.month >= now).sort((a, b) => a.month.localeCompare(b.month))[0] ?? live.find((e) => e.status === "published" && (e.month === now || e.counts.due + e.counts.upcoming + e.counts.questions > 0)))?.month ?? (Number(r.data.today.slice(8)) >= 20 ? addMonth(now) : now);
  }
  return (
    <EmailShell tab="staff-update" description="One warm, short email to your team in the first week of each month.">
      {r.kind === "ok" ? <MonthHome data={r.data} month={month!} /> : <NotReady kind={r.kind} />}
    </EmailShell>
  );
}
