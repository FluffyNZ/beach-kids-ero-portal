"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarIcon } from "@/components/icons";
import { clockTime, longDay, usuallyLabel, type DayAvailability } from "@/lib/staff-availability";

const now = (d: DayAvailability) => (d.pattern.mode === "times" ? `${clockTime(d.pattern.start)}–${clockTime(d.pattern.end)}` : d.pattern.mode === "open_close" ? "Can open or close" : "Not available");

/** The small lilac calendar on a date with a one-off change: hover, tap or
 * focus it to see what changed. Shown only on those dates, and never printed. */
export function OneOffMarker({ day, name, onChange }: { day: DayAvailability; name: string; onChange: () => void }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const pinned = useRef(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Fixed to the screen, so the roster's own sideways scrolling can't cut it off.
  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = 272;
    const below = r.bottom + 150 < window.innerHeight;
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: below ? r.bottom + 4 : Math.max(8, r.top - 142) });
  };
  const hide = () => {
    pinned.current = false;
    setAt(null);
  };
  const isOpen = at !== null;
  useEffect(() => {
    if (!isOpen) return;
    const away = (e: Event) => !wrap.current?.contains(e.target as Node) && hide();
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
    };
  }, [isOpen]);

  return (
    <span ref={wrap} className="inline-flex print:hidden" onMouseLeave={() => !pinned.current && hide()}>
      <button
        ref={button}
        type="button"
        className="grid h-6 w-6 place-items-center rounded-md bg-lilac-100 text-lilac-700 hover:bg-lilac-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
        aria-label={`One-off availability for ${name}, ${longDay(day.date)}: ${now(day)}, ${usuallyLabel(day)}`}
        aria-expanded={isOpen}
        onMouseEnter={() => !isOpen && show()}
        onClick={() => {
          if (isOpen && pinned.current) return hide();
          pinned.current = true;
          show();
        }}
        data-one-off={day.date}
      >
        <CalendarIcon className="h-3.5 w-3.5" />
      </button>
      {at && (
        <span role="dialog" aria-label="One-off availability" style={{ top: at.top, left: at.left }} className="fixed z-40 flex w-[272px] flex-col gap-0.5 rounded-xl border border-charcoal/10 bg-white px-3.5 py-3 text-left text-xs text-charcoal shadow-cardHover" data-one-off-card>
          <span className="text-sm font-semibold">One-off availability</span>
          <span>
            {longDay(day.date)} · {now(day)}
          </span>
          <span className="text-charcoal/60">{usuallyLabel(day).replace(/^./, (c) => c.toUpperCase())}</span>
          {(day.closed || (day.leave && !day.leave.start)) && <span className="text-status-attention">{day.closed ? `Centre closed (${day.closed})` : "Approved leave applies instead"}</span>}
          <button
            type="button"
            className="mt-1 self-start rounded py-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
            onClick={() => {
              hide();
              onChange();
            }}
          >
            Change
          </button>
        </span>
      )}
    </span>
  );
}
