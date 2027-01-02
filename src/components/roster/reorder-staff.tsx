"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDownIcon, GripIcon } from "@/components/icons";
import { moveKey } from "@/lib/roster-share-order";
import { cn } from "@/lib/utils";

type Row = { key: string; name: string };
type Drag = { key: string; from: number; to: number; dy: number; height: number };

/** The list in Share roster's "Reorder staff": drag by the handle, use the
 * arrows, or press the up and down keys on a handle. */
export function ReorderStaff({ rows, onOrder }: { rows: Row[]; onOrder: (keys: string[]) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const focusOn = useRef<{ key: string; part: string } | null>(null);
  const keys = rows.map((r) => r.key);

  useEffect(() => () => stop.current?.(), []);
  // Moving a row can drop the focus from the button that moved it, so put it back.
  useLayoutEffect(() => {
    const f = focusOn.current;
    focusOn.current = null;
    if (!f || !list.current) return;
    const li = Array.from(list.current.children).find((x) => (x as HTMLElement).dataset.reorder === f.key);
    const button = li?.querySelector<HTMLElement>(`[data-part="${f.part}"]`);
    button?.focus({ preventScroll: true });
    li?.scrollIntoView({ block: "nearest" });
  });

  const move = (from: number, to: number, part: string) => {
    const next = moveKey(keys, from, to);
    if (next === keys) return;
    focusOn.current = { key: keys[from], part };
    setSaid(`${rows[from].name} moved to ${next.indexOf(keys[from]) + 1} of ${keys.length}.`);
    onOrder(next);
  };

  const start = (e: React.PointerEvent<HTMLButtonElement>, from: number) => {
    const ul = list.current;
    if (!ul || (e.pointerType === "mouse" && e.button !== 0) || stop.current) return;
    const handle = e.currentTarget, id = e.pointerId, y0 = e.clientY, scroll0 = ul.scrollTop;
    const items = Array.from(ul.children) as HTMLElement[];
    const tops = items.map((x) => x.offsetTop), heights = items.map((x) => x.offsetHeight);
    let y = y0, last: Drag | null = null, frame = 0;
    handle.setPointerCapture(id);

    const place = () => {
      const dy = y - y0 + ul.scrollTop - scroll0;
      const middle = tops[from] + heights[from] / 2 + dy;
      // How many of the others sit above the middle of the row being dragged.
      const to = items.filter((_, i) => i !== from && tops[i] + heights[i] / 2 < middle).length;
      last = { key: keys[from], from, to, dy, height: heights[from] };
      setDrag(last);
    };
    // Near the top or bottom of the list, it scrolls by itself.
    const tick = () => {
      const box = ul.getBoundingClientRect(), edge = 36;
      const by = y < box.top + edge ? -6 : y > box.bottom - edge ? 6 : 0;
      if (by && last) {
        const was = ul.scrollTop;
        ul.scrollTop += by;
        if (ul.scrollTop !== was) place();
      }
      frame = requestAnimationFrame(tick);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      y = ev.clientY;
      if (last || Math.abs(y - y0) > 3) place();
    };
    const end = (keep: boolean) => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onCancel);
      document.removeEventListener("keydown", onKey, true);
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
      stop.current = null;
      setDrag(null);
      if (keep && last) move(from, last.to, "handle");
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === id && end(true);
    const onCancel = (ev: PointerEvent) => ev.pointerId === id && end(false);
    // Escape puts the row back, and doesn't close Share roster as well.
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onCancel);
    document.addEventListener("keydown", onKey, true);
    stop.current = () => end(false);
    frame = requestAnimationFrame(tick);
  };

  const control = "grid h-10 w-9 shrink-0 place-items-center rounded-lg text-charcoal/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11";
  return (
    <>
      <ul ref={list} className="relative max-h-80 overflow-y-auto overflow-x-hidden rounded-xl border border-charcoal/10 bg-lilac-50/60" aria-label="Order of staff in the image" data-reorder-list>
        {rows.map((r, i) => {
          const held = drag?.key === r.key;
          // The others slide apart, leaving a gap where the row will land.
          const aside = !drag || held ? 0 : i > drag.from && i <= drag.to ? -drag.height : i < drag.from && i >= drag.to ? drag.height : 0;
          return (
            <li
              key={r.key}
              className={cn("relative flex items-center border-b border-charcoal/5 last:border-0", held ? "z-10 rounded-lg bg-lilac-100 shadow-cardHover" : drag ? "bg-white transition-transform duration-150 motion-reduce:transition-none" : "bg-white hover:bg-lilac-50")}
              style={held ? { transform: `translateY(${drag.dy}px)` } : aside ? { transform: `translateY(${aside}px)` } : undefined}
              data-reorder={r.key}
            >
              <button
                type="button"
                // Only the handle stops the page scrolling under a finger. The rest of the row scrolls as usual.
                className={cn(control, "touch-none select-none", held ? "cursor-grabbing" : "cursor-grab hover:text-charcoal")}
                aria-label={`Move ${r.name}, ${i + 1} of ${rows.length}. Drag, or press the up and down arrow keys`}
                onPointerDown={(e) => start(e, i)}
                onKeyDown={(e) => {
                  const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                  if (!by || drag) return;
                  e.preventDefault();
                  move(i, i + by, "handle");
                }}
                data-part="handle"
              >
                <GripIcon />
              </button>
              <span className="min-w-0 flex-1 truncate text-charcoal" title={r.name}>{r.name}</span>
              {([["up", -1], ["down", 1]] as const).map(([part, by]) => {
                const off = i + by < 0 || i + by >= rows.length;
                return (
                  // aria-disabled, so the button keeps the focus when a row reaches the end.
                  <button key={part} type="button" className={cn(control, off ? "cursor-default opacity-30" : "hover:bg-charcoal/5 hover:text-charcoal")} aria-disabled={off} aria-label={`Move ${r.name} ${part}`} onClick={() => move(i, i + by, part)} data-part={part}>
                    <ChevronDownIcon className={cn("h-4 w-4", part === "up" && "rotate-180")} />
                  </button>
                );
              })}
            </li>
          );
        })}
      </ul>
      <p role="status" className="sr-only" data-reorder-said>{said}</p>
    </>
  );
}
