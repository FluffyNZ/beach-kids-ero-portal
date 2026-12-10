"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { label: "Order list", href: "/stock-orders" },
  { label: "Stock list", href: "/stock-orders/stock-list" },
  { label: "Stocktake", href: "/stock-orders/stocktake" },
  { label: "Suppliers", href: "/stock-orders/suppliers" },
] as const;

/** Stock Orders' own nav — each tab is a real page, underline style like the Roster's. */
export function StockNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto border-b border-charcoal/10 px-4 sm:mx-0 sm:px-0" aria-label="Stock Orders sections">
      {TABS.map((tab) => {
        const active = tab.href === "/stock-orders" ? pathname === "/stock-orders" : pathname === tab.href || pathname.startsWith(tab.href + "/");
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors",
              active ? "border-charcoal text-charcoal" : "border-transparent text-charcoal/50 hover:text-charcoal"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
