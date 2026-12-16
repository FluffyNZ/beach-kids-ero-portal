/* eslint-disable @next/next/no-img-element -- short-lived signed photo addresses, not optimisable */
import Link from "next/link";
import { ChevronRightIcon } from "@/components/icons";
import type { DayChild } from "@/lib/my/day";
import { cn, initials } from "@/lib/utils";

/** One child on the day list: photo or initials, booked hours, and anything
 * staff must know before the child is in their care. The whole row opens
 * the child's card. */
export function ChildRow({ child, photoUrl }: { child: DayChild; photoUrl: string | null }) {
  return (
    <li>
      <Link
        href={`/my/children/${child.id}`}
        className="flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-charcoal/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40"
      >
        {photoUrl ? (
          <img src={photoUrl} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-sm font-semibold text-charcoal/70">
            {initials(child.name)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-charcoal">{child.name}</span>
          <span className="block text-sm text-charcoal/70">{child.hours}</span>
          {(child.allergy.text || child.restricted || child.noInformation || child.dietary || child.ownSunblock) && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {child.allergy.text && <Flag tone={child.allergy.tone === "alert" ? "action" : "attention"}>{child.allergy.text}</Flag>}
              {child.restricted && <Flag tone="action">Collection restriction</Flag>}
              {child.noInformation && <Flag tone="action">Information restriction</Flag>}
              {child.dietary && <Flag tone="neutral">Diet: {child.dietary}</Flag>}
              {child.ownSunblock && <Flag tone="neutral">Own sunblock</Flag>}
            </span>
          )}
        </span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
      </Link>
    </li>
  );
}

const FLAG: Record<"action" | "attention" | "neutral", string> = {
  action: "bg-status-actionBg",
  attention: "bg-status-attentionBg",
  neutral: "bg-charcoal/[0.06]",
};

export function Flag({ tone, children }: { tone: "action" | "attention" | "neutral"; children: React.ReactNode }) {
  return <span className={cn("inline-block max-w-full break-words rounded-md px-2 py-0.5 text-xs font-medium text-charcoal", FLAG[tone])}>{children}</span>;
}
