"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type MenuLink = { key: string; label: string; href?: string; icon?: ReactNode; hint?: string; badge?: string; /** A button instead of a link (e.g. open a preview). */ onSelect?: () => void };

/** A small link menu (Staff tools, a row's ⋯ menu). Opens below its button,
 * or above it near the bottom of the screen; drawn in a fixed layer so the
 * table's rounded corners never clip it. Arrow keys move, Escape or a click
 * outside closes and returns focus to the button. */
export function LinkMenu({
  title,
  items,
  trigger,
  buttonClassName,
  buttonLabel,
  buttonTitle,
  dataAttr,
  onNavigate,
  wide = false,
}: {
  /** A wider menu, for items with a line of explanation. */
  wide?: boolean;
  title: string;
  items: MenuLink[];
  trigger: ReactNode;
  buttonClassName: string;
  buttonLabel: string;
  buttonTitle?: string;
  dataAttr?: Record<string, string>;
  /** Called just before following a link (the directory saves its place). */
  onNavigate?: () => void;
}) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const close = useCallback((focus: boolean) => {
    setOpen(false);
    setPos(null);
    if (focus) buttonRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) return;
    const b = buttonRef.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - m.width - 8, b.right - m.width));
    const below = b.bottom + 6;
    const top = below + m.height > window.innerHeight - 8 && b.top - m.height - 6 > 8 ? b.top - m.height - 6 : below;
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      const idx = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        items[(idx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        items[e.key === "Home" ? 0 : items.length - 1]?.focus();
      } else if (e.key === "Tab") {
        close(false);
      }
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    const onMove = () => close(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, { passive: true, capture: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, { capture: true });
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={buttonLabel}
        title={buttonTitle}
        onClick={() => (open ? close(true) : setOpen(true))}
        {...dataAttr}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={title}
          style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
          className={cn("fixed z-50 max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-2xl border border-charcoal/10 bg-white p-1.5 shadow-[0_4px_24px_rgba(41,39,53,0.08),0_2px_7px_rgba(41,39,53,0.04)]", wide ? "w-80" : "w-60")}
          data-dir-menu
        >
          <p className="border-b border-charcoal/10 px-3 pb-2.5 pt-2 text-[13px] font-semibold text-charcoal/65">{title}</p>
          <div className="pt-1">
            {items.map((it) => {
              const cls = "flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14.5px] text-charcoal outline-none transition-colors hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700";
              const inner = (
                <>
                  {it.icon && <span className="text-charcoal/60">{it.icon}</span>}
                  {it.hint ? (
                    <span className="min-w-0 py-2">
                      <span className="block">{it.label}</span>
                      <span className="block text-xs text-charcoal/65">{it.hint}</span>
                    </span>
                  ) : (
                    it.label
                  )}
                  {it.badge && <span className="ml-auto rounded-full bg-charcoal/[0.06] px-2 py-0.5 text-xs font-medium text-charcoal/80">{it.badge}</span>}
                </>
              );
              return it.onSelect || !it.href ? (
                <button
                  key={it.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(true);
                    it.onSelect?.();
                  }}
                  className={cls}
                  data-menu-item={it.key}
                >
                  {inner}
                </button>
              ) : (
                <Link
                  key={it.key}
                  href={it.href}
                  role="menuitem"
                  onClick={() => {
                    onNavigate?.();
                    close(false);
                  }}
                  className={cls}
                  data-menu-item={it.key}
                >
                  {inner}
                </Link>
              );
            })}
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
