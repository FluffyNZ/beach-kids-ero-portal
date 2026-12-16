import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { PlannedAbsences } from "@/components/attendance/planned-absences";
import { AttendanceTabs } from "@/components/attendance/attendance-tabs";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { loadAbsencePlanner } from "@/lib/data/planned-absences";
import { isValidDate } from "@/lib/calendar/dates";
import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Planned absences · Attendance" };

export default async function AbsencePage({ searchParams }: { searchParams: { week?: string; room?: string } }) {
  if (!(await isAuthorisedManagement())) redirect("/children/hours");
  const week = mondayOfDateString(isValidDate(searchParams.week) ? searchParams.week : nzTodayDateString());
  const room = searchParams.room ?? "";
  const planner = await loadAbsencePlanner(week).catch(() => null);
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHeader title="Attendance" description="Record days away without changing regular bookings or confirming hours in advance." />
      {planner ? <PlannedAbsences week={planner.week} initialRoom={room} /> : (
        <>
          <AttendanceTabs week={week} room={room} planned />
          <p role="alert" className="rounded-xl bg-status-actionBg p-4 text-sm">Couldn’t check bookings, closures, invoices and absences. Reload this page to try again.</p>
        </>
      )}
    </div>
  );
}
