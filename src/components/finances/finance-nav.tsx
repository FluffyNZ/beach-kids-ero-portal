"use client";

import { useEffect, useRef, useState } from "react";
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
  { label: "Weekly fees", short: "Weekly", href: "/finances/fees" },
  { label: "Family accounts", short: "Families", href: "/finances/clients" },
  { label: "Invoices", href: "/finances/invoices" },
  { label: "Payments", href: "/finances/payments" },
] as const;

/** Used less often: under More, so the four everyday tabs stay in view (p210). */
export const FEES_MORE = [
  { label: "Statements", href: "/finances/statements", hint: "Send or print a family's statement" },
  { label: "FamilyBoost", href: "/finances/familyboost", hint: "Quarterly statements for whānau claims" },
  { label: "Fee settings", href: "/finances/fees/settings", hint: "Where each fee setting lives" },
  { label: "Starting balances", href: "/finances/transition", hint: "Set-up: balances from before Earlydesk" },
] as const;

export const FEES_PATHS: string[] = [...FEES_SECTIONS, ...FEES_MORE].map((s) => s.href);

export function isFeesPath(pathname: string): boolean {
  return FEES_PATHS.some((href) => pathname === href || pathname.startsWith(`${href}/`));
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/finances") return pathname === "/finances";
  // Fee settings sits under /finances/fees but belongs to More, not Weekly fees.
  if (href === "/finances/fees" && FEES_MORE.some((m) => pathname === m.href || pathname.startsWith(`${m.href}/`))) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const TAB = "-mb-px block whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal sm:px-3 sm:text-sm";
const TAB_ON = "border-lilac-600 text-charcoal";
const TAB_OFF = "border-transparent text-charcoal/70 hover:border-charcoal/20 hover:text-charcoal";

/** The More tab: a small menu. It's placed against the screen, not the tab strip, because the strip scrolls sideways on a phone and would clip it. */
function MoreMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const current = FEES_MORE.find((m) => isActive(pathname, m.href));
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    // Stays under its button while the page scrolls or the window changes size; closes if the button leaves the screen.
    const follow = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) setOpen(false);
      else place(r);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("resize", follow); window.removeEventListener("scroll", follow, true); };
  }, [open]);
  useEffect(() => setOpen(false), [pathname]);
  const place = (r: DOMRect) => setAt((was) => { const next = { top: Math.round(r.bottom + 6), right: Math.round(Math.max(8, window.innerWidth - r.right)) }; return was && was.top === next.top && was.right === next.right ? was : next; });
  function toggle() {
    const r = button.current?.getBoundingClientRect();
    if (r) place(r);
    setOpen((o) => !o);
  }
  return (
    <li>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-current={current ? "page" : undefined} data-fees-more onClick={toggle} className={cn(TAB, current ? TAB_ON : TAB_OFF)}>
        {current ? current.label : "More"} <span aria-hidden="true">▾</span>
      </button>
      {open && at && (
        <div ref={menu} role="menu" aria-label="More fees pages" style={{ top: at.top, right: at.right }} className="fixed z-40 w-[min(19rem,calc(100vw-1rem))] rounded-2xl border border-charcoal/10 bg-white p-1.5 shadow-lg" data-fees-more-menu>
          {FEES_MORE.map((m) => (
            <Link key={m.href} href={m.href} role="menuitem" aria-current={isActive(pathname, m.href) ? "page" : undefined} onClick={() => setOpen(false)} className={cn("block rounded-xl px-3 py-2 hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none", isActive(pathname, m.href) && "bg-lilac-50")}>
              <span className="block text-sm font-semibold text-charcoal">{m.label}</span>
              <span className="block text-xs text-charcoal/70">{m.hint}</span>
            </Link>
          ))}
        </div>
      )}
    </li>
  );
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
      <ul className={cn("flex min-w-max", fees ? "gap-0 sm:gap-1" : "gap-1")}>
        {sections.map((s) => {
          const active = isActive(pathname, s.href);
          return (
            <li key={s.href}>
              <Link
                href={s.href}
                aria-current={active ? "page" : undefined}
                className={cn(TAB, active ? TAB_ON : TAB_OFF)}
              >
                {"short" in s ? (
                  <>
                    {/* A shorter name on a phone or tablet so all the tabs fit without scrolling sideways. */}
                    <span className="lg:hidden" aria-hidden="true">{s.short}</span>
                    <span className="sr-only lg:not-sr-only">{s.label}</span>
                  </>
                ) : (
                  s.label
                )}
              </Link>
            </li>
          );
        })}
        {fees && <MoreMenu pathname={pathname} />}
      </ul>
    </nav>
  );
}
