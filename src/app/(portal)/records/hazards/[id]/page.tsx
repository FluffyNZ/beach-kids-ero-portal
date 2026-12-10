import Link from "next/link";
import { notFound } from "next/navigation";
import { getHazardCheckById } from "@/lib/data/hazard-checks";
import { getStaffList } from "@/lib/data/staff";
import { getWeeklyChart } from "@/lib/data/health-safety";
import { longDay, shortDay, timeLabel, weekdayShort } from "@/lib/health-safety/dates";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { HazardCheckForm } from "@/components/hazards/hazard-check-form";
import { HazardDailySignoffs } from "@/components/hazards/hazard-daily-signoffs";
import { HazardEvidencePhoto } from "@/components/hazards/hazard-evidence-photo";
import { Breadcrumb, DayStatePill, SectionHeading } from "@/components/health-safety/hs-ui";
import { HazardList } from "@/components/health-safety/hazard-list";
import { WeekSignoff } from "@/components/health-safety/week-signoff";
import { WeekBeingViewed } from "@/components/health-safety/week-being-viewed";

export const metadata = { title: "Weekly hazard chart" };

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function WeeklyChartPage({ params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) notFound();
  const [week, check, staff] = await Promise.all([getWeeklyChart(params.id), getHazardCheckById(params.id), getStaffList()]);
  if (!week || !check) notFound();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Breadcrumb
        items={[
          { href: "/records", label: "Health & Safety" },
          { href: "/records/hazards", label: "Daily checks" },
          { href: `/records/hazards/rooms/${week.room.id}`, label: week.room.name },
          { label: `Week of ${shortDay(week.weekStart, week.today)}` },
        ]}
      />
      <div className="flex flex-col gap-2">
        <PageHeader title={`${week.room.name} — week of ${shortDay(week.weekStart, week.today)}`} description={`Monday to Friday, ${shortDay(week.weekStart, week.today)} – ${shortDay(week.friday, week.today)}`} />
        <WeekBeingViewed date={week.weekStart} today={week.today} />
      </div>

      <section aria-labelledby="days" className="flex flex-col gap-2.5">
        <SectionHeading id="days">Daily checks</SectionHeading>
        <ul aria-label="Days" className="card divide-y divide-charcoal/10 overflow-hidden">
          {week.days.map((d) => (
            <li key={d.date} id={`day-${d.date}`}>
              <Link href={d.href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 sm:px-5">
                <span className="w-24 shrink-0 text-sm font-semibold text-charcoal">{weekdayShort(d.date)}</span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <DayStatePill state={d.state} />
                  {d.staffName && (
                    <span className="text-sm text-charcoal/70">
                      {d.staffName}
                      {d.completedTime ? ` · ${timeLabel(d.completedTime)}` : ""}
                    </span>
                  )}
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section id="week-signoff" aria-labelledby="week-signoff-h" className="card scroll-mt-24 p-4 sm:p-5">
        <h2 id="week-signoff-h" className="mb-2 text-base font-semibold text-charcoal">
          Friday weekly sign-off
        </h2>
        <WeekSignoff data={week} />
      </section>

      <section aria-labelledby="week-hazards" className="card p-4 sm:p-5">
        <h2 id="week-hazards" className="mb-3 text-base font-semibold text-charcoal">
          Hazards this week
        </h2>
        <HazardList hazards={week.hazards} today={week.today} schemaReady={week.schemaReady} emptyText="No hazards were recorded this week." />
        <p className="mt-3 text-sm text-charcoal/70">To record a new hazard, open the day it was found.</p>
      </section>

      <details id="paper" className="card group scroll-mt-24 p-4 sm:p-5">
        <summary className="cursor-pointer text-base font-semibold text-charcoal">Paper chart, photo and weekly ticks</summary>
        <p className="mt-2 text-sm text-charcoal/70">
          For filling in the week from the signed paper chart ({longDay(week.weekStart, week.today)} onwards). Ticks here are kept once for the whole week.
        </p>
        <div className="mt-4 flex flex-col gap-6">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-charcoal">Photo of the signed paper chart</h3>
            <HazardEvidencePhoto checkId={check.id} photoUrl={check.evidencePhotoUrl} />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-charcoal">Weekly ticks and notes</h3>
            <HazardCheckForm check={check} />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-charcoal">Daily sign-off columns</h3>
            <HazardDailySignoffs signoffs={check.dailySignoffs} staff={staff} />
          </div>
        </div>
      </details>
    </div>
  );
}
