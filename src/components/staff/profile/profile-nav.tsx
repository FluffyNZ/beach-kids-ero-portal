"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, CloseIcon } from "@/components/icons";
import { useRecordEdit, useRecordTab } from "@/components/ui/record-shell";
import { groupOf, HASH_LEAVES, type ProfileGroup, type ProfileLeaf } from "@/lib/staff-profile/sections";
import type { AttentionTarget } from "@/lib/staff-profile/overview";

/** Go to a profile section (and a place in it), or open Edit profile. Used by
 * every Overview action, so an alert always lands where it's resolved. */
export function useProfileTarget() {
  const { setTab } = useRecordTab();
  const { openEdit } = useRecordEdit();
  return (target: AttentionTarget) => {
    if (target.kind === "edit") return openEdit();
    if (target.kind === "link") return void (window.location.href = target.href);
    setTab(target.tab, { scroll: !target.anchor });
    if (target.open) {
      const section = target.open;
      // The card listens for this and opens its own editor (no full-profile edit mode).
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("staff-profile-edit", { detail: section })), 40);
    }
    if (target.anchor) {
      const anchor = target.anchor;
      // Wait for the section to render, then bring the exact place into view.
      window.setTimeout(() => {
        const el = document.getElementById(anchor) ?? document.getElementById("profile-tabs");
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (el && el.id === anchor) {
          el.setAttribute("data-target-flash", "1");
          window.setTimeout(() => el.removeAttribute("data-target-flash"), 1600);
        }
      }, 60);
    }
  };
}

export function ProfileTargetButton({
  target,
  children,
  className,
  variant = "secondary",
}: {
  target: AttentionTarget;
  children: React.ReactNode;
  className?: string;
  variant?: "secondary" | "link";
}) {
  const go = useProfileTarget();
  return (
    <button
      type="button"
      onClick={() => go(target)}
      className={cn(
        variant === "secondary"
          ? "btn-secondary shrink-0 px-3.5 py-2 text-sm"
          : "inline-flex shrink-0 items-center gap-1 rounded text-sm font-semibold text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 max-sm:min-h-[44px]",
        className
      )}
    >
      {children}
    </button>
  );
}

/** The six profile sections. On a computer: a row of tabs with "More" as a
 * menu. On a phone: the current section and a Sections button, so tabs never
 * scroll sideways. A section with two parts (Schedule, More) shows a switch. */
export function ProfileNav({
  groups,
  contents,
  asides = {},
}: {
  groups: ProfileGroup[];
  contents: Partial<Record<ProfileLeaf, React.ReactNode>>;
  /** A small link shown beside a part's switch (e.g. Roster history on Employment). */
  asides?: Partial<Record<ProfileLeaf, React.ReactNode>>;
}) {
  const { tab, setTab } = useRecordTab();
  const baseId = useId();
  const activeGroup = groupOf(tab, groups) ?? groups[0];
  const activeLeaf = (activeGroup.leaves.find((l) => l.key === tab) ?? activeGroup.leaves[0]).key;
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const tablistRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen && !sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setSheetOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen, sheetOpen]);

  useEffect(() => {
    if (moreOpen) moreRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [moreOpen]);

  // An older link like ?tab=documents#panel-safety-checking: open the part that now holds that place.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const leaf = HASH_LEAVES[id];
    if (!leaf || leaf === tab || !groups.some((g) => g.leaves.some((l) => l.key === leaf))) return;
    setTab(leaf);
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 80);
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function go(leaf: ProfileLeaf) {
    setMoreOpen(false);
    setSheetOpen(false);
    setTab(leaf);
  }

  function onTabKey(e: React.KeyboardEvent) {
    const idx = groups.findIndex((g) => g.key === activeGroup.key);
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % groups.length;
    if (e.key === "ArrowLeft") next = (idx - 1 + groups.length) % groups.length;
    if (next < 0) return;
    e.preventDefault();
    go(groups[next].leaves[0].key);
    tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  const tabClass = (selected: boolean) =>
    cn(
      "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-1 pb-3 pt-2 text-[0.95rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700",
      selected ? "border-lilac-700 text-lilac-700" : "border-transparent text-charcoal/65 hover:text-charcoal"
    );

  // Every part of every section, for the phone's Sections list.
  // A section's first part goes by the section's name (Employment, then Pay & payroll); More lists its parts.
  const sheetItems = groups.flatMap((g) => g.leaves.map((l, i) => ({ leaf: l.key, label: g.key === "more" || i > 0 ? l.label : g.label })));

  return (
    <div id="profile-tabs" className="flex scroll-mt-4 flex-col gap-5" data-profile-nav>
      {/* Computer and tablet */}
      <div className="hidden items-end gap-7 border-b border-charcoal/10 sm:flex" ref={tablistRef} role="tablist" aria-label="Staff profile sections" onKeyDown={onTabKey}>
        {groups.map((g) => {
          const selected = g.key === activeGroup.key;
          if (g.key === "more" && g.leaves.length > 1) {
            return (
              <div key={g.key} className="relative" ref={moreRef}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  tabIndex={selected ? 0 : -1}
                  className={tabClass(selected)}
                  onClick={() => setMoreOpen((o) => !o)}
                  data-nav-group={g.key}
                >
                  {g.label}
                  <ChevronDownIcon className="h-4 w-4" />
                </button>
                {moreOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} aria-hidden="true" />
                    <div role="menu" aria-label="More sections" className="absolute right-0 z-40 mt-1 w-56 rounded-xl border border-charcoal/10 bg-white p-1.5 shadow-cardHover">
                      {g.leaves.map((l) => (
                        <button
                          key={l.key}
                          type="button"
                          role="menuitem"
                          onClick={() => go(l.key)}
                          className={cn(
                            "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-lilac-50 focus:bg-lilac-50 focus:outline-none",
                            l.key === activeLeaf ? "font-semibold text-lilac-700" : "text-charcoal"
                          )}
                          data-nav-leaf={l.key}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          }
          return (
            <button
              key={g.key}
              type="button"
              role="tab"
              id={`${baseId}-tab-${g.key}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              className={tabClass(selected)}
              onClick={() => go(g.leaves[0].key)}
              data-nav-group={g.key}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      {/* Phone */}
      <div className="flex items-center justify-between border-b border-charcoal/10 pb-3 sm:hidden">
        <p className="text-[0.95rem] font-semibold text-lilac-700" data-nav-current>
          {activeGroup.label}
        </p>
        <button
          type="button"
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[0.95rem] font-semibold text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          data-nav-sections
        >
          Sections
          <ChevronDownIcon className="h-4 w-4" />
        </button>
      </div>
      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-charcoal/30 sm:hidden" onClick={() => setSheetOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Profile sections"
            className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white pb-6 shadow-cardHover"
            onClick={(e) => e.stopPropagation()}
            data-nav-sheet
          >
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <h2 className="text-base font-semibold text-charcoal">Profile sections</h2>
              <button type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-charcoal hover:bg-charcoal/5" onClick={() => setSheetOpen(false)}>
                <CloseIcon className="h-5 w-5" />
                <span className="sr-only">Close</span>
              </button>
            </div>
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {sheetItems.map((it) => {
                const current = it.leaf === activeLeaf;
                return (
                  <li key={it.leaf}>
                    <button
                      type="button"
                      onClick={() => go(it.leaf)}
                      aria-current={current ? "page" : undefined}
                      className={cn("flex min-h-[52px] w-full items-center justify-between px-5 text-left text-[0.95rem]", current ? "bg-lilac-50 font-semibold text-lilac-700" : "text-charcoal")}
                      data-nav-leaf={it.leaf}
                    >
                      {it.label}
                      <span aria-hidden="true" className="text-charcoal/50">
                        {current ? "✓" : "›"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* A section's parts */}
      {activeGroup.leaves.length > 1 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label={`${activeGroup.label} parts`} className="inline-flex w-full rounded-xl bg-charcoal/[0.06] p-1 sm:w-auto sm:self-start" data-nav-parts>
          {activeGroup.leaves.map((l) => {
            const selected = l.key === activeLeaf;
            return (
              <button
                key={l.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => go(l.key)}
                className={cn(
                  "min-h-[40px] flex-1 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 sm:flex-none",
                  selected ? "bg-white text-charcoal shadow-card" : "text-charcoal/65 hover:text-charcoal"
                )}
                data-nav-part={l.key}
              >
                {l.label}
              </button>
            );
          })}
        </div>
        {asides[activeLeaf] && <div className="flex justify-end">{asides[activeLeaf]}</div>}
        </div>
      )}

      <div role="tabpanel" id={`${baseId}-panel`} aria-label={activeGroup.label} data-profile-panel={activeLeaf}>
        {contents[activeLeaf]}
      </div>
    </div>
  );
}
