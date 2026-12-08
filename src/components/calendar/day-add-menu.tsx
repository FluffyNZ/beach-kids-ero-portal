"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PlusIcon } from "@/components/icons";
import { longDate } from "@/lib/calendar/dates";
import { CategoryTag, NoteIcon, timeRange } from "@/components/calendar/calendar-item-ui";
import type { CalendarItem } from "@/lib/calendar/types";

const MENU_WIDTH = 240;
const GAP = 6;
const EDGE = 8;

/** The small menu for adding to one date: headed with the full date, with
 * "Add event" and "Add note". On a desktop it opens beside the day's +;
 * on a phone it opens as a sheet from the bottom of the screen and also
 * lists what's already on that day, so those stay one tap away.
 *
 * Keyboard: focus moves into the menu, ↑/↓ move between choices, Tab stays
 * inside, and Escape (or clicking outside) closes it and returns focus to
 * the date it came from. Closing creates nothing. */
export function DayAddMenu({
  date,
  mode,
  anchor,
  dayItems,
  notesAvailable,
  onAddEvent,
  onAddNote,
  onOpenItem,
  onClose,
}: {
  date: string;
  mode: "popover" | "sheet";
  anchor: HTMLElement | null;
  dayItems: CalendarItem[];
  notesAvailable: boolean;
  onAddEvent: () => void;
  onAddNote: () => void;
  onOpenItem: (item: CalendarItem) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const headingId = `day-menu-${date}`;

  const close = useCallback(
    (restoreFocus = true) => {
      onClose();
      if (restoreFocus && anchor && document.contains(anchor)) anchor.focus();
    },
    [anchor, onClose]
  );

  // Place the popover next to the day's + (below it, or above if there
  // isn't room), kept inside the window.
  useLayoutEffect(() => {
    if (mode !== "popover" || !anchor || !panelRef.current) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const h = panelRef.current!.offsetHeight;
      let top = r.bottom + GAP;
      if (top + h > window.innerHeight - EDGE) top = Math.max(EDGE, r.top - h - GAP);
      const left = Math.min(Math.max(EDGE, r.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - EDGE);
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, mode]);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>("[data-menu-choice]:not([disabled])")?.focus();
    if (mode === "sheet") {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [mode]);

  function onKeyDown(e: React.KeyboardEvent) {
    const focusables = Array.from(panelRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? []);
    const i = focusables.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (i + 1) % focusables.length : (i - 1 + focusables.length) % focusables.length;
      focusables[next]?.focus();
    } else if (e.key === "Tab" && focusables.length > 0) {
      // Keep Tab inside the menu until it's closed.
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        focusables[focusables.length - 1].focus();
      } else if (!e.shiftKey && i === focusables.length - 1) {
        e.preventDefault();
        focusables[0].focus();
      }
    }
  }

  const choice =
    "flex w-full items-center gap-2.5 rounded-lg px-3 text-left font-medium text-charcoal hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal disabled:cursor-not-allowed disabled:text-charcoal/50 disabled:hover:bg-transparent";

  return (
    <div className="fixed inset-0 z-50" onKeyDown={onKeyDown}>
      <div
        className={cn("absolute inset-0", mode === "sheet" && "bg-charcoal/40")}
        onClick={() => close(false)}
        aria-hidden="true"
        data-menu-backdrop
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-day-menu={date}
        style={mode === "popover" ? { top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: MENU_WIDTH } : undefined}
        className={cn(
          "bg-white focus:outline-none",
          mode === "popover"
            ? "absolute rounded-xl border border-charcoal/10 p-1.5 shadow-cardHover"
            : "absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-cardHover"
        )}
      >
        {mode === "sheet" && <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-charcoal/15" aria-hidden="true" />}
        <p id={headingId} className={cn("px-3 font-semibold text-charcoal", mode === "popover" ? "pb-1.5 pt-1 text-sm" : "pb-2 text-base")}>
          {longDate(date)}
        </p>
        <div className="flex flex-col gap-0.5">
          <button type="button" data-menu-choice className={cn(choice, mode === "popover" ? "py-2 text-sm" : "min-h-[3rem] text-base")} onClick={onAddEvent}>
            <PlusIcon className="h-4 w-4 text-lilac-700" />
            Add event
          </button>
          <button
            type="button"
            data-menu-choice
            className={cn(choice, mode === "popover" ? "py-2 text-sm" : "min-h-[3rem] text-base")}
            onClick={onAddNote}
            disabled={!notesAvailable}
            aria-describedby={notesAvailable ? undefined : `${headingId}-notes-off`}
          >
            <NoteIcon className="h-4 w-4 text-yellow-700" />
            Add note
          </button>
          {!notesAvailable && (
            <p id={`${headingId}-notes-off`} className="px-3 pb-1 text-xs text-charcoal/70">
              Notes need a database update (migration 0073) before they can be saved.
            </p>
          )}
        </div>

        {mode === "sheet" && (
          <div className="mt-3 border-t border-charcoal/10 pt-3">
            <p className="px-3 pb-1 text-sm font-medium text-charcoal/80">On this day</p>
            {dayItems.length === 0 ? (
              <p className="px-3 pb-1 text-sm text-charcoal/70">Nothing yet.</p>
            ) : (
              <ul className="flex flex-col">
                {dayItems.map((i) => (
                  <li key={i.key}>
                    <button
                      type="button"
                      onClick={() => onOpenItem(i)}
                      className="flex w-full flex-col gap-0.5 rounded-lg px-3 py-2.5 text-left hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                    >
                      <span className={cn("break-words text-sm text-charcoal", i.category === "note" ? "whitespace-pre-line" : "font-medium")}>{i.title}</span>
                      <span className="flex flex-wrap items-center gap-2 text-sm text-charcoal/70">
                        <CategoryTag category={i.category} />
                        {i.category !== "note" && timeRange(i)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {mode === "sheet" && (
          <button type="button" className="btn-secondary mt-3 w-full" onClick={() => close()}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}
