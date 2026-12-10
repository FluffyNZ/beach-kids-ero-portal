import { CalendarView, type CalendarLinks } from "@/components/calendar/calendar-view";
import { getCalendarItems, getCalendarNotes } from "@/lib/data/calendar";
import { getStaffList } from "@/lib/data/staff";
import { FILTER_GROUPS, type FilterGroup } from "@/lib/calendar/categories";
import { AGENDA_DAYS, isValidDate, monthGrid, monthTitle, rangeTitle } from "@/lib/calendar/dates";
import { todayIso } from "@/lib/marketing/timezone";
import { addDays, addMonths } from "@/lib/utils";

export const metadata = { title: "Calendar" };

export const dynamic = "force-dynamic";

type Search = { view?: string; date?: string; month?: string; hide?: string; open?: string; add?: string };

/** The Calendar. Everything is in New Zealand time: "today" comes from
 * Pacific/Auckland, and dates are NZ calendar dates. `?month=YYYY-MM` (the
 * old address) still works. */
export default async function CalendarPage({ searchParams }: { searchParams: Search }) {
  const today = todayIso();
  const view: "month" | "agenda" = searchParams.view === "agenda" ? "agenda" : "month";
  const anchor = isValidDate(searchParams.date)
    ? searchParams.date
    : searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month)
      ? `${searchParams.month}-01`
      : today;
  const hidden = (searchParams.hide ?? "").split(",").filter((h): h is FilterGroup => FILTER_GROUPS.some((g) => g.key === h));

  const monthKey = anchor.slice(0, 7);
  const grid = monthGrid(monthKey);
  const rangeStart = view === "month" ? grid.start : anchor;
  const rangeEnd = view === "month" ? grid.end : addDays(anchor, AGENDA_DAYS);

  // Notes are loaded here only, so they stay out of everything else that
  // reads calendar dates (Home, Marketing, notifications).
  const [baseItems, notes, staff] = await Promise.all([
    getCalendarItems(rangeStart, rangeEnd, today),
    getCalendarNotes(rangeStart, rangeEnd),
    getStaffList({ status: "active" }),
  ]);
  const items = [...baseItems, ...notes.items];

  const href = (p: { view?: "month" | "agenda"; date?: string; hide?: FilterGroup[] }) => {
    const q = new URLSearchParams();
    const v = p.view ?? view;
    if (v !== "month") q.set("view", v);
    const d = p.date ?? anchor;
    if (d !== today) q.set("date", d);
    const h = p.hide ?? hidden;
    if (h.length) q.set("hide", h.join(","));
    const s = q.toString();
    return `/calendar${s ? `?${s}` : ""}`;
  };
  const links: CalendarLinks = {
    prev: href({ date: view === "month" ? addMonths(`${monthKey}-01`, -1) : addDays(anchor, -AGENDA_DAYS) }),
    next: href({ date: view === "month" ? addMonths(`${monthKey}-01`, 1) : addDays(anchor, AGENDA_DAYS) }),
    today: href({ date: today }),
    month: href({ view: "month" }),
    agenda: href({ view: "agenda", date: view === "month" && monthKey === today.slice(0, 7) ? today : anchor }),
    showAll: href({ hide: [] }),
    toggle: Object.fromEntries(
      FILTER_GROUPS.map((g) => [g.key, href({ hide: hidden.includes(g.key) ? hidden.filter((h) => h !== g.key) : [...hidden, g.key] })])
    ) as Record<FilterGroup, string>,
  };

  const heading = view === "month" ? monthTitle(monthKey) : rangeTitle(anchor, addDays(anchor, AGENDA_DAYS - 1));
  const defaultAddDate = view === "month" && monthKey !== today.slice(0, 7) ? `${monthKey}-01` : anchor < today ? today : anchor;

  return (
    <CalendarView
      key={`${view}-${anchor}`}
      view={view}
      todayNz={today}
      heading={heading}
      periodLabel={view === "month" ? monthTitle(monthKey) : heading}
      rangeStart={rangeStart}
      rangeEnd={rangeEnd}
      month={view === "month" ? { gridStart: grid.start, gridEnd: grid.end, monthStart: grid.monthStart, monthEnd: grid.monthEnd } : null}
      items={items}
      hidden={hidden}
      links={links}
      staffOptions={staff.map((s) => ({ id: s.id, full_name: s.full_name }))}
      initialOpenKey={searchParams.open ?? null}
      initialAdd={searchParams.add === "event"}
      defaultAddDate={defaultAddDate}
      notesAvailable={notes.available}
      notesLoadFailed={notes.loadFailed}
    />
  );
}
