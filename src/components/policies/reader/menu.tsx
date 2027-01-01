"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type MenuItem =
  | { kind?: "button"; key: string; label: string; onSelect: () => void; pressed?: boolean; icon?: React.ReactNode }
  | { kind: "link"; key: string; label: string; href: string; newTab?: boolean; download?: boolean; icon?: React.ReactNode };

/**
 * A small pop-up menu: opened by its button, closed by choosing, clicking
 * away or Escape (which puts focus back on the button). Arrow keys move
 * through the items.
 */
export function PopMenu({
  label,
  button,
  buttonClassName,
  items,
  align = "right",
  dataName,
}: {
  label: string;
  button: React.ReactNode;
  buttonClassName?: string;
  items: MenuItem[];
  align?: "left" | "right";
  dataName?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("touchstart", away);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) wrap.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
  }, [open]);

  function move(e: React.KeyboardEvent) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const els = Array.from(wrap.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []);
    const at = els.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length;
    els[next]?.focus();
  }

  const itemClass = "flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-charcoal hover:bg-lilac-100 hover:text-lilac-700 focus-visible:bg-lilac-100 focus-visible:outline-none";
  return (
    <div ref={wrap} className="relative" data-menu={dataName}>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} className={buttonClassName} onClick={() => setOpen((o) => !o)}>
        {button}
      </button>
      {open && (
        <div id={id} role="menu" aria-label={label} onKeyDown={move} className={cn("absolute top-[calc(100%+6px)] z-30 min-w-[208px] rounded-xl border border-charcoal/10 bg-white p-1.5 shadow-[0_6px_26px_rgba(41,39,53,0.09)]", align === "right" ? "right-0" : "left-0")}>
          {items.map((it) =>
            it.kind === "link" ? (
              <a key={it.key} role="menuitem" href={it.href} {...(it.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})} {...(it.download ? { download: "" } : {})} className={itemClass} onClick={() => setOpen(false)}>
                {it.icon}
                {it.label}
              </a>
            ) : (
              <button
                key={it.key}
                type="button"
                role={it.pressed === undefined ? "menuitem" : "menuitemradio"}
                aria-checked={it.pressed === undefined ? undefined : it.pressed}
                className={cn(itemClass, it.pressed && "bg-lilac-100 font-semibold text-lilac-700")}
                onClick={() => {
                  setOpen(false);
                  btn.current?.focus();
                  it.onSelect();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
