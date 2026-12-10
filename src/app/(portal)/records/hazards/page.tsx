import Link from "next/link";
import { getHazardChecksList, getRoomsWithHazardTemplates, getHazardChecklistTemplatesByRoom } from "@/lib/data/hazard-checks";
import { getStaffList } from "@/lib/data/staff";
import { getTodayRoomChecks, healthSafetySchemaReady } from "@/lib/data/health-safety";
import { longDay, nzToday, shortDay } from "@/lib/health-safety/dates";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { BackfillCheckForm } from "@/components/hazards/backfill-check-form";
import { HazardPhotoBatchImportPanel } from "@/components/hazards/hazard-photo-batch-import-panel";
import { TodayChecks } from "@/components/health-safety/today-checks";
import { EarlierCheckPicker } from "@/components/health-safety/earlier-check-picker";
import { Breadcrumb, RoomBadge, SectionHeading, Tag } from "@/components/health-safety/hs-ui";
import type { HazardCheckSummary } from "@/lib/types";

export const metadata = { title: "Daily checks" };

export const dynamic = "force-dynamic";

export default async function DailyChecksPage() {
  const today = nzToday();
  const ready = await healthSafetySchemaReady();
  const [todayRooms, rooms, history, templatesByRoom, staff] = await Promise.all([
    getTodayRoomChecks(today, ready),
    getRoomsWithHazardTemplates(),
    getHazardChecksList(),
    getHazardChecklistTemplatesByRoom(),
    // Current and former staff — an old paper chart may be signed by someone who has since left.
    getStaffList(),
  ]);

  const byRoom = new Map<string, HazardCheckSummary[]>();
  history.forEach((c) => byRoom.set(c.room_id, [...(byRoom.get(c.room_id) ?? []), c]));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7">
      <Breadcrumb items={[{ href: "/records", label: "Health & Safety" }, { label: "Daily checks" }]} />
      <PageHeader
        title="Daily checks"
        description={`Each room's walk-through for ${longDay(today)}, earlier days, and each room's history.`}
        actions={
          <Link href="/records/hazards/register" className="btn-secondary">
            Hazard register
          </Link>
        }
      />

      <section aria-labelledby="dc-today" className="flex flex-col gap-2.5">
        <SectionHeading id="dc-today">Today&apos;s room checks</SectionHeading>
        <TodayChecks rooms={todayRooms} today={today} />
      </section>

      <section aria-labelledby="dc-earlier" className="flex flex-col gap-2.5">
        <SectionHeading id="dc-earlier">Record or view an earlier day</SectionHeading>
        <EarlierCheckPicker rooms={rooms.map((r) => ({ id: r.id, name: r.name, color: r.color }))} today={today} />
      </section>

      <section aria-labelledby="dc-history" className="flex flex-col gap-2.5">
        <SectionHeading id="dc-history">History by room</SectionHeading>
        <ul className="card divide-y divide-charcoal/10 overflow-hidden">
          {rooms.map((room) => {
            const checks = byRoom.get(room.id) ?? [];
            const latest = checks[0] ?? null;
            const open = checks.reduce((n, c) => n + c.openHazardCount, 0);
            return (
              <li key={room.id}>
                <Link href={`/records/hazards/rooms/${room.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 sm:px-5">
                  <RoomBadge name={room.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-charcoal">{room.name}</span>
                    <span className="block text-sm text-charcoal/70">
                      {checks.length} week{checks.length === 1 ? "" : "s"} on record
                      {latest ? ` · latest week of ${shortDay(latest.week_start_date, today)}: ${latest.daysSignedOff} of ${latest.totalWeekdays} days signed off` : ""}
                    </span>
                    {open > 0 && (
                      <span className="mt-1 flex">
                        <Tag tone="action">
                          {open} open hazard{open === 1 ? "" : "s"}
                        </Tag>
                      </span>
                    )}
                  </span>
                  <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <details id="import" className="card scroll-mt-24 p-4 sm:p-5">
        <summary className="cursor-pointer text-base font-semibold text-charcoal">Import from photos or add a past week</summary>
        <p className="mt-2 text-sm text-charcoal/70">
          For signed paper checklists from earlier days. Each one is saved against the week it&apos;s for — today&apos;s room checks stay at the top of this page. Nothing is saved until you review it.
        </p>
        <div className="mt-4 flex flex-col gap-5">
          <HazardPhotoBatchImportPanel rooms={rooms} templatesByRoom={templatesByRoom} staff={staff} />
          <BackfillCheckForm rooms={rooms} today={today} />
        </div>
      </details>
    </div>
  );
}
