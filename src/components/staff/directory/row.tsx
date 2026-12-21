"use client";

import Link from "next/link";
import { StaffAvatar } from "../staff-avatar";
import { AwardIcon, BookOpenIcon, CalendarIcon, CheckCircleIcon, ChevronDownIcon, ClockIcon, DocumentIcon, DotsIcon, PersonIcon, StaffIcon } from "@/components/icons";
import { getRoomColorClasses } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { LinkMenu } from "./menu";
import { daysWords, longDate, shortDate } from "./format";
import type { DirectoryStaff } from "./types";

/** Desktop columns (the prototype's widths); tablets drop Employment into the role line; phones stack. */
export const ROW_GRID =
  "lg:grid lg:grid-cols-[minmax(170px,1.6fr)_minmax(100px,.9fr)_minmax(110px,1fr)_minmax(140px,1.05fr)_80px] xl:grid-cols-[minmax(196px,1.72fr)_minmax(105px,.82fr)_minmax(108px,.87fr)_minmax(121px,.94fr)_minmax(149px,1.13fr)_80px] lg:gap-3 lg:pl-[22px] lg:pr-[18px]";

export function RoomLabel({ name, color, muted }: { name: string | null; color: string | null; muted?: boolean }) {
  if (!name) return <span className="text-charcoal/55">{muted ? "No room" : "No room"}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", getRoomColorClasses(color).chip)} />
      <span className="min-w-0 break-words">{name}</span>
    </span>
  );
}

const profileHref = (id: string, tab?: string) => (tab ? `/staff/${id}?tab=${tab}` : `/staff/${id}`);

/** The ⋯ shortcuts: each opens a part of the existing profile (which checks access itself; Leave only shows to logins that have it). */
export function rowMenuItems(id: string) {
  return [
    { key: "profile", label: "Open profile", href: profileHref(id), icon: <PersonIcon className="h-[18px] w-[18px]" /> },
    { key: "roster", label: "Schedule & availability", href: profileHref(id, "roster"), icon: <CalendarIcon className="h-[18px] w-[18px]" /> },
    { key: "leave", label: "Leave", href: profileHref(id, "leave"), icon: <BookOpenIcon className="h-[18px] w-[18px]" /> },
    { key: "documents", label: "Documents", href: profileHref(id, "documents"), icon: <DocumentIcon className="h-[18px] w-[18px]" /> },
    { key: "qualifications", label: "Qualifications", href: profileHref(id, "qualifications"), icon: <AwardIcon className="h-[18px] w-[18px]" /> },
    { key: "employment", label: "Employment", href: profileHref(id, "employment"), icon: <StaffIcon className="h-[18px] w-[18px]" /> },
  ];
}

const pill = "inline-flex min-h-[27px] items-center gap-[5px] whitespace-nowrap rounded-lg px-[9px] py-1 text-[13px] font-semibold";

/** What the Documents cell says (desktop and phone wording), and its spoken summary. */
function documentsSummary(p: DirectoryStaff) {
  const n = p.missingRequired.length;
  const next = p.renewals.find((r) => r.days >= 0) ?? null;
  const expired = p.renewals.filter((r) => r.days < 0).length;
  const parts = [
    n ? `${n} missing required ${n === 1 ? "document" : "documents"}` : "Required documents on file",
    expired ? `${expired} expired` : null,
    next ? `renewal due ${longDate(next.date)}` : null,
  ].filter(Boolean);
  return { n, next, expired, spoken: parts.join(", ") };
}

export function StaffRowView({
  person: p,
  expanded,
  onToggle,
  onNavigate,
}: {
  person: DirectoryStaff;
  expanded: boolean;
  onToggle: () => void;
  onNavigate: () => void;
}) {
  const detailId = `staff-detail-${p.id}`;
  const { n, next, expired, spoken } = documentsSummary(p);
  const former = p.status === "former";
  const chev = <ChevronDownIcon className={cn("h-3.5 w-3.5 transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />;
  const contract = p.contractLabel ?? "Employment not recorded";

  return (
    <div role="rowgroup" data-staff-row={p.id} data-missing-required={n} data-renewals={p.renewals.length}>
      <div
        role="row"
        className={cn(
          "relative grid grid-cols-[minmax(0,1fr)_44px] items-center gap-x-1.5 gap-y-0.5 border-t border-[#E6E4E9] py-3 pl-3.5 pr-2 text-[14.5px] leading-[1.35] transition-colors hover:bg-[#FBFAFE] motion-reduce:transition-none lg:min-h-[75px] lg:py-[11px]",
          expanded && "bg-[#FBFAFE]",
          ROW_GRID
        )}
      >
        {/* Staff member */}
        <div role="cell" className="flex min-w-0 items-start gap-3 lg:items-center lg:gap-[13px]">
          <StaffAvatar fullName={p.fullName} photoUrl={p.photoUrl} size="list" decorative />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <Link
              href={profileHref(p.id)}
              onClick={onNavigate}
              className="rounded text-base font-semibold tracking-[-0.01em] text-charcoal after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
              data-staff-name
            >
              {p.fullName}
            </Link>
            <p className="mt-0.5 text-[13.5px] text-charcoal/65">
              {p.role ?? "Role not recorded"}
              {p.qualification && <span className="lg:hidden"> · {p.qualification.label}</span>}
              {contract !== p.role && <span className="hidden lg:inline xl:hidden"> · {contract}</span>}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-charcoal/65 lg:hidden" data-phone-line>
              <span className="text-charcoal">
                <RoomLabel name={p.roomName} color={p.roomColor} />
              </span>
              <span aria-hidden="true">·</span>
              <span>{contract}</span>
            </p>
          </div>
        </div>

        {/* Room */}
        <div role="cell" className="hidden lg:block">
          <RoomLabel name={p.roomName} color={p.roomColor} />
        </div>

        {/* Employment */}
        <div role="cell" className={cn("hidden xl:block", !p.contractLabel && "text-charcoal/55")}>
          {p.contractLabel ?? "Not recorded"}
        </div>

        {/* Qualification */}
        <div role="cell" className="relative z-10 hidden min-w-0 flex-col items-start justify-center lg:flex">
          {p.qualification ? (
            <Link
              href={profileHref(p.id, "qualifications")}
              onClick={onNavigate}
              className="inline-flex min-h-[32px] items-center rounded text-[14px] text-charcoal underline-offset-[3px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
              aria-label={`${p.fullName}, qualifications, ${p.qualification.label}`}
              data-qual-link
            >
              {p.qualification.label}
            </Link>
          ) : (
            <span className="text-charcoal/45" aria-label="No teaching qualification shown">
              —
            </span>
          )}
          {p.review && (
            <span className={cn("whitespace-nowrap text-[12.5px] font-medium", p.review.days < 0 ? "text-status-action" : "text-[#8D5406]")} data-review>
              {p.review.days < 0 ? "Review overdue" : `Review due ${shortDate(p.review.date)}`}
            </span>
          )}
        </div>

        {/* Documents */}
        <div role="cell" className="relative z-10 col-span-2 row-start-2 min-w-0 pl-[52px] lg:col-span-1 lg:row-start-auto lg:pl-0">
          {former ? (
            <span className="text-[14px] text-charcoal/55">Former staff</span>
          ) : (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              aria-controls={detailId}
              aria-label={`${p.fullName}, ${spoken}`}
              className="group flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 lg:flex-col lg:items-start lg:justify-center lg:gap-[3px]"
              data-docs
            >
              {n > 0 && (
                <span className={cn(pill, "bg-[#FFF3DF] text-[#8D5406] group-hover:shadow-[inset_0_0_0_1px_currentColor]")} data-docs-missing>
                  <DocumentIcon className="h-[15px] w-[15px] max-lg:hidden" />
                  <span>
                    {n} <span className="lg:hidden">{n === 1 ? "doc " : "docs "}</span>missing
                  </span>
                  {chev}
                </span>
              )}
              {expired > 0 && (
                <span className={cn(pill, "bg-status-actionBg text-status-action group-hover:shadow-[inset_0_0_0_1px_currentColor]")} data-docs-expired>
                  <ClockIcon className="h-[15px] w-[15px] max-lg:hidden" />
                  {expired === 1 ? "Expired" : `${expired} expired`}
                  {chev}
                </span>
              )}
              {next && (
                <span className={cn(pill, "bg-lilac-100 text-[#554396] group-hover:shadow-[inset_0_0_0_1px_currentColor]")} data-docs-due>
                  <ClockIcon className="h-[15px] w-[15px] max-lg:hidden" />
                  Due {shortDate(next.date)}
                  {chev}
                </span>
              )}
              {p.review && (
                <span className={cn(pill, "lg:hidden", p.review.days < 0 ? "bg-status-actionBg text-status-action" : "bg-[#FFF3DF] text-[#8D5406]")} data-docs-review>
                  {p.review.days < 0 ? "Review overdue" : `Review due ${shortDate(p.review.date)}`}
                </span>
              )}
              {n === 0 && p.renewals.length === 0 && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-charcoal/65 group-hover:underline lg:pl-[5px] lg:text-[14px]" data-docs-ok>
                  <CheckCircleIcon className="h-4 w-4 text-[#326C5A] lg:h-[17px] lg:w-[17px]" />
                  <span className="lg:hidden">Documents on file</span>
                  <span className="hidden lg:inline">On file</span>
                </span>
              )}
            </button>
          )}
        </div>

        {/* Actions */}
        <div role="cell" className="relative z-10 col-start-2 row-start-1 flex justify-end gap-[3px] self-start max-lg:-mt-1.5 lg:col-start-auto lg:row-start-auto lg:self-center">
          <Link
            href={profileHref(p.id, "roster")}
            onClick={onNavigate}
            className="hidden h-9 w-9 items-center justify-center rounded-[9px] text-charcoal/60 transition-colors hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 lg:flex"
            aria-label={`Schedule and availability for ${p.fullName}`}
            title="Schedule & availability"
            data-row-schedule
          >
            <CalendarIcon className="h-[19px] w-[19px]" />
          </Link>
          <LinkMenu
            title={p.fullName}
            items={rowMenuItems(p.id)}
            trigger={<DotsIcon className="h-[19px] w-[19px]" />}
            buttonClassName="flex h-11 w-11 items-center justify-center rounded-[9px] text-charcoal/60 transition-colors hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 aria-expanded:bg-lilac-100 aria-expanded:text-lilac-700 lg:h-9 lg:w-9"
            buttonLabel={`Actions for ${p.fullName}`}
            buttonTitle="More actions"
            dataAttr={{ "data-row-menu": p.id }}
            onNavigate={onNavigate}
          />
        </div>
      </div>

      {expanded && !former && <RowDetail person={p} id={detailId} onNavigate={onNavigate} />}
    </div>
  );
}

function Line({ icon, tone = "lilac", title, sub, kind }: { icon: React.ReactNode; tone?: "lilac" | "amber" | "red" | "green"; title: string; sub?: string; kind: string }) {
  return (
    <div className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0" data-detail-line={kind}>
      <span
        className={cn(
          "grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[10px]",
          tone === "amber" ? "bg-[#FFF3DF] text-[#8D5406]" : tone === "red" ? "bg-status-actionBg text-status-action" : tone === "green" ? "bg-[#EAF6EF] text-[#326C5A]" : "bg-lilac-100 text-lilac-700"
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="text-[14px] font-semibold text-charcoal">{title}</p>
        {sub && <p className="text-[14px] text-charcoal/65">{sub}</p>}
      </div>
    </div>
  );
}

/** What sits under a row when its Documents status is opened: every renewal (overdue first), every missing
 * required document by name, the qualification review, then optional details, kept apart. Only names and
 * dates already on the page; no document itself is loaded. */
function RowDetail({ person: p, id, onNavigate }: { person: DirectoryStaff; id: string; onNavigate: () => void }) {
  const n = p.missingRequired.length;
  const ic = "h-5 w-5";
  return (
    <div id={id} className="bg-[#FBFAFE] px-3 pb-3.5 lg:pb-4 lg:pl-[76px] lg:pr-5" data-staff-detail={p.id}>
      <div className="rounded-xl border border-[#E5E0F0] bg-white px-3.5 py-3 lg:flex lg:items-center lg:justify-between lg:gap-5 lg:px-[19px] lg:py-[17px]">
        <div className="min-w-0 flex-1">
          <div className="divide-y divide-[#E6E4E9]">
          {p.renewals.map((r) => (
            <Line
              key={`${r.label}-${r.date}`}
              kind="renewal"
              icon={<ClockIcon className={ic} />}
              tone={r.days < 0 ? "red" : "lilac"}
              title={r.label}
              sub={r.days < 0 ? `Expired ${longDate(r.date)} · ${daysWords(r.days)} ago` : r.days === 0 ? `Expires today, ${longDate(r.date)}` : `Renew by ${longDate(r.date)}`}
            />
          ))}
          {n > 0 ? (
            <Line kind="missing" icon={<DocumentIcon className={ic} />} tone="amber" title={n === 1 ? "Required document missing" : "Required documents missing"} sub={p.missingRequired.join(" · ")} />
          ) : (
            <Line kind="on-file" icon={<CheckCircleIcon className={ic} />} tone="green" title="All required documents on file" sub="On file means the records are present. It doesn't confirm a safety check." />
          )}
          {p.review && (
            <Line
              kind="review"
              icon={<AwardIcon className={ic} />}
              tone={p.review.days < 0 ? "red" : "amber"}
              title={p.review.days < 0 ? "Qualification review overdue" : "Qualification review due"}
              sub={p.review.days < 0 ? `Was due ${longDate(p.review.date)}` : longDate(p.review.date)}
            />
          )}
          </div>
          {p.optionalMissing.length > 0 && (
            <div className="mt-2.5 border-t border-dashed border-[#E6E4E9] pt-2.5" data-optional>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-charcoal/50">Optional</p>
              <p className="mt-1 text-[14px] text-charcoal/70">
                <span className="font-medium text-charcoal">Details not recorded: </span>
                {p.optionalMissing.join(" · ")}
              </p>
            </div>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-2 lg:mt-0 lg:shrink-0">
          <Link href={profileHref(p.id, "documents")} onClick={onNavigate} className="btn-secondary min-h-[44px] w-full rounded-xl px-4 text-sm font-semibold lg:w-auto" data-open-documents>
            Open documents
          </Link>
          {(p.review || p.renewals.some((r) => r.label === "Practising certificate")) && (
            <Link href={profileHref(p.id, "qualifications")} onClick={onNavigate} className="btn-secondary min-h-[44px] w-full rounded-xl px-4 text-sm font-semibold lg:w-auto" data-open-qualifications>
              Open qualifications
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
