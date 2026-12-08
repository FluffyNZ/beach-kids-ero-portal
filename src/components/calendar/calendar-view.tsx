"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Drawer } from "@/components/ui/drawer";
import { PlusIcon } from "@/components/icons";
import { MonthGrid } from "@/components/calendar/month-grid";
import { MobileMonthGrid } from "@/components/calendar/mobile-month-grid";
import { DayAddMenu } from "@/components/calendar/day-add-menu";
import { NoteForm } from "@/components/calendar/note-form";
import { NoteDetail } from "@/components/calendar/note-detail";
import { AgendaList } from "@/components/calendar/agenda-list";
import { EventDetail } from "@/components/calendar/event-detail";
import { EventForm, type EventFormSeed } from "@/components/calendar/event-form";
import { StaffLeaveModal } from "@/components/calendar/staff-leave-modal";
import { CategoryTag, sortForDay, timeRange } from "@/components/calendar/calendar-item-ui";
import { CATEGORY_STYLE, FILTER_GROUPS, groupOf, type FilterGroup } from "@/lib/calendar/categories";
import { longDate } from "@/lib/calendar/dates";
import { cn } from "@/lib/utils";
import type { CalendarItem, CentreEvent, CentreNote } from "@/lib/calendar/types";
import type { StaffLeave } from "@/lib/types";

export type CalendarLinks = {
  prev: string;
  next: string;
  today: string;
  month: string;
  agenda: string;
  showAll: string;
  toggle: Record<FilterGroup, string>;
};

/** The Calendar page body: toolbar, filters, Month or Agenda view, and the
 * detail panel and event form. Navigation and filters are plain links, so
 * every view has its own address. */
export function CalendarView({
  view,
  todayNz,
  heading,
  periodLabel,
  rangeStart,
  rangeEnd,
  month,
  items,
  hidden,
  links,
  staffOptions,
  initialOpenKey,
  initialAdd,
  defaultAddDate,
  notesAvailable = true,
  notesLoadFailed = false,
}: {
  view: "month" | "agenda";
  todayNz: string;
  heading: string;
  periodLabel: string;
  rangeStart: string;
  rangeEnd: string;
  month: { gridStart: string; gridEnd: string; monthStart: string; monthEnd: string } | null;
  items: CalendarItem[];
  hidden: FilterGroup[];
  links: CalendarLinks;
  staffOptions: { id: string; full_name: string }[];
  initialOpenKey: string | null;
  initialAdd: boolean;
  defaultAddDate: string;
  /** False until the notes table (migration 0073) exists. */
  notesAvailable?: boolean;
  notesLoadFailed?: boolean;
}) {
  const router = useRouter();
  const [openItem, setOpenItem] = useState<CalendarItem | null>(() => items.find((i) => i.key === initialOpenKey) ?? null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: CentreEvent | null; seed: EventFormSeed } | null>(
    initialAdd ? { editing: null, seed: { start_date: defaultAddDate } } : null
  );
  const [leaveForm, setLeaveForm] = useState<{ editing: StaffLeave | null } | null>(null);
  // The add menu for one date square, and the note form it can open.
  const [menu, setMenu] = useState<{ date: string; mode: "popover" | "sheet"; anchor: HTMLElement | null } | null>(null);
  const [noteForm, setNoteForm] = useState<{ date: string; editing: CentreNote | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visible = items.filter((i) => !hidden.includes(groupOf(i.category)));
  const counts = new Map<FilterGroup, number>();
  for (const i of items) counts.set(groupOf(i.category), (counts.get(groupOf(i.category)) ?? 0) + 1);
  const christmas = items.find((i) => i.key.startsWith("xmas:"));

  const closeItem = useCallback(() => setOpenItem(null), []);
  const closeDay = useCallback(() => setOpenDay(null), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  // After saving or deleting, stay on the same month (the address doesn't
  // change) and reload its entries.
  const changed = (message: string) => {
    setOpenItem(null);
    setForm(null);
    setNoteForm(null);
    setNotice(message);
    router.refresh();
  };
  const itemsOn = (date: string) => sortForDay(visible.filter((i) => i.startDate <= date && i.endDate >= date));

  const dayItems = openDay ? itemsOn(openDay) : [];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 [contain:inline-size]">
      <PageHeader
        title="Calendar"
        description="Centre events, closures, staff leave, birthdays and review dates, in New Zealand time."
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm({ editing: null, seed: { start_date: defaultAddDate } })}>
            <PlusIcon className="h-4 w-4" />
            Add event
          </button>
        }
      />

      <div className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link href={links.today} className="btn-secondary px-3 py-1.5">
              Today
            </Link>
            <div className="flex">
              <Link href={links.prev} className="btn-ghost px-2.5 py-1.5" aria-label={view === "month" ? "Previous month" : "Previous four weeks"}>
                <span aria-hidden="true">←</span>
              </Link>
              <Link href={links.next} className="btn-ghost px-2.5 py-1.5" aria-label={view === "month" ? "Next month" : "Next four weeks"}>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
            <h2 className="min-w-0 text-lg font-semibold text-charcoal" aria-live="polite">
              {heading}
            </h2>
          </div>
          <div role="group" aria-label="View" className="inline-flex rounded-xl border border-charcoal/10 bg-canvas p-1">
            {(
              [
                ["month", "Month", links.month],
                ["agenda", "Agenda", links.agenda],
              ] as const
            ).map(([key, label, href]) => (
              <Link
                key={key}
                href={href}
                aria-current={view === key ? "page" : undefined}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                  view === key ? "bg-white text-charcoal shadow-sm ring-1 ring-charcoal/10" : "text-charcoal/70 hover:text-charcoal"
                )}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-charcoal/10 pt-3" role="group" aria-label="Show categories">
          {FILTER_GROUPS.map((g) => {
            const on = !hidden.includes(g.key);
            return (
              <Link
                key={g.key}
                href={links.toggle[g.key]}
                aria-pressed={on}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                  on ? "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50" : "border-dashed border-charcoal/20 bg-canvas text-charcoal/60 line-through decoration-charcoal/30"
                )}
              >
                <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", CATEGORY_STYLE[g.categories[0]].dot, !on && "opacity-40")} />
                {g.label}
                <span className="tabular-nums text-charcoal/60">{counts.get(g.key) ?? 0}</span>
              </Link>
            );
          })}
          {hidden.length > 0 && (
            <Link href={links.showAll} className="ml-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              Show all
            </Link>
          )}
        </div>
      </div>

      {notice && (
        <p role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">
          {notice}
          <button type="button" className="text-sm text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </p>
      )}

      {notesLoadFailed && (
        <p role="alert" className="rounded-2xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          Notes couldn&apos;t be loaded. Events are shown; refresh the page to try again.
        </p>
      )}

      {view === "month" && month ? (
        <>
          {visible.length === 0 && (
            <p className="text-sm text-charcoal/70">
              {items.length > 0 ? (
                <>
                  {items.length} {items.length === 1 ? "item is" : "items are"} hidden by the category filters.{" "}
                  <Link href={links.showAll} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                    Show everything
                  </Link>
                </>
              ) : (
                <>Nothing on the calendar for {periodLabel} yet. Choose a date to add an event or note.</>
              )}
            </p>
          )}
          <div className="hidden md:block">
            <MonthGrid
              {...month}
              todayNz={todayNz}
              items={visible}
              onOpenItem={setOpenItem}
              onOpenDay={setOpenDay}
              onAddAt={(date, anchor) => setMenu({ date, mode: "popover", anchor })}
              menuDate={menu?.mode === "popover" ? menu.date : null}
            />
          </div>
          <MobileMonthGrid
            className="md:hidden"
            {...month}
            todayNz={todayNz}
            items={visible}
            onSelectDate={(date, anchor) => setMenu({ date, mode: "sheet", anchor })}
            menuDate={menu?.mode === "sheet" ? menu.date : null}
          />
          {visible.length > 0 && (
            <AgendaList className="md:hidden" start={month.monthStart} endExclusive={month.monthEnd} todayNz={todayNz} items={visible} onOpenItem={setOpenItem} />
          )}
        </>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 py-6">
          {items.length > 0 ? (
            <>
              <p className="text-sm font-medium text-charcoal">
                {items.length} {items.length === 1 ? "item is" : "items are"} hidden by the category filters.
              </p>
              <Link href={links.showAll} className="btn-secondary px-3 py-1.5">
                Show everything
              </Link>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-charcoal">Nothing on the calendar for {periodLabel}.</p>
              <p className="text-sm text-charcoal/70">Add a centre event, or move to another {view === "month" ? "month" : "period"}.</p>
              <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setForm({ editing: null, seed: { start_date: defaultAddDate } })}>
                Add event
              </button>
            </>
          )}
        </div>
      ) : (
        <AgendaList start={rangeStart} endExclusive={rangeEnd} todayNz={todayNz} items={visible} onOpenItem={setOpenItem} />
      )}

      <p className="text-sm text-charcoal/70">
        Public holidays are for the Auckland Anniversary region, which includes Waihi, and are shown for reference only. Birthdays appear once a date of birth is on a profile.
      </p>

      {openDay && (
        <Drawer
          open
          onRequestClose={closeDay}
          title={longDate(openDay)}
          description={`${dayItems.length} ${dayItems.length === 1 ? "item" : "items"}`}
          footer={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const d = openDay;
                  setOpenDay(null);
                  setForm({ editing: null, seed: { start_date: d } });
                }}
              >
                <PlusIcon className="h-4 w-4" />
                Add event on this day
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={!notesAvailable}
                title={notesAvailable ? undefined : "Notes need migration 0073 in Supabase first."}
                onClick={() => {
                  const d = openDay;
                  setOpenDay(null);
                  setNoteForm({ date: d, editing: null });
                }}
              >
                Add note
              </button>
            </div>
          }
        >
          {dayItems.length === 0 ? (
            <p className="text-sm text-charcoal/70">Nothing on this day.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-charcoal/10">
              {dayItems.map((i) => (
                <li key={i.key}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 py-2.5 text-left hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                    onClick={() => {
                      setOpenDay(null);
                      setOpenItem(i);
                    }}
                  >
                    <span className="text-sm font-medium text-charcoal">{i.title}</span>
                    <span className="flex flex-wrap items-center gap-2 text-sm text-charcoal/70">
                      <CategoryTag category={i.category} />
                      {timeRange(i)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Drawer>
      )}

      {menu && (
        <DayAddMenu
          date={menu.date}
          mode={menu.mode}
          anchor={menu.anchor}
          dayItems={itemsOn(menu.date)}
          notesAvailable={notesAvailable}
          onClose={closeMenu}
          onAddEvent={() => {
            const d = menu.date;
            setMenu(null);
            setForm({ editing: null, seed: { start_date: d } });
          }}
          onAddNote={() => {
            const d = menu.date;
            setMenu(null);
            setNoteForm({ date: d, editing: null });
          }}
          onOpenItem={(i) => {
            setMenu(null);
            setOpenItem(i);
          }}
        />
      )}

      {openItem && openItem.category === "note" && openItem.centreNote && (
        <NoteDetail
          item={openItem}
          onClose={closeItem}
          onEdit={(i) => {
            setOpenItem(null);
            setNoteForm({ date: i.startDate, editing: i.centreNote! });
          }}
          onChanged={changed}
        />
      )}

      {noteForm && <NoteForm date={noteForm.date} editing={noteForm.editing} onClose={() => setNoteForm(null)} onSaved={changed} />}

      {openItem && openItem.category !== "note" && (
        <EventDetail
          item={openItem}
          todayNz={todayNz}
          onClose={closeItem}
          onEdit={(i) => {
            setOpenItem(null);
            setForm({ editing: i.centreEvent!, seed: { start_date: i.startDate } });
          }}
          onEditLeave={(i) => {
            setOpenItem(null);
            setLeaveForm({ editing: i.leave! });
          }}
          onAddClosure={(i) => {
            setOpenItem(null);
            setForm({ editing: null, seed: { start_date: i.startDate, category: "closure", title: `${i.title} — centre closed` } });
          }}
          onChanged={changed}
        />
      )}

      {form && (
        <EventForm
          editing={form.editing}
          seed={form.seed}
          christmasBreak={christmas ? { start: christmas.startDate, end: christmas.endDate } : null}
          onClose={() => setForm(null)}
          onSaved={changed}
          onBookLeave={() => {
            setForm(null);
            setLeaveForm({ editing: null });
          }}
        />
      )}

      <StaffLeaveModal
        open={leaveForm !== null}
        onClose={() => {
          setLeaveForm(null);
          router.refresh();
        }}
        staffOptions={staffOptions}
        editing={leaveForm?.editing ?? null}
      />
    </div>
  );
}
