import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { addDays, formatShortDate, mondayOfDateString } from "@/lib/utils";
import { relativeDayLabel, type CentreEventsState, type ComingUpItem, type ComingUpKind } from "@/lib/data/home-dashboard";
import type { PpComingUpItem } from "@/lib/pay-parity/home";

const dayFormat = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

/** "Today", "Tomorrow", otherwise e.g. "Friday 20 Nov". */
function dayHeading(date: string, today: string): string {
  const rel = relativeDayLabel(date, today);
  if (rel === "Today" || rel === "Tomorrow") return rel;
  const [y, m, d] = date.split("-").map(Number);
  return dayFormat.format(new Date(Date.UTC(y, m - 1, d))).replace(",", "");
}

const KIND_LABEL: Record<ComingUpKind, string> = {
  centre_event: "Centre event",
  child_birthday: "Birthday",
  staff_birthday: "Staff birthday",
  starting: "Starting",
  leaving: "Leaving",
  child_away: "Time away",
  rooms_combined: "Combined rooms",
  staff_leave: "Staff leave",
  public_holiday: "Public holiday",
  milestone: "Birthday",
  settling_visit: "Settling visit",
};

const KIND_DOT: Record<ComingUpKind, string> = {
  centre_event: "bg-charcoal",
  child_birthday: "bg-lilac-400",
  staff_birthday: "bg-lilac-400",
  starting: "bg-status-ready",
  leaving: "bg-status-attention",
  child_away: "bg-cyan-600",
  rooms_combined: "bg-violet-500",
  staff_leave: "bg-charcoal/40",
  public_holiday: "bg-lilac-600",
  milestone: "bg-lilac-400",
  settling_visit: "bg-emerald-500",
};

/** "This week", "Next week" or "The week after" (a 14-day window can reach a third week). */
function weekHeading(date: string, today: string): string {
  const weeks = Math.round((Date.parse(`${mondayOfDateString(date)}T00:00:00Z`) - Date.parse(`${mondayOfDateString(today)}T00:00:00Z`)) / (7 * 24 * 60 * 60 * 1000));
  return weeks <= 0 ? "This week" : weeks === 1 ? "Next week" : "The week after";
}

/** The next two weeks in two groups — this week, next week — and by day
 * within each: centre events (from the same records as the Calendar),
 * birthdays (with what changes at 2, 3 and 5), new starters, children
 * leaving, approved staff leave and public holidays. Only days with
 * something on are listed. Whether centre events loaded is always said
 * underneath, so "none" is never confused with "couldn't load". */
/** Pay parity (stage 4): teachers nearing their next step. Admin logins
 * only (the page passes nothing for anyone else). Like a birthday row: the
 * same dot, text and links, with Prepare email and View hours. */
function PayParityRows({ items }: { items: PpComingUpItem[] }) {
  return (
    <section data-coming-pay-parity aria-label="Pay parity" className="border-t border-charcoal/10">
      <h3 className="flex items-center gap-2 px-5 pb-2 pt-3 text-sm font-semibold text-charcoal">
        Pay parity <span className="rounded-full bg-lilac-50 px-2 py-0.5 text-[11px] font-medium text-lilac-700">Admin only</span>
      </h3>
      <ul className="divide-y divide-charcoal/[0.06] border-t border-charcoal/10">
        {items.map((item) => (
          <li key={item.key} data-coming-up="pay_parity" data-pp-state={item.state} className="flex gap-3 px-5 py-3">
            <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.state === "check" ? "bg-status-attention" : "bg-lilac-600"}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-charcoal [overflow-wrap:anywhere]">{item.title}</p>
              <p className="text-sm text-charcoal/70">Pay parity · {item.detail}</p>
              {item.note && (
                <p className="text-sm text-charcoal" data-pp-note>
                  {item.note}
                </p>
              )}
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {item.primary && (
                  <Link href={item.primary.href} className={LINK} data-pp-primary>
                    {item.primary.label}
                  </Link>
                )}
                <Link href={item.secondary.href} className={LINK} data-pp-secondary>
                  {item.secondary.label}
                </Link>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const LINK = "inline-block rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700";

export function ComingUp({ items, today, centreEvents, payParity = [], certificates }: { items: ComingUpItem[]; today: string; centreEvents: CentreEventsState; payParity?: PpComingUpItem[]; certificates?: React.ReactNode }) {
  const weeks: { label: string; days: { date: string; items: ComingUpItem[] }[] }[] = [];
  for (const item of items) {
    const label = weekHeading(item.date, today);
    let week = weeks[weeks.length - 1];
    if (!week || week.label !== label) {
      week = { label, days: [] };
      weeks.push(week);
    }
    const lastDay = week.days[week.days.length - 1];
    if (lastDay && lastDay.date === item.date) lastDay.items.push(item);
    else week.days.push({ date: item.date, items: [item] });
  }

  return (
    <Panel
      id="coming-up"
      title="Coming up"
      description={`Calendar: next 14 days, to ${formatShortDate(addDays(today, 14))}`}
      action={{ label: "View calendar", href: "/calendar" }}
    >
      {certificates}
      {payParity.length > 0 && <PayParityRows items={payParity} />}
      {weeks.length === 0 ? (
        <EmptyState
          title="No calendar events in the next two weeks"
          description="Centre events, birthdays, starters, leavers, staff leave and public holidays will show here."
          className="border-t border-charcoal/10"
        />
      ) : (
        <div className="border-t border-charcoal/10">
          {weeks.map((week) => (
            <section key={week.label} data-coming-week={week.label} aria-label={week.label} className="border-t border-charcoal/10 first:border-t-0">
              <h3 className="px-5 pb-2 pt-3 text-sm font-semibold text-charcoal">{week.label}</h3>
              <ol>
                {week.days.map((group) => (
                  <li key={group.date} className="border-t border-charcoal/10">
                    <h4 className="bg-canvas px-5 py-2 text-xs font-semibold uppercase tracking-wide text-charcoal/70">
                      <time dateTime={group.date}>{dayHeading(group.date, today)}</time>
                    </h4>
                    <ul className="divide-y divide-charcoal/[0.06]">
                      {group.items.map((item) => (
                        <li key={item.key} data-coming-up={item.kind} className="flex gap-3 px-5 py-3">
                          <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${KIND_DOT[item.kind]}`} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-charcoal">{item.title}</p>
                            <p className="text-sm text-charcoal/70">
                              {item.label ?? KIND_LABEL[item.kind]}
                              {item.endDate && item.endDate !== item.date && <> · until {formatShortDate(item.endDate)}</>}
                              {item.detail && <> · {item.detail}</>}
                            </p>
                            {item.note && (
                              <p className="text-sm text-charcoal" data-milestone-note>
                                {item.note}
                              </p>
                            )}
                            {item.action && (
                              <Link
                                href={item.action.href}
                                className="mt-1 inline-block rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
                              >
                                {item.action.label}
                              </Link>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      {centreEvents === "none" && (
        <p data-centre-events="none" className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
          No upcoming centre events.
        </p>
      )}
      {centreEvents === "error" && (
        <p data-centre-events="error" role="alert" className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Centre events couldn&apos;t be loaded. Refresh the page to try again, or check the Calendar.
        </p>
      )}
    </Panel>
  );
}
