import { CalendarView, type CalendarLinks } from "@/components/calendar/calendar-view";
import { getCalendarItems, getCalendarNotes } from "@/lib/data/calendar";
import { getStaffList } from "@/lib/data/staff";
import { staffWorkAnniversaries } from "@/lib/calendar/work-anniversaries";
import { FILTER_GROUPS, type FilterGroup } from "@/lib/calendar/categories";
import { AGENDA_DAYS, isValidDate, monthGrid, monthTitle, rangeTitle } from "@/lib/calendar/dates";
import { todayIso } from "@/lib/marketing/timezone";
import { addDays, addMonths } from "@/lib/utils";
import { getSettlingVisitsBetween, type DayVisit } from "@/lib/data/settling";
import { STATUS_LABEL } from "@/lib/settling/plan";
import type { CalendarItem } from "@/lib/calendar/types";
import { getFirstAidCalendarItems } from "@/lib/data/first-aid";

/** A settling visit on the Calendar: read-only here; it's changed in the child's Settling-in Plan. */
function settlingItem(v: DayVisit): CalendarItem {
  return {
    key: `settling:${v.id}`, category: "settling_visit", title: `${v.childName}: settling visit`,
    startDate: v.date, endDate: v.date, allDay: !v.start, startTime: v.start, endTime: v.end, location: v.roomName,
    notes: [v.parentNote ? `For the family: ${v.parentNote}` : null, v.teacherNote ? `For teachers: ${v.teacherNote}` : null].filter(Boolean).join("\n") || null,
    detail: [v.roomName, v.status !== "planned" ? STATUS_LABEL[v.status] : null, "Not a booking"].filter(Boolean).join(" · "),
    source: "Settling-in plan", sourceHref: `/children/${v.childId}?tab=bookings#settling-plan`, sourceLinkLabel: "Open plan", editable: null, marketingIdeaKey: null,
  };
}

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
  // Settling visits (0146) are read here only too: never in Marketing or anything shared. Managers and admins only.
  // First aid bookings (0152) likewise: one read-only item per active booking, managers and admins only.
  const [baseItems, notes, staff, settling, firstAid] = await Promise.all([
    getCalendarItems(rangeStart, rangeEnd, today),
    getCalendarNotes(rangeStart, rangeEnd),
    getStaffList({ status: "active" }),
    getSettlingVisitsBetween(rangeStart, addDays(rangeEnd, -1)).catch(() => null),
    getFirstAidCalendarItems(rangeStart, addDays(rangeEnd, -1)).catch(() => [] as CalendarItem[]),
  ]);
  const items = [
    ...baseItems,
    ...notes.items,
    ...(settling?.state === "ready" ? settling.visits.map(settlingItem) : []),
    ...firstAid,
    // Keep service milestones on the internal Calendar, out of shared feeds.
    ...staffWorkAnniversaries(staff, rangeStart, rangeEnd),
  ];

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
