"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

// Shared client-side state for a record page (a child's or staff member's
// profile): which tab is showing and whether its Edit drawer is open. Every
// tab's content is rendered on the server up front, so switching tabs is
// instant and never re-fetches. The current tab is mirrored into ?tab= so a
// link or refresh lands on the same tab.

type ProfileContextValue = {
  tab: string;
  setTab: (tab: string, options?: { scroll?: boolean }) => void;
  editOpen: boolean;
  openEdit: () => void;
  closeEdit: () => void;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("Record page controls must be inside <RecordShell>.");
  return ctx;
}

export function useRecordEdit() {
  const { editOpen, openEdit, closeEdit } = useProfile();
  return { editOpen, openEdit, closeEdit };
}

export function RecordShell({
  initialTab,
  tabKeys,
  tabTitles,
  aliases,
  children,
}: {
  initialTab: string;
  tabKeys: string[];
  /** Browser tab title for each tab (without " · Earlydesk"). */
  tabTitles?: Record<string, string>;
  /** Old tab names that still arrive in saved links, and the tab each one opens now. */
  aliases?: Record<string, string>;
  children: React.ReactNode;
}) {
  const resolve = useCallback((key: string | null | undefined) => {
    const k = key ? aliases?.[key] ?? key : tabKeys[0];
    return tabKeys.includes(k) ? k : tabKeys[0];
  }, [aliases, tabKeys]);
  const [tab, setTabState] = useState(resolve(initialTab));
  const [editOpen, setEditOpen] = useState(false);

  // A link, Back or Forward that changes ?tab= moves the visible tab with it,
  // so the address, the tab on show and the browser title always agree. (The
  // old behaviour kept showing the previous tab under a new title.)
  const urlTab = useSearchParams()?.get("tab") ?? null;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const next = resolve(urlTab);
    setTabState((cur) => (cur === next ? cur : next));
    if (tabTitles?.[next]) document.title = `${tabTitles[next]} · Earlydesk`;
    // Only when the address changes: tabKeys and titles are new objects on every server render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab]);

  const setTab = useCallback(
    (wanted: string, options?: { scroll?: boolean }) => {
      const next = aliases?.[wanted] ?? wanted;
      if (!tabKeys.includes(next)) return;
      setTabState(next);
      const url = new URL(window.location.href);
      if (next === tabKeys[0]) url.searchParams.delete("tab");
      else url.searchParams.set("tab", next);
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
      // Switching tabs doesn't load a new page, so update the browser tab's title here.
      if (tabTitles?.[next]) document.title = `${tabTitles[next]} · Earlydesk`;
      if (options?.scroll) document.getElementById("profile-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [tabKeys, tabTitles, aliases]
  );

  const value = useMemo(
    () => ({ tab, setTab, editOpen, openEdit: () => setEditOpen(true), closeEdit: () => setEditOpen(false) }),
    [tab, setTab, editOpen]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export type RecordTab = { key: string; label: string; count?: number; content: React.ReactNode };

/** Underline tabs that scroll sideways on narrow screens (the active tab is
 * kept in view). Arrow keys move between tabs. */
export function RecordTabs({
  tabs,
  label = "Sections",
  mobileKeys,
  moreLabel = "More",
}: {
  tabs: RecordTab[];
  label?: string;
  /** On a phone or small tablet, only these tabs sit in the strip; the rest are behind one "More" button, so nothing scrolls sideways. */
  mobileKeys?: string[];
  moreLabel?: string;
}) {
  const { tab, setTab } = useProfile();
  const baseId = useId();
  const [menu, setMenu] = useState(false);
  const tucked = mobileKeys ? tabs.filter((t) => !mobileKeys.includes(t.key)) : [];
  const listRef = useRef<HTMLDivElement>(null);
  const active = tabs.find((t) => t.key === tab) ?? tabs[0];

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = tabs.findIndex((t) => t.key === active.key);
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setTab(tabs[next].key);
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div id="profile-tabs" className="flex scroll-mt-4 flex-col gap-5">
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn("-mx-4 flex gap-1 border-b border-charcoal/10 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden", mobileKeys ? "justify-between lg:justify-start lg:overflow-x-auto" : "overflow-x-auto")}
      >
        {tabs.map((t) => {
          const selected = t.key === active.key;
          return (
            <button
              key={t.key}
              id={`${baseId}-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.key)}
              data-tab={t.key}
              className={cn(
                mobileKeys && !mobileKeys.includes(t.key) ? "hidden lg:flex" : "flex",
                mobileKeys ? "min-h-[44px] px-1.5 lg:px-3" : "px-3",
                "-mb-px shrink-0 items-center gap-2 border-b-2 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal",
                selected ? "border-charcoal text-charcoal" : "border-transparent text-charcoal/70 hover:text-charcoal"
              )}
            >
              {t.label}
              {typeof t.count === "number" && t.count > 0 && (
                <span className="rounded-full bg-lilac-100 px-1.5 py-0.5 text-xs font-semibold text-charcoal">{t.count}</span>
              )}
            </button>
          );
        })}
        {tucked.length > 0 && (
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-controls={`${baseId}-more`}
            onClick={() => setMenu((m) => !m)}
            data-tab-more
            className={cn(
              "-mb-px flex min-h-[44px] shrink-0 items-center gap-1 border-b-2 px-1.5 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal lg:hidden",
              tucked.some((t) => t.key === active.key) ? "border-charcoal text-charcoal" : "border-transparent text-charcoal/70"
            )}
          >
            {tucked.find((t) => t.key === active.key)?.label.split(" ")[0] ?? moreLabel}
            <span aria-hidden="true">▾</span>
          </button>
        )}
      </div>
      {tucked.length > 0 && menu && (
        <div id={`${baseId}-more`} role="menu" className="-mt-3 flex flex-col divide-y divide-charcoal/10 rounded-2xl border border-charcoal/10 bg-white px-4 lg:hidden" data-tab-menu>
          {tucked.map((t) => (
            <button
              key={t.key}
              type="button"
              role="menuitem"
              className={cn("flex min-h-[52px] items-center justify-between gap-3 text-left text-[15px] text-charcoal", t.key === active.key && "font-semibold")}
              onClick={() => {
                setMenu(false);
                setTab(t.key);
              }}
              data-tab-menu-item={t.key}
            >
              {t.label}
              <span aria-hidden="true" className="text-charcoal/50">›</span>
            </button>
          ))}
        </div>
      )}
      <div role="tabpanel" id={`${baseId}-panel-${active.key}`} aria-labelledby={`${baseId}-tab-${active.key}`}>
        {active.content}
      </div>
    </div>
  );
}

/** A small text button that switches to another tab — used for the
 * "View all" / "Edit" links on the Overview panels. */
export function RecordTabLink({ tab, children, className }: { tab: string; children: React.ReactNode; className?: string }) {
  const { setTab } = useProfile();
  return (
    <button
      type="button"
      onClick={() => setTab(tab, { scroll: true })}
      className={cn(
        "shrink-0 rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700",
        className
      )}
    >
      {children}
    </button>
  );
}

/** Opens the record's Edit drawer. `variant="link"` for panel headers. */
export function RecordEditButton({
  variant = "primary",
  children,
}: {
  variant?: "primary" | "link";
  children: React.ReactNode;
}) {
  const { openEdit } = useProfile();
  return (
    <button
      type="button"
      onClick={openEdit}
      aria-haspopup="dialog"
      className={
        variant === "primary"
          ? "btn-primary"
          : "shrink-0 rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
      }
    >
      {children}
    </button>
  );
}

/** Which tab is showing, and a way to change it, for custom record navigation. */
export function useRecordTab() {
  const { tab, setTab } = useProfile();
  return { tab, setTab };
}
