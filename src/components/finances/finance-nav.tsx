"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Finance: money in and out of the centre as a whole. Outgoings live
 * under Income (money in and out). */
export const FINANCE_SECTIONS = [
  { label: "Overview", href: "/finances" },
  { label: "Funding", href: "/finances/funding" },
  { label: "Match expenses", href: "/finances/match-expenses" },
  { label: "Budgets", href: "/finances/budgets" },
  { label: "Income", href: "/finances/income" },
  { label: "Connections", href: "/finances/xero" },
] as const;

/** Fees: everything about what families owe and pay. These pages keep
 * their original /finances/... addresses so existing links still work;
 * they're grouped under the Fees sidebar item instead. */
export const FEES_SECTIONS = [
  { label: "Overview", href: "/finances/fees" },
  { label: "Family accounts", href: "/finances/clients" },
  { label: "Invoices", href: "/finances/invoices" },
  { label: "Statements", href: "/finances/statements" },
  { label: "FamilyBoost", href: "/finances/familyboost" },
  { label: "Match payments", href: "/finances/payments" },
  { label: "Starting balances", href: "/finances/transition" },
] as const;

export const FEES_PATHS = FEES_SECTIONS.map((s) => s.href);

export function isFeesPath(pathname: string): boolean {
  return FEES_PATHS.some((href) => pathname === href || pathname.startsWith(`${href}/`));
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/finances") return pathname === "/finances";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Section tabs at the top of every Fees and Finance page — Fees tabs on
 * fee pages, Finance tabs everywhere else. Each section is its own page. */
export function FinanceNav() {
  const pathname = usePathname() ?? "";
  const fees = isFeesPath(pathname);
  const sections = fees ? FEES_SECTIONS : FINANCE_SECTIONS;
  const navRef = useRef<HTMLElement>(null);
  // On a phone the tabs scroll sideways — keep the current one in view.
  useEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const nav = navRef.current;
    if (el && nav && (el.offsetLeft + el.offsetWidth > nav.scrollLeft + nav.clientWidth || el.offsetLeft < nav.scrollLeft)) {
      nav.scrollLeft = Math.max(0, el.offsetLeft - 16);
    }
  }, [pathname]);
  return (
    <nav ref={navRef} aria-label={fees ? "Fees sections" : "Finance sections"} className="-mx-4 overflow-x-auto border-b border-charcoal/10 px-4 md:mx-0 md:px-0 print:hidden">
      <ul className="flex min-w-max gap-1">
        {sections.map((s) => {
          const active = isActive(pathname, s.href);
          return (
            <li key={s.href}>
              <Link
                href={s.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal",
                  active ? "border-lilac-600 text-charcoal" : "border-transparent text-charcoal/70 hover:border-charcoal/20 hover:text-charcoal"
                )}
              >
                {s.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
