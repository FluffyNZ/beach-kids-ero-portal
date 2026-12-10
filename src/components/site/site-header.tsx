"use client";

import Link from "next/link";
import { useState } from "react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

export const SITE_NAV = [
  { href: "#platform", label: "Platform" },
  { href: "#learning", label: "Learning & whānau" },
  { href: "#pricing", label: "Pricing" },
  { href: "#story", label: "Our story" },
];

/** Public site header. "Staff sign in" and "Book a demo" stay visible at
 * every width — on a phone the logo shrinks to its symbol to make room,
 * and the section links move into the menu. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-charcoal/10 bg-canvas/90 backdrop-blur supports-[backdrop-filter]:bg-canvas/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-8">
        <a href="#top" aria-label="Earlydesk, back to top" className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40">
          <span className="sm:hidden">
            <Logo variant="icon" height={30} decorative />
          </span>
          <span className="hidden sm:block">
            <Logo variant="full" height={26} decorative />
          </span>
        </a>

        <nav aria-label="Main" className="ml-6 hidden items-center gap-0.5 lg:flex">
          {SITE_NAV.map((n) => (
            <a key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm font-medium text-charcoal/80 hover:bg-charcoal/5 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40">
              {n.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Link href="/login" className="btn-secondary min-h-[44px] whitespace-nowrap px-3 sm:px-4" data-staff-sign-in>
            Staff sign in
          </Link>
          <a href="#demo" className="btn-primary min-h-[44px] whitespace-nowrap px-3 sm:px-4">
            Book a demo
          </a>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="site-mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-charcoal hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 lg:hidden"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      <div id="site-mobile-menu" hidden={!open} className={cn("border-t border-charcoal/10 bg-canvas px-5 pb-5 pt-2 lg:hidden")}>
        <nav aria-label="Main (mobile)" className="flex flex-col">
          {SITE_NAV.map((n) => (
            <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="flex min-h-[48px] items-center border-b border-charcoal/10 text-base font-medium text-charcoal">
              {n.label}
            </a>
          ))}
        </nav>
        <a href="#demo" onClick={() => setOpen(false)} className="btn-primary mt-4 min-h-[48px] w-full text-base">
          Book a demo
        </a>
      </div>
    </header>
  );
}
