import { notFound } from "next/navigation";
import { getDailyCheck } from "@/lib/data/health-safety";
import { isIsoDate, isWeekday, longDay, nzToday } from "@/lib/health-safety/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Breadcrumb } from "@/components/health-safety/hs-ui";
import { DailyCheck } from "@/components/health-safety/daily-check";

export const metadata = { title: "Daily hazard check" };

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DailyRoomCheckPage({ params }: { params: { roomId: string; date: string } }) {
  if (!UUID.test(params.roomId) || !isIsoDate(params.date)) notFound();
  const today = nzToday();

  const crumbs = [{ href: "/records", label: "Health & Safety" }, { href: "/records/hazards", label: "Daily checks" }];

  if (!isWeekday(params.date) || params.date > today) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <Breadcrumb items={[...crumbs, { label: longDay(params.date, today) }]} />
        <PageHeader title="No check for this day" />
        <p className="card px-5 py-4 text-sm text-charcoal">
          {params.date > today ? "Checks can't be recorded for a future date." : "Room checks are recorded on weekdays only."}
        </p>
      </div>
    );
  }

  const data = await getDailyCheck(params.roomId, params.date);
  if (!data) notFound();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <Breadcrumb items={[...crumbs, { label: `${data.room.name} · ${longDay(data.date, today)}` }]} />
      <PageHeader title={`${data.room.name} room check`} description={params.date === today ? `Today, ${longDay(data.date, today)}` : longDay(data.date, today)} />
      <DailyCheck data={data} />
    </div>
  );
}
