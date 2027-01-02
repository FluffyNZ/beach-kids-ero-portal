import Link from "next/link";
import { StatusPill } from "@/components/ui/status-pill";
import { ChevronRightIcon, ClockIcon, DocumentIcon, EditIcon, PersonIcon, ShieldCheckIcon, CheckCircleIcon, AlertIcon, CalendarIcon } from "@/components/icons";
import { ProfileTargetButton } from "./profile-nav";
import { cn } from "@/lib/utils";
import type { AttentionIcon, AttentionItem, DayCard, UpcomingLeave } from "@/lib/staff-profile/overview";
import { hoursText, leaveDates } from "@/lib/staff-profile/overview";

const ICON: Record<AttentionIcon, (p: { className?: string }) => JSX.Element> = {
  document: DocumentIcon,
  clock: ClockIcon,
  shield: ShieldCheckIcon,
  person: PersonIcon,
  check: CheckCircleIcon,
  info: AlertIcon,
};
const ICON_BG: Record<AttentionItem["tone"], string> = {
  action: "bg-status-actionBg text-status-action",
  attention: "bg-status-attentionBg text-[#8a5a00]",
  neutral: "bg-lilac-50 text-lilac-700",
};

function Card({ children, className, ...rest }: React.HTMLAttributes<HTMLElement> & { children: React.ReactNode }) {
  return (
    <section className={cn("rounded-[1.25rem] border border-charcoal/10 bg-white", className)} {...rest}>
      {children}
    </section>
  );
}

export type OverviewProps = {
  firstName: string;
  attention: { items: AttentionItem[]; unchecked: string[] };
  week: {
    label: string;
    cards: DayCard[];
    /** null = no roster entered for this week. */
    rosteredHours: number | null;
    status: "draft" | "approved" | null;
    needsReview: boolean;
    minHours: number | null;
    rosterHref: string;
  };
  availability: { lines: string[]; fortnightly: boolean; recorded: boolean; failed: boolean };
  leave: UpcomingLeave[] | null;
  leaveTypeLabel: Record<string, string>;
  growthReview: { date: string; label: string; overdue: boolean } | null;
};

/** The staff profile Overview: what needs doing, this week, and what's coming. */
export function StaffOverviewTab(p: OverviewProps) {
  const { items, unchecked } = p.attention;
  const w = p.week;
  const under = w.rosteredHours !== null && w.minHours !== null && w.rosteredHours < w.minHours;
  return (
    <div className="flex flex-col gap-5" data-staff-overview>
      {/* Needs attention */}
      <Card aria-labelledby="ov-attention" data-ov-attention>
        <div className="flex items-center gap-2.5 px-5 pb-3 pt-5 sm:px-6">
          <h2 id="ov-attention" className="text-lg font-semibold text-charcoal">
            Needs attention
          </h2>
          {items.length > 0 && <span className="rounded-full bg-lilac-100 px-2 py-0.5 text-xs font-semibold text-lilac-700">{items.length}</span>}
        </div>
        {items.length === 0 && unchecked.length === 0 && (
          <p className="flex items-center gap-2 border-t border-charcoal/10 px-5 py-4 text-sm text-charcoal/80 sm:px-6" data-ov-clear>
            <CheckCircleIcon className="h-5 w-5 text-status-ready" />
            Nothing needs attention for {p.firstName} right now.
          </p>
        )}
        {items.length > 0 && (
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
            {items.map((it) => {
              const Icon = ICON[it.icon];
              return (
                <li key={it.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6" data-ov-item={it.key}>
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className={cn("hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex", ICON_BG[it.tone])}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-charcoal">{it.title}</p>
                      <p className="text-sm text-charcoal/70">{it.detail}</p>
                    </div>
                  </div>
                  <ProfileTargetButton target={it.action.target} className="hidden sm:inline-flex">
                    {it.action.label}
                  </ProfileTargetButton>
                  <ProfileTargetButton target={it.action.target} variant="link" className="-mt-1 sm:hidden">
                    {it.action.label}
                    <ChevronRightIcon className="h-4 w-4" />
                  </ProfileTargetButton>
                </li>
              );
            })}
          </ul>
        )}
        {unchecked.length > 0 && (
          <p className="flex items-start gap-2 border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/80 sm:px-6" role="status" data-ov-unchecked>
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-status-attention" />
            Couldn&apos;t check {unchecked.join(" or ")} just now. Refresh the page to try again.
          </p>
        )}
      </Card>

      {/* This week */}
      <Card aria-labelledby="ov-week" data-ov-week>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 sm:px-6">
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <h2 id="ov-week" className="text-lg font-semibold text-charcoal">
              This week
            </h2>
            <span className="text-sm text-charcoal/70">{w.label}</span>
          </div>
          <Link href={w.rosterHref} className="inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]">
            Open roster
            <ChevronRightIcon className="h-4 w-4" />
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 pt-3 sm:px-6" data-ov-hours>
          {w.rosteredHours === null ? (
            <p className="text-sm text-charcoal/80">No roster entered for this week yet.</p>
          ) : (
            <>
              <p className="text-base font-semibold text-charcoal">{hoursText(w.rosteredHours)} rostered</p>
              <StatusPill tone={w.status === "approved" && !w.needsReview ? "ready" : "attention"}>
                {w.status === "approved" ? (w.needsReview ? "Changed since approval" : "Approved") : "Draft"}
              </StatusPill>
            </>
          )}
          {w.minHours !== null && (
            <span className={cn("text-sm", under ? "font-medium text-charcoal" : "text-charcoal/70")}>
              <span aria-hidden="true" className="mr-3 hidden text-charcoal/25 sm:inline">|</span>
              {hoursText(w.minHours)} contracted minimum{under ? ` · ${hoursText(w.minHours - (w.rosteredHours ?? 0))} short` : ""}
            </span>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-2 px-5 pb-5 pt-4 sm:grid-cols-5 sm:gap-2.5 sm:px-6" data-ov-days>
          {w.cards.map((c) => (
            <li
              key={c.date}
              className={cn(
                "flex items-center justify-between rounded-xl border px-4 py-3 sm:block sm:py-3.5",
                c.isToday ? "border-lilac-400/60 bg-lilac-50" : "border-transparent bg-charcoal/[0.035]"
              )}
              aria-current={c.isToday ? "date" : undefined}
              data-ov-day={c.date}
            >
              <p className={cn("text-sm", c.isToday ? "text-lilac-700" : "text-charcoal/70")}>{c.isToday ? `Today · ${c.label}` : c.label}</p>
              <div className="text-right sm:mt-1 sm:text-left">
                {c.shifts.length > 0 ? (
                  c.shifts.map((s, i) => (
                    <p key={i} className={cn("font-semibold", c.isToday ? "text-lilac-700" : "text-charcoal")}>
                      {s.time}
                    </p>
                  ))
                ) : c.leave ? (
                  <p className="font-medium text-charcoal/80">{c.leave}</p>
                ) : (
                  <p className="text-charcoal/55">No shift</p>
                )}
                {c.shifts.length > 0 && c.leave && <p className="text-xs text-charcoal/70">{c.leave}</p>}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 border-t border-charcoal/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6" data-ov-availability>
          <div>
            <p className="font-semibold text-charcoal">Usual availability{p.availability.fortnightly ? " · every 2 weeks" : ""}</p>
            {p.availability.failed ? (
              <p className="text-sm text-charcoal/70">Couldn&apos;t load availability just now.</p>
            ) : p.availability.recorded ? (
              p.availability.lines.map((l) => (
                <p key={l} className="text-sm text-charcoal/70">
                  {l}
                </p>
              ))
            ) : (
              <p className="text-sm text-charcoal/70">Not recorded yet.</p>
            )}
          </div>
          <ProfileTargetButton target={{ kind: "tab", tab: "roster", anchor: "panel-availability", open: "availability" }}>
            <EditIcon className="h-4 w-4" />
            {p.availability.recorded ? "Edit availability" : "Add availability"}
          </ProfileTargetButton>
        </div>
      </Card>

      {/* Coming up */}
      <Card aria-labelledby="ov-coming" data-ov-coming>
        <div className="flex items-baseline justify-between px-5 pb-3 pt-5 sm:px-6">
          <h2 id="ov-coming" className="text-lg font-semibold text-charcoal">
            Coming up
          </h2>
        </div>
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {p.leave === null && <li className="px-5 py-4 text-sm text-charcoal/70 sm:px-6">Couldn&apos;t load leave just now.</li>}
          {p.leave?.map((l) => {
            const [, m, d] = l.start.split("-").map(Number);
            const month = new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString("en-NZ", { month: "short", timeZone: "UTC" });
            return (
              <li key={l.id} className="flex items-center gap-4 px-5 py-3.5 sm:px-6" data-ov-leave={l.id}>
                <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-lilac-50 text-lilac-700">
                  <span className="text-[0.65rem] font-semibold uppercase tracking-wide">{month}</span>
                  <span className="text-lg font-semibold leading-none">{d}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-charcoal">{leaveDates(l.start, l.end)}</p>
                  <p className="text-sm text-charcoal/70">
                    {l.type === "other" ? "Leave" : `${p.leaveTypeLabel[l.type] ?? l.type} leave`}{l.partDay ? ` · ${l.partDay}` : ""}
                  </p>
                </div>
                <StatusPill tone={l.status === "approved" ? "ready" : "attention"}>{l.status === "approved" ? "Approved" : "Waiting for approval"}</StatusPill>
              </li>
            );
          })}
          {p.growthReview && (
            <li className="flex items-center gap-4 px-5 py-3.5 sm:px-6" data-ov-growth>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-lilac-50 text-lilac-700">
                <CalendarIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-charcoal">Professional growth review</p>
                <p className="text-sm text-charcoal/70">{p.growthReview.label}</p>
              </div>
              <ProfileTargetButton target={{ kind: "tab", tab: "growth" }} variant="link">
                View
                <ChevronRightIcon className="h-4 w-4" />
              </ProfileTargetButton>
            </li>
          )}
          {p.leave !== null && p.leave.length === 0 && !p.growthReview && (
            <li className="px-5 py-4 text-sm text-charcoal/70 sm:px-6">No leave or reviews in the next 8 weeks.</li>
          )}
        </ul>
      </Card>
    </div>
  );
}
