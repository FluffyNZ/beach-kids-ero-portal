"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { rosterHref } from "@/lib/roster-links";
import { LockIcon } from "@/components/icons";

const ROSTER_TABS = [
  { label: "Weekly roster", href: "/roster" },
  { label: "Leave & availability", href: "/roster/leave" },
  { label: "Coverage", href: "/roster/coverage" },
  { label: "Hours & pay", href: "/roster/hours" },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/roster") return pathname === "/roster";
  return pathname === href || pathname.startsWith(href + "/");
}

/** The Roster area's own horizontal nav — Weekly roster/Leave & availability/
 * Coverage, each a real route (not a client-side tab switch), underline-style
 * per DESIGN_SYSTEM.md's Tabs spec, matching FinanceNav's own pattern. The
 * selected week carries across tabs via ?week=.
 *
 * Room Board, Room Ratios and Attendance Roll predate this redesign and
 * aren't part of the brief's three tabs, but stay reachable (never remove
 * existing routes/functionality) as small secondary links on the right. */
export function RosterNav({ weekStartDate, roomId, costs = false }: { weekStartDate: string; roomId?: string | null; /** Staff costs tab (admin logins only, checked on the server). */ costs?: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The page's own (already snapped, NZ) week, and the selected room — from
  // the page when it checks rooms itself, otherwise passed straight through
  // from the URL so it survives a visit to a tab that doesn't filter by room.
  const week = weekStartDate;
  const room = roomId !== undefined ? roomId : searchParams?.get("room") || null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10">
      <nav className="flex flex-wrap gap-1 overflow-x-auto" role="tablist" aria-label="Roster sections">
        {[...ROSTER_TABS, ...(costs ? [{ label: "Staff costs", href: "/roster/costs" }] : [])].map((tab) => {
          const active = isActive(pathname ?? "", tab.href);
          return (
            <Link
              key={tab.href}
              href={rosterHref(tab.href, week, room)}
              role="tab"
              aria-selected={active}
              className={cn(
                "shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors",
                active ? "border-charcoal text-charcoal" : "border-transparent text-charcoal/50 hover:text-charcoal"
              )}
            >
              {tab.href === "/roster/costs" && <LockIcon className="-mt-0.5 mr-1.5 inline h-3.5 w-3.5" />}
              {tab.label}
            </Link>
          );
        })}
      </nav>
      <div className="mb-1 flex shrink-0 flex-wrap gap-3 text-xs font-medium text-charcoal/40">
        <Link href={rosterHref("/roster/board", week, room)} className="hover:text-charcoal">
          Room board
        </Link>
        <Link href={`/roster/ratios?week=${week}`} className="hover:text-charcoal">
          Room ratios
        </Link>
        <Link href={rosterHref("/roster/attendance-roll", week, room)} className="hover:text-charcoal">
          Attendance roll
        </Link>
      </div>
    </div>
  );
}
