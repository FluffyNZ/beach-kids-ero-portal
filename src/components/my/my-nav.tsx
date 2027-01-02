"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarIcon, HomeIcon, PhotosIcon, RosterIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const BASE_ITEMS = [
  { href: "/my", label: "My day", icon: HomeIcon, match: (p: string) => p === "/my" || p.startsWith("/my/children") || p.startsWith("/my/reviews") || p.startsWith("/my/updates") },
  { href: "/my/roster", label: "Roster", icon: RosterIcon, match: (p: string) => p.startsWith("/my/roster") },
  { href: "/my/leave", label: "Leave", icon: CalendarIcon, match: (p: string) => p.startsWith("/my/leave") },
];
// Moments (Photos stage 3): only for logins given photo access.
const MOMENTS = { href: "/my/moments", label: "Moments", icon: PhotosIcon, match: (p: string) => p.startsWith("/my/moments") };

/** The three kaiako pages: a row of tabs on a wide screen, a thumb-sized
 * bar along the bottom on a phone. */
export function MyNav({ placement, moments = false }: { placement: "top" | "bottom"; moments?: boolean }) {
  const pathname = usePathname() ?? "";
  const ITEMS = moments ? [...BASE_ITEMS.slice(0, 1), MOMENTS, ...BASE_ITEMS.slice(1)] : BASE_ITEMS;
  if (placement === "top") {
    return (
      <nav aria-label="Kaiako pages" className="hidden items-center gap-1 sm:flex">
        {ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium text-charcoal/70 hover:bg-charcoal/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40",
                active && "bg-lilac-100 text-charcoal"
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }
  return (
    <nav
      aria-label="Kaiako pages"
      className={cn("fixed inset-x-0 bottom-0 z-20 grid border-t border-charcoal/10 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden print:hidden", ITEMS.length === 4 ? "grid-cols-4" : "grid-cols-3")}
    >
      {ITEMS.map((item) => {
        const active = item.match(pathname);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs font-medium text-charcoal/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40",
              active && "text-charcoal"
            )}
          >
            <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-lilac-100")}>
              <Icon className="h-5 w-5" />
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
