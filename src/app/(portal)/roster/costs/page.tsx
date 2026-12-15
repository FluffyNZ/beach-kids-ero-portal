import Link from "next/link";
import { addDays, formatShortDate } from "@/lib/utils";
import { nzThisWeek, rosterHref, weekFromParam } from "@/lib/roster-links";
import { RosterNav } from "@/components/roster/roster-nav";
import { canSeeStaffCosts, getStaffCostWeek } from "@/lib/data/staff-costs";
import { DayBreakdown, StaffBreakdown, WeekLists, WeekTable, CostSummary, type CostsHref } from "@/components/roster/staff-costs-views";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { LockIcon } from "@/components/icons";
import { weekdayName } from "@/lib/staff-costs";

export const metadata = { title: "Staff costs" };

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Roster → Staff costs: estimated base wages for the roster on screen
 * (rostered paid hours and paid leave × each person's profile pay rate).
 * Admin logins only. Smartly calculates the final pay. */
export default async function RosterCostsPage({ searchParams }: { searchParams: { week?: string; room?: string; day?: string; staff?: string; view?: string } }) {
  const thisWeek = nzThisWeek();
  const weekStart = weekFromParam(searchParams.week, thisWeek);
  const room = searchParams.room || null;
  const allowed = await canSeeStaffCosts();

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">Roster</h1>
      <p className="mt-1 text-sm text-charcoal/60">Estimated wages for the roster, including paid leave. Smartly calculates final pay.</p>
    </div>
  );

  if (!allowed) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        {header}
        <RosterNav weekStartDate={weekStart} roomId={room} />
        <p className="card px-5 py-4 text-sm text-charcoal" data-costs-restricted>
          Staff costs are only for admin logins (the logins that can see pay rates).
        </p>
      </div>
    );
  }

  const data = (await getStaffCostWeek(weekStart))!;
  const { week } = data;
  const day = searchParams.day && DATE_RE.test(searchParams.day) && week.dates.includes(searchParams.day) ? searchParams.day : null;
  const person = searchParams.staff ? week.people.find((p) => p.id === searchParams.staff) ?? null : null;
  const view = searchParams.view === "staff" ? "staff" : "day";

  const href: CostsHref = (p) => {
    const params = new URLSearchParams();
    params.set("week", p.week ?? weekStart);
    if (room) params.set("room", room);
    const d = p.day === undefined ? null : p.day;
    const s = p.staff === undefined ? null : p.staff;
    if (d) params.set("day", d);
    if (s) params.set("staff", s);
    const v = p.view === undefined ? (d || s ? null : view) : p.view;
    if (v && v !== "day") params.set("view", v);
    return `/roster/costs?${params.toString()}`;
  };
  const weekLabel = `${formatShortDate(weekStart)} – ${formatShortDate(addDays(weekStart, 4))} ${weekStart.slice(0, 4)}`;
  const status = data.roster.hasShifts ? data.roster.status : null;
  // Day view: arrows step a weekday (into the next or previous week).
  const stepDay = (d: string, by: number) => {
    let x = addDays(d, by);
    while ([0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay())) x = addDays(x, by);
    return x;
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="hidden print:block">
        <h1 className="text-xl font-bold text-charcoal">Staff costs</h1>
        <p className="mt-2 text-sm text-charcoal">Staff costs aren&apos;t printed. Open Roster → Staff costs in Earlydesk to see them.</p>
      </div>
      <div className="flex flex-col gap-6 print:hidden" data-costs-page>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">Roster</h1>
              {status && <span className={`badge ${status === "approved" ? "bg-lilac-100 text-lilac-700" : "bg-sand-200 text-charcoal/60"}`}>{status === "approved" ? "Approved" : "Draft"}</span>}
            </div>
            <p className="mt-1 text-sm text-charcoal/60">Estimated wages for the roster, including paid leave. Smartly calculates final pay.</p>
          </div>
          <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900" data-rate-basis title="Earlydesk doesn't keep a history of pay rates, so every date is costed at the rate on each person's profile today.">
            Using current rates · NZD
          </span>
        </div>

        <RosterNav weekStartDate={weekStart} roomId={room} costs />

        {status === "approved" && data.roster.needsReview && (
          <div className="card border-l-4 border-l-status-attention px-4 py-2.5 text-sm text-charcoal/70" data-changed-after-approval>
            This week was approved, then changed. These costs are for the roster as it is now.
          </div>
        )}
        {weekStart < thisWeek && (
          <p className="text-xs text-charcoal/60" data-past-week>
            A past week: costed at today&apos;s pay rates, which may not be the rates paid at the time. Smartly has the actual pay.
          </p>
        )}

        {person || day ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav className="flex min-w-0 flex-wrap items-center gap-2 text-sm" aria-label="Breadcrumb">
              <Link href={href({ day: null, staff: null })} className="font-medium text-lilac-700 hover:underline" data-whole-week>
                ← Whole week
              </Link>
              <span className="text-charcoal/30" aria-hidden="true">›</span>
              {person ? (
                <span className="flex items-center gap-2 text-lg font-semibold text-charcoal">
                  <StaffAvatar fullName={person.name} size="row" decorative />
                  <span className="break-words">{person.name}</span>
                </span>
              ) : (
                <span className="text-lg font-semibold text-charcoal">
                  {weekdayName(day!)} {formatShortDate(day!)}
                </span>
              )}
            </nav>
            <div className="flex items-center gap-2">
              <span className="text-sm text-charcoal/60">{weekLabel}</span>
              {person ? (
                <>
                  <Link href={href({ week: addDays(weekStart, -7), staff: person.id })} className="btn-secondary px-2.5" aria-label="Previous week">
                    ‹
                  </Link>
                  <Link href={href({ week: addDays(weekStart, 7), staff: person.id })} className="btn-secondary px-2.5" aria-label="Next week">
                    ›
                  </Link>
                </>
              ) : (
                <>
                  <Link href={href({ week: weekFromParam(stepDay(day!, -1)), day: stepDay(day!, -1) })} className="btn-secondary px-2.5" aria-label="Previous day">
                    ‹
                  </Link>
                  <Link href={href({ week: weekFromParam(stepDay(day!, 1)), day: stepDay(day!, 1) })} className="btn-secondary px-2.5" aria-label="Next day">
                    ›
                  </Link>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Link href={href({ week: addDays(weekStart, -7) })} className="btn-secondary px-2.5" aria-label="Previous week" data-prev-week>
                ‹
              </Link>
              <span className="px-1 text-base font-semibold text-charcoal md:text-lg" data-week-label>
                {weekLabel}
              </span>
              <Link href={href({ week: addDays(weekStart, 7) })} className="btn-secondary px-2.5" aria-label="Next week" data-next-week>
                ›
              </Link>
              {weekStart !== thisWeek && (
                <Link href={href({ week: thisWeek })} className="btn-secondary">
                  This week
                </Link>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1 text-sm text-charcoal/60 sm:flex">
                <LockIcon className="h-3.5 w-3.5" /> Management only
              </span>
              <Link href={rosterHref("/roster", weekStart, room)} className="btn-secondary" data-view-on-roster>
                View on roster
              </Link>
            </div>
          </div>
        )}

        {searchParams.staff && !person && (
          <p className="card px-5 py-4 text-sm text-charcoal/70">That person has nothing rostered or recorded this week.</p>
        )}

        {person ? (
          <StaffBreakdown person={person} href={href} />
        ) : day ? (
          <DayBreakdown week={week} date={day} href={href} />
        ) : (
          <>
            <CostSummary
              title="Estimated weekly wages"
              totalCents={week.totals.cents}
              subtitle="Rostered hours + paid leave"
              shiftCents={week.totals.shiftCents}
              shiftUnits={week.totals.shiftUnits}
              leaveCents={week.totals.leaveCents}
              leaveBy={week.totals.leaveByKind}
              units={week.totals.units}
              countLabel={`${week.totals.staffCount} staff`}
              incomplete={week.totals.incomplete}
            />
            {week.totals.incomplete && (
              <p role="status" className="card border-status-attention/40 px-5 py-3 text-sm text-charcoal" data-incomplete-note>
                {week.totals.incompletePeople === 1 ? "1 person has" : `${week.totals.incompletePeople} people have`} hours that couldn&apos;t be costed (marked *). The totals are a known subtotal until that&apos;s sorted.
              </p>
            )}
            <div className="hidden md:block">
              <WeekTable week={week} href={href} />
            </div>
            <div className="md:hidden">
              <WeekLists week={week} href={href} view={view} />
            </div>
          </>
        )}

        <div className="flex flex-col gap-2 text-xs text-charcoal/60">
          <p>
            Based on rostered hours after unpaid breaks (one 30-minute break when someone&apos;s day is over 5 hours), plus paid leave at each person&apos;s base hourly
            rate. Rates are the pay rate on each staff profile. Not included: employer KiwiSaver and ACC, allowances, public holiday premiums, overtime and other payroll
            adjustments. Smartly calculates the final pay.
          </p>
          <p>
            <Link href={rosterHref("/roster", weekStart, room)} className="font-medium text-lilac-700 hover:underline">
              View in Weekly roster
            </Link>
            {" · "}
            <Link href={rosterHref("/roster/hours", weekStart, room)} className="font-medium text-lilac-700 hover:underline">
              Hours &amp; pay
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
