// Small shared pieces for professional growth screens.
import Link from "next/link";
import { BookOpenIcon, CalendarIcon, CapIcon, ChatIcon, ChevronRightIcon, LinkIcon, NoteIcon, PaperclipIcon, PeopleIcon } from "@/components/icons";
import { cn, initials } from "@/lib/utils";
import { nzDateShort } from "@/lib/growth/constants";

export const growthCard = "rounded-[1.25rem] border border-charcoal/10 bg-white";

/** The coloured square beside a piece of work: what kind it is at a glance. */
export function WorkTile({ workType, kind, className }: { workType: string; kind?: string | null; className?: string }) {
  const tone =
    workType === "observation"
      ? "bg-status-readyBg text-[#2F6B4A]"
      : workType === "planning" || kind === "file"
        ? "bg-[#FBEFD9] text-[#9A6412]"
        : workType === "professional_learning"
          ? "bg-lilac-50 text-lilac-700"
          : "bg-lilac-50 text-lilac-700";
  const Icon =
    workType === "observation" || workType === "follow_up"
      ? ChatIcon
      : workType === "professional_learning"
        ? CapIcon
        : workType === "learning_story" || workType === "reflection"
          ? BookOpenIcon
          : kind === "file" || workType === "planning"
            ? PaperclipIcon
            : kind === "link"
              ? LinkIcon
              : kind === "reference"
                ? CalendarIcon
                : NoteIcon;
  return (
    <span aria-hidden="true" className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", tone, className)}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

export function Avatar({ name, size = "md", tone = "lilac" }: { name: string; size?: "sm" | "md" | "lg"; tone?: "lilac" | "green" }) {
  const s = size === "lg" ? "h-14 w-14 text-lg" : size === "sm" ? "h-9 w-9 text-xs" : "h-11 w-11 text-sm";
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold", s, tone === "green" ? "bg-status-readyBg text-[#2F6B4A]" : "bg-lilac-100 text-lilac-700")}>
      {initials(name)}
    </span>
  );
}

/** "Jamie and Rochelle": who can read something, always visible. */
export function AudienceChip({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-lilac-50 px-3 py-1 text-sm font-medium text-lilac-700", className)} data-audience-chip>
      <PeopleIcon className="h-4 w-4" />
      {label}
    </span>
  );
}

export type WorkRowData = { id: string; title: string; typeLabel: string; workType: string; kind: string; workDate: string; meta: string[]; href: string };

/** One row of work: tile, title, type · who · replies, date, chevron. */
export function WorkRow({ row, compact = false }: { row: WorkRowData; compact?: boolean }) {
  return (
    <li>
      <Link
        href={row.href}
        className="group flex min-h-[64px] items-center gap-4 rounded-xl py-3.5 outline-none hover:bg-charcoal/[0.02] focus-visible:ring-2 focus-visible:ring-lilac-700"
        data-work-row={row.id}
      >
        <WorkTile workType={row.workType} kind={row.kind} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[1.02rem] font-semibold text-charcoal">{row.title}</span>
          <span className="block truncate text-sm text-charcoal/65">{[row.typeLabel, ...row.meta].filter(Boolean).join(" · ")}</span>
        </span>
        {!compact && <span className="hidden shrink-0 text-sm text-charcoal/65 sm:block">{nzDateShort(row.workDate)}</span>}
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/45 group-hover:text-charcoal/70" />
      </Link>
    </li>
  );
}

/** A tappable row in a side card (Goals, Reflections, Annual review…). */
export function NavRow({ icon, label, href, onClick, detail, data }: { icon: React.ReactNode; label: string; href?: string; onClick?: () => void; detail?: string; data?: string }) {
  const inner = (
    <>
      <span className="text-charcoal/70">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-charcoal">{label}</span>
        {detail && <span className="block truncate text-sm text-charcoal/60">{detail}</span>}
      </span>
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/45" />
    </>
  );
  const cls = "flex min-h-[56px] w-full items-center gap-3.5 py-3 text-left outline-none hover:bg-charcoal/[0.02] focus-visible:ring-2 focus-visible:ring-lilac-700 rounded-lg";
  return href ? (
    <Link href={href} className={cls} data-nav-row={data}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls} data-nav-row={data}>
      {inner}
    </button>
  );
}

/** An honest empty, loading or unavailable state. */
export function GrowthNotice({ title, body, tone = "neutral", action }: { title: string; body?: string; tone?: "neutral" | "setup" | "denied"; action?: React.ReactNode }) {
  return (
    <div className={cn(growthCard, "px-5 py-6 text-center sm:px-8")} data-growth-notice={tone}>
      <p className="font-semibold text-charcoal">{title}</p>
      {body && <p className="mx-auto mt-1.5 max-w-prose text-sm text-charcoal/70">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
