import Link from "next/link";
import { getHealthSafetyOverview } from "@/lib/data/health-safety";
import { longDay } from "@/lib/health-safety/dates";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { NeedsAttention, TodayChecks, WeeklySignoffList } from "@/components/health-safety/today-checks";
import { SectionHeading, SetupNote } from "@/components/health-safety/hs-ui";

export const metadata = { title: "Health & Safety" };

export const dynamic = "force-dynamic";

export default async function HealthSafetyPage() {
  const o = await getHealthSafetyOverview();
  const hazardCount = o.attention.filter((a) => a.kind === "hazard").length;
  const followUpCount = o.attention.length - hazardCount;

  const registers: Array<{ href: string; label: string; description: string; count: string | null }> = [
    {
      href: "/records/hazards",
      label: "Daily checks",
      description: "Room checks by day and week, earlier checks and photo imports.",
      count: o.counts.roomCount ? `${o.counts.roomsSignedOffToday} of ${o.counts.roomCount} signed off today` : null,
    },
    {
      href: "/records/hazards/register",
      label: "Hazard register",
      description: "Every hazard found during a check and how it was followed up.",
      count: o.counts.openHazards === null ? null : `${o.counts.openHazards} open`,
    },
    {
      href: "/records/accidents-illness",
      label: "Accidents & illness",
      description: "Accident and illness forms. Details stay inside each record.",
      count: o.counts.accidents === null ? null : `${o.counts.accidents} record${o.counts.accidents === 1 ? "" : "s"}`,
    },
    {
      href: "/emergency-drills",
      label: "Emergency drills",
      description: "Fire, earthquake, tsunami and lockdown drills and their evaluations.",
      count: o.counts.drills === null ? null : `${o.counts.drills} drill${o.counts.drills === 1 ? "" : "s"}`,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7">
      <PageHeader title="Health & Safety" description={`Today is ${longDay(o.today)}. Start with each room's check, then anything that needs attention.`} />

      <section aria-labelledby="hs-today" className="flex flex-col gap-2.5">
        <SectionHeading id="hs-today" aside={<Link href="/records/hazards" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">All daily checks</Link>}>
          Today&apos;s room checks
        </SectionHeading>
        <TodayChecks rooms={o.rooms} today={o.today} />
      </section>

      <section aria-labelledby="hs-attention" className="flex flex-col gap-2.5">
        <SectionHeading
          id="hs-attention"
          aside={
            <span className="text-sm text-charcoal/70">
              {hazardCount} open hazard{hazardCount === 1 ? "" : "s"}
              {followUpCount ? ` · ${followUpCount} other follow-up${followUpCount === 1 ? "" : "s"}` : ""}
            </span>
          }
        >
          Needs attention
        </SectionHeading>
        <p className="-mt-1 text-sm text-charcoal/70">A room&apos;s check can be signed off while a hazard found during it is still open.</p>
        <NeedsAttention items={o.attention} today={o.today} />
      </section>

      <section aria-labelledby="hs-week" className="flex flex-col gap-2.5">
        <SectionHeading id="hs-week">Friday weekly sign-off</SectionHeading>
        <p className="-mt-1 text-sm text-charcoal/70">
          Signed once a week for each room. It&apos;s separate from the daily checks — signing one never signs the other.
        </p>
        {!o.schemaReady && <SetupNote>The weekly sign-off will be available once database update 0070 has been run.</SetupNote>}
        <WeeklySignoffList rooms={o.week.rooms} friday={o.week.friday} today={o.today} schemaReady={o.schemaReady} />
      </section>

      <section aria-labelledby="hs-registers" className="flex flex-col gap-2.5">
        <SectionHeading id="hs-registers">Registers</SectionHeading>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {registers.map((r) => (
            <li key={r.href}>
              <Link href={r.href} className="card flex h-full items-start gap-3 p-4 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-charcoal">{r.label}</span>
                  <span className="mt-0.5 block text-sm text-charcoal/70">{r.description}</span>
                  {r.count && <span className="mt-2 block text-sm font-medium text-charcoal">{r.count}</span>}
                </span>
                <ChevronRightIcon className="mt-1 h-4 w-4 shrink-0 text-charcoal/40" />
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-charcoal/70">
          Related:{" "}
          <Link href="/policies" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Policies
          </Link>{" "}
          ·{" "}
          <Link href="/checklist" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            ERO checklist
          </Link>
        </p>
      </section>
    </div>
  );
}
