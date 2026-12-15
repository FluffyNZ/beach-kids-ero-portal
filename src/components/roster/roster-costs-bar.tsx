"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setShowCosts } from "@/lib/actions/staff-costs";
import { rosterHref } from "@/lib/roster-links";
import { LockIcon } from "@/components/icons";

/** The weekly roster's Show costs switch (admin logins only; off by
 * default, remembered in this browser). Turning it off reloads the roster
 * without any costs in it. Never printed. */
export function RosterCostsBar({ on, weekStartDate, roomId }: { on: boolean; weekStartDate: string; roomId: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toggle = () =>
    startTransition(async () => {
      setError(null);
      const res = await setShowCosts(!on);
      if (!res.ok) setError(res.error ?? "Couldn't change that.");
      router.refresh();
    });
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 print:hidden" data-costs-bar>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          onClick={toggle}
          disabled={pending}
          className="flex items-center gap-2 rounded-lg text-sm font-semibold text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 disabled:opacity-60"
          data-show-costs
        >
          <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${on ? "bg-lilac-700" : "bg-charcoal/20"}`} aria-hidden="true">
            <span className={`absolute h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
          </span>
          <LockIcon className="h-3.5 w-3.5" />
          Show costs
        </button>
        <span className="text-xs text-charcoal/60">{on ? "Whole centre · Management only · Not printed or shared" : "Estimated wages, for management only"}</span>
      </div>
      <Link href={rosterHref("/roster/costs", weekStartDate, roomId)} className="btn-secondary px-3 py-1.5 text-sm" data-cost-breakdown>
        Cost breakdown →
      </Link>
      {error && <p className="w-full text-sm text-status-action">{error}</p>}
    </div>
  );
}
