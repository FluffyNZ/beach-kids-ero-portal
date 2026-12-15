// Roster → Staff costs: the week, a day and one person. Admin logins only —
// the page checks before any of this is rendered. Server-rendered; nothing
// here is printed (the page hides it from print).
import Link from "next/link";
import type { ReactNode } from "react";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { ChevronRightIcon, LockIcon } from "@/components/icons";
import { formatShortDate, formatTime } from "@/lib/utils";
import { getRoomColorClasses } from "@/lib/constants";
import {
  ENTRY_LABEL,
  formatHours,
  formatMoney,
  formatRate,
  weekdayName,
  type CostDay,
  type CostDayTotal,
  type CostEntry,
  type CostPersonWeek,
  type CostWeek,
  type EntryKind,
} from "@/lib/staff-costs";

export type CostsHref = (p: { week?: string; day?: string | null; staff?: string | null; view?: string | null }) => string;

const LEAVE_TONE = "bg-amber-100 text-amber-900";
const dayHead = (d: string) => `${weekdayName(d).slice(0, 3)} ${formatShortDate(d)}`;
const leaveKinds = (d: CostDay) => d.entries.filter((e) => e.kind !== "shifts" && e.kind !== "unpaid");
const span = (s: { start: string; end: string }) => `${formatTime(s.start)} – ${formatTime(s.end)}`;
const sumUnits = (by: Partial<Record<EntryKind, number>>) => Object.values(by).reduce((n, v) => n + (v ?? 0), 0);

/** "15 hours of annual leave", "7.5 hours of annual and sick leave". */
function leaveSummary(by: Partial<Record<EntryKind, number>>): string {
  const kinds = Object.entries(by).filter(([, v]) => (v ?? 0) > 0) as Array<[EntryKind, number]>;
  if (!kinds.length) return "No paid leave";
  const total = kinds.reduce((n, [, v]) => n + v, 0);
  const names = kinds.map(([k]) => ENTRY_LABEL[k].replace(/ leave$/, "").toLowerCase());
  const label = kinds.length === 1 && /leave$/.test(ENTRY_LABEL[kinds[0][0]]) ? `${names[0]} leave` : kinds.length === 1 ? ENTRY_LABEL[kinds[0][0]] : "paid leave";
  return `${formatHours(total)} hours of ${label}`;
}

function Money({ cents, incomplete, strong = false }: { cents: number; incomplete?: boolean; strong?: boolean }) {
  return (
    <span className={strong ? "font-semibold" : undefined}>
      {formatMoney(cents)}
      {incomplete && (
        <span className="ml-1 align-middle text-[10px] font-semibold text-status-attention" title="Known subtotal: something here couldn't be costed">
          *<span className="sr-only"> known subtotal, incomplete</span>
        </span>
      )}
    </span>
  );
}

// ---- Summary ----------------------------------------------------------------

export function CostSummary({
  title,
  totalCents,
  subtitle,
  shiftCents,
  shiftUnits,
  leaveCents,
  leaveBy,
  units,
  countLabel,
  incomplete,
}: {
  title: string;
  totalCents: number;
  subtitle: string;
  shiftCents: number;
  shiftUnits: number;
  leaveCents: number;
  leaveBy: Partial<Record<EntryKind, number>>;
  units: number;
  countLabel: string;
  incomplete: boolean;
}) {
  return (
    <section className="grid overflow-hidden rounded-2xl border border-charcoal/10 bg-white md:grid-cols-[1.15fr_2fr]" aria-label="Estimated wages" data-cost-summary>
      <div className="bg-charcoal px-5 py-4 text-white md:px-6 md:py-5">
        <p className="text-sm font-medium text-white/80">{title}</p>
        <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight md:text-4xl" data-total-cents={totalCents}>
          {formatMoney(totalCents)}
        </p>
        <p className="mt-1 text-sm text-white/70">{incomplete ? "Known subtotal · something couldn't be costed" : subtitle}</p>
        {incomplete && <span className="mt-2 inline-block rounded-md bg-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-950" data-incomplete>Incomplete</span>}
      </div>
      <dl className="grid grid-cols-3 divide-x divide-charcoal/10">
        <div className="min-w-0 px-3 py-3 sm:px-5 sm:py-4">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-charcoal/70 sm:text-sm">
            <span className="h-2 w-2 shrink-0 rounded-full bg-status-ready" aria-hidden="true" />
            Rostered shifts
          </dt>
          <dd className="mt-1 text-lg font-bold tabular-nums sm:text-2xl text-charcoal" data-shift-cents={shiftCents}>{formatMoney(shiftCents)}</dd>
          <dd className="text-xs text-charcoal/60 sm:text-sm">{formatHours(shiftUnits)} paid hours</dd>
        </div>
        <div className="min-w-0 px-3 py-3 sm:px-5 sm:py-4">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-charcoal/70 sm:text-sm">
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
            Paid leave
          </dt>
          <dd className="mt-1 text-lg font-bold tabular-nums sm:text-2xl text-charcoal" data-leave-cents={leaveCents}>{formatMoney(leaveCents)}</dd>
          <dd className="text-xs text-charcoal/60 sm:text-sm">{leaveSummary(leaveBy)}</dd>
        </div>
        <div className="min-w-0 px-3 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs font-medium text-charcoal/70 sm:text-sm">Total paid hours</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums sm:text-2xl text-charcoal" data-total-hours>{formatHours(units)}</dd>
          <dd className="text-xs text-charcoal/60 sm:text-sm">{countLabel}</dd>
        </div>
      </dl>
    </section>
  );
}

// ---- One cell of the week table -----------------------------------------------

function DayCell({ d }: { d: CostDay }) {
  const leave = leaveKinds(d);
  const hasPaid = d.entries.some((e) => e.kind !== "unpaid");
  if (d.incomplete) {
    return (
      <span className="inline-flex flex-col items-end" data-cell-incomplete>
        {d.cents > 0 && <span>{formatMoney(d.cents)}</span>}
        <span className="rounded bg-status-attentionBg px-1.5 py-0.5 text-[11px] font-semibold text-status-attention">
          {d.problems[0]?.startsWith("No pay rate") || d.problems[0]?.includes("pay rate") ? "Rate missing" : "Not costed"}
        </span>
        <span className="text-[11px] text-charcoal/50">{formatHours(d.units)} h</span>
      </span>
    );
  }
  if (hasPaid && leave.length) {
    return (
      <span className="inline-flex flex-col items-end gap-0.5">
        <span className={`rounded-md px-1.5 py-0.5 tabular-nums ${LEAVE_TONE}`} data-leave-cell>
          {formatMoney(d.cents)}
        </span>
        <span className="text-[10px] font-medium text-amber-900">{leave.map((e) => ENTRY_LABEL[e.kind].replace("Statutory Holiday Taken", "Stat holiday").replace("Alternative Holiday Taken", "Alt holiday").replace("Public Holiday Worked", "PH worked")).join(" + ")}</span>
      </span>
    );
  }
  if (hasPaid) return <span className="tabular-nums">{formatMoney(d.cents)}</span>;
  if (d.label) {
    return (
      <span className="text-xs text-charcoal/55" data-day-label>
        {d.entries.some((e) => e.kind === "unpaid") ? "Unpaid leave" : d.label}
        <span className="block text-[10px] text-charcoal/40">$0.00</span>
      </span>
    );
  }
  return (
    <span className="text-charcoal/30">
      –<span className="sr-only">Not rostered</span>
    </span>
  );
}

// ---- The week ------------------------------------------------------------------

export function WeekTable({ week, href }: { week: CostWeek; href: CostsHref }) {
  const maxDay = Math.max(1, ...week.days.map((d) => d.cents));
  return (
    <section className="card overflow-hidden p-0" aria-labelledby="cost-by-staff">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-5 py-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="cost-by-staff" className="text-base font-semibold text-charcoal">
            Cost by staff member
          </h2>
          <p className="text-sm text-charcoal/60">Choose a day or a name for the breakdown</p>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-charcoal/60">
          <span className={`h-3 w-4 rounded ${LEAVE_TONE}`} aria-hidden="true" /> Paid leave
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-sm" data-cost-table>
          <thead>
            <tr className="border-b border-charcoal/10 bg-sand-50 text-charcoal/70">
              <th scope="col" className="px-5 py-3 text-left font-medium">Staff member</th>
              {week.days.map((d) => (
                <th key={d.date} scope="col" className="px-3 py-3 text-right align-bottom font-medium">
                  <Link href={href({ day: d.date })} className="group inline-flex flex-col items-end rounded-lg px-1 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700" data-day-link={d.date}>
                    <span className="text-xs text-charcoal/70 group-hover:underline">{dayHead(d.date)} ›</span>
                    <span className="text-base font-bold tabular-nums text-charcoal" data-day-total={d.date}>
                      <Money cents={d.cents} incomplete={d.incomplete} />
                    </span>
                    {(d.closed || d.holiday) && <span className="text-[10px] font-medium text-charcoal/50">{d.closed ?? d.holiday}</span>}
                    <span className="mt-1 flex h-1.5 w-24 overflow-hidden rounded-full bg-charcoal/10" aria-hidden="true">
                      <span className="bg-status-ready" style={{ width: `${(d.shiftCents / maxDay) * 100}%` }} />
                      <span className="bg-amber-500" style={{ width: `${(d.leaveCents / maxDay) * 100}%` }} />
                    </span>
                  </Link>
                </th>
              ))}
              <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Paid hrs</th>
              <th scope="col" className="bg-lilac-50 px-5 py-3 text-right font-semibold text-charcoal">Week total</th>
            </tr>
          </thead>
          <tbody>
            {week.people.length === 0 && (
              <tr>
                <td colSpan={8} className="px-5 py-6 text-center text-sm text-charcoal/60">
                  Nobody is rostered or on leave this week.
                </td>
              </tr>
            )}
            {week.people.map((p) => (
              <tr key={p.id} className="border-b border-charcoal/5 hover:bg-sand-50/60" data-cost-person={p.name}>
                <th scope="row" className="px-5 py-2.5 text-left font-medium text-charcoal">
                  <Link href={href({ staff: p.id })} className="flex items-center gap-2.5 hover:underline">
                    <StaffAvatar fullName={p.name} size="row" decorative />
                    <span className="min-w-0 break-words">{p.name}</span>
                  </Link>
                  {p.rateProblem && p.units > 0 && (
                    <Link href={`/staff/${p.id}?tab=employment`} className="ml-10 mt-0.5 block text-xs font-medium text-status-attention underline underline-offset-2" data-review-rate>
                      {p.rateProblem} · Review profile
                    </Link>
                  )}
                </th>
                {p.days.map((d) => (
                  <td key={d.date} className="px-3 py-2.5 text-right tabular-nums text-charcoal" data-cost-cell={`${p.name} ${d.date}`} data-cents={d.cents}>
                    <DayCell d={d} />
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right tabular-nums text-charcoal/70" data-person-hours>{formatHours(p.units)}</td>
                <td className="bg-lilac-50/60 px-5 py-2.5 text-right tabular-nums text-charcoal">
                  <Link href={href({ staff: p.id })} className="inline-flex items-center gap-1 font-semibold hover:underline" data-person-total={p.cents}>
                    <Money cents={p.cents} incomplete={p.incomplete} />
                    <ChevronRightIcon className="h-3.5 w-3.5 text-charcoal/40" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-charcoal/10 bg-sand-50 font-semibold text-charcoal">
              <th scope="row" className="px-5 py-3 text-left">
                Total{week.totals.incomplete && <span className="block text-xs font-medium text-status-attention">Known subtotal</span>}
              </th>
              {week.days.map((d) => (
                <td key={d.date} className="px-3 py-3 text-right tabular-nums" data-foot-day={d.date}>
                  <Money cents={d.cents} incomplete={d.incomplete} />
                </td>
              ))}
              <td className="px-3 py-3 text-right tabular-nums">{formatHours(week.totals.units)}</td>
              <td className="bg-lilac-100 px-5 py-3 text-right tabular-nums" data-foot-week={week.totals.cents}>
                <Money cents={week.totals.cents} incomplete={week.totals.incomplete} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/** Phone: the week as By day / By staff lists. */
export function WeekLists({ week, href, view }: { week: CostWeek; href: CostsHref; view: "day" | "staff" }) {
  return (
    <section className="flex flex-col gap-3" aria-label="Costs on a phone">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-sand-100 p-1" role="tablist" aria-label="Show costs by">
        {(["day", "staff"] as const).map((v) => (
          <Link key={v} href={href({ view: v })} role="tab" aria-selected={view === v} scroll={false} className={`rounded-lg px-3 py-2 text-center text-sm font-semibold ${view === v ? "bg-white text-charcoal shadow-sm" : "text-charcoal/60"}`} data-mobile-view={v}>
            {v === "day" ? "By day" : "By staff"}
          </Link>
        ))}
      </div>
      <ul className="divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
        {view === "day"
          ? week.days.map((d) => (
              <li key={d.date}>
                <Link href={href({ day: d.date, view: null })} className="flex items-center justify-between gap-3 px-4 py-3" data-mobile-day={d.date}>
                  <span className="min-w-0">
                    <span className="block font-semibold text-charcoal">{weekdayName(d.date)}</span>
                    <span className="block text-xs text-charcoal/60">{formatHours(d.units)} paid hours{d.closed ? ` · ${d.closed}` : ""}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-semibold tabular-nums text-charcoal">
                    <Money cents={d.cents} incomplete={d.incomplete} />
                    <ChevronRightIcon className="h-4 w-4 text-charcoal/40" />
                  </span>
                </Link>
              </li>
            ))
          : week.people.map((p) => (
              <li key={p.id}>
                <Link href={href({ staff: p.id, view: null })} className="flex items-center justify-between gap-3 px-4 py-3" data-mobile-person={p.name}>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <StaffAvatar fullName={p.name} size="row" decorative />
                    <span className="min-w-0">
                      <span className="block break-words font-semibold text-charcoal">{p.name}</span>
                      <span className="block text-xs text-charcoal/60">
                        {formatHours(p.units)} paid hours{p.leaveCents > 0 ? " · incl. leave" : ""}
                        {p.rateProblem && p.units > 0 ? " · rate missing" : ""}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-semibold tabular-nums text-charcoal">
                    <Money cents={p.cents} incomplete={p.incomplete} />
                    <ChevronRightIcon className="h-4 w-4 text-charcoal/40" />
                  </span>
                </Link>
              </li>
            ))}
        {view === "staff" && week.people.length === 0 && <li className="px-4 py-4 text-sm text-charcoal/60">Nobody is rostered or on leave this week.</li>}
      </ul>
      {week.totals.leaveCents > 0 && <p className="text-xs text-charcoal/60">Includes {formatMoney(week.totals.leaveCents)} in estimated paid leave.</p>}
    </section>
  );
}

// ---- Rows for one person-day (day and staff breakdowns) ---------------------------

type Row = {
  key: string;
  role: { text: string; tone: "room" | "float" | "leave" | "muted" | "problem"; extra?: string | null; color?: string | null };
  shift: string;
  breakMin: number | null;
  units: number | null;
  rate4: number | null;
  cents: number | null;
  leave: boolean;
  note?: string | null;
};

function rowsFor(d: CostDay): Row[] {
  const rows: Row[] = [];
  const shiftEntry = d.entries.find((e) => e.kind === "shifts");
  if (d.shifts.length) {
    const counted = d.shifts.some((s) => s.counted);
    rows.push({
      key: "shifts",
      role: {
        text: Array.from(new Set(d.shifts.map((s) => s.activity))).join(" + "),
        tone: d.shifts.every((s) => s.kind === "room") ? "room" : "float",
        color: d.shifts.length === 1 || new Set(d.shifts.map((s) => s.color)).size === 1 ? d.shifts[0].color ?? null : null,
        extra: d.shifts.some((s) => s.coveringFor) ? "Cover" : null,
      },
      shift: d.shifts.map(span).join(", "),
      breakMin: counted ? d.minutes.unpaidBreak : null,
      units: shiftEntry?.units ?? 0,
      rate4: shiftEntry ? d.rate4 : null,
      cents: shiftEntry ? shiftEntry.cents : 0,
      leave: false,
      note: !counted
        ? d.entries.some((e) => e.kind === "ph_worked")
          ? "Counted as Public Holiday Worked"
          : "Not counted: on leave all day"
        : [d.shifts.find((s) => s.coveringFor) ? `Covering ${d.shifts.find((s) => s.coveringFor)!.coveringFor}` : null, ...d.shifts.map((s) => s.note)].filter(Boolean).join(" · ") || null,
    });
  }
  for (const e of d.entries.filter((x) => x.kind !== "shifts")) rows.push(entryRow(e, d));
  if (!rows.length && (d.label || d.problems.length)) {
    rows.push({ key: "label", role: { text: d.label ?? "Not costed", tone: d.problems.length ? "problem" : "muted" }, shift: d.problems.length ? "Check the leave record" : "—", breakMin: null, units: null, rate4: null, cents: d.problems.length ? null : 0, leave: false });
  }
  return rows;
}

function entryRow(e: CostEntry, d: CostDay): Row {
  const paid = e.kind !== "unpaid";
  return {
    key: e.kind,
    role: { text: ENTRY_LABEL[e.kind], tone: paid ? "leave" : "muted" },
    shift: e.kind === "ph_worked" ? "Hours recorded" : paid ? "Usual paid hours" : "Away, unpaid",
    breakMin: null,
    units: e.units,
    rate4: paid ? d.rate4 : null,
    cents: e.cents,
    leave: paid,
  };
}

const ROLE_TONE: Record<Row["role"]["tone"], string> = {
  room: "bg-kelp-50 text-kelp-600",
  float: "bg-sky-50 text-sky-800",
  leave: LEAVE_TONE,
  muted: "bg-sand-100 text-charcoal/60",
  problem: "bg-status-attentionBg text-status-attention",
};

function RoleBadge({ role }: { role: Row["role"] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${role.tone === "room" && role.color ? `${getRoomColorClasses(role.color).bg} ${getRoomColorClasses(role.color).text}` : ROLE_TONE[role.tone]}`}>{role.text}</span>
      {role.extra && <span className="text-xs text-charcoal/60">{role.extra}</span>}
    </span>
  );
}

function CostCell({ r }: { r: Row }) {
  if (r.cents === null) return <span className="rounded bg-status-attentionBg px-1.5 py-0.5 text-xs font-semibold text-status-attention">Not costed</span>;
  return r.leave ? <span className={`rounded-md px-1.5 py-0.5 ${LEAVE_TONE}`}>{formatMoney(r.cents)}</span> : <span className="font-semibold">{formatMoney(r.cents)}</span>;
}

function BreakdownTable({ caption, first, lines, footer }: { caption: string; first: string; lines: Array<{ key: string; head: ReactNode; d: CostDay }>; footer: { label: string; breakMin: number; units: number; cents: number; incomplete: boolean } }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[820px] border-collapse text-sm" data-breakdown-table>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-charcoal/10 bg-sand-50 text-charcoal/70">
            <th scope="col" className="px-5 py-3 text-left font-medium">{first}</th>
            <th scope="col" className="px-3 py-3 text-left font-medium">Role or leave</th>
            <th scope="col" className="px-3 py-3 text-left font-medium">Shift</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">Unpaid break</th>
            <th scope="col" className="whitespace-nowrap px-3 py-3 text-right font-medium">Paid hrs</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">Rate / hr</th>
            <th scope="col" className="bg-lilac-50 px-5 py-3 text-right font-semibold text-charcoal">Cost</th>
          </tr>
        </thead>
        <tbody>
          {lines.flatMap((l) => {
            const rows = rowsFor(l.d);
            if (!rows.length) return [];
            return rows.map((r, i) => (
              <tr key={`${l.key}-${r.key}`} className={`${i === rows.length - 1 ? "border-b border-charcoal/5" : ""}`} data-breakdown-row={`${l.key} ${r.key}`}>
                <th scope="row" className="px-5 py-2.5 text-left align-top font-medium text-charcoal">{i === 0 ? l.head : <span className="sr-only">{l.key}</span>}</th>
                <td className="px-3 py-2.5 align-top">
                  <RoleBadge role={r.role} />
                </td>
                <td className="px-3 py-2.5 align-top text-charcoal">
                  {r.shift}
                  {r.note && <span className="block text-xs text-charcoal/55">{r.note}</span>}
                </td>
                <td className="px-3 py-2.5 text-right align-top tabular-nums">{r.breakMin ? `${r.breakMin} min` : "–"}</td>
                <td className="px-3 py-2.5 text-right align-top tabular-nums">{r.units === null ? "–" : formatHours(r.units)}</td>
                <td className="px-3 py-2.5 text-right align-top tabular-nums">{r.rate4 === null ? (r.cents === null ? "Missing" : "–") : formatRate(r.rate4)}</td>
                <td className="bg-lilac-50/60 px-5 py-2.5 text-right align-top tabular-nums">
                  <CostCell r={r} />
                </td>
              </tr>
            ));
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-charcoal/10 bg-sand-50 font-semibold text-charcoal">
            <th scope="row" className="px-5 py-3 text-left">
              {footer.label}
              {footer.incomplete && <span className="block text-xs font-medium text-status-attention">Known subtotal</span>}
            </th>
            <td />
            <td />
            <td className="px-3 py-3 text-right tabular-nums">{footer.breakMin} min</td>
            <td className="px-3 py-3 text-right tabular-nums">{formatHours(footer.units)}</td>
            <td />
            <td className="bg-lilac-100 px-5 py-3 text-right tabular-nums" data-breakdown-total={footer.cents}>
              <Money cents={footer.cents} incomplete={footer.incomplete} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Phone version of a breakdown: one card per person or day. */
function BreakdownCards({ lines }: { lines: Array<{ key: string; head: ReactNode; d: CostDay }> }) {
  return (
    <ul className="divide-y divide-charcoal/10 md:hidden" data-breakdown-cards>
      {lines.map((l) => {
        const rows = rowsFor(l.d);
        if (!rows.length) return null;
        // The name or day at the top is the link through (never a link inside a link).
        const body = (
          <>
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-semibold text-charcoal">{l.head}</span>
              <span className="shrink-0 text-right font-semibold tabular-nums text-charcoal">
                <Money cents={l.d.cents} incomplete={l.d.incomplete} />
                <span className="block text-xs font-normal text-charcoal/60">{formatHours(l.d.units)} hrs</span>
              </span>
            </span>
            {rows.map((r) => (
              <span key={r.key} className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-charcoal/70">
                <RoleBadge role={r.role} />
                <span>{r.shift}</span>
                {r.breakMin ? <span>· {r.breakMin} min unpaid</span> : null}
                {r.rate4 !== null && <span>· {formatRate(r.rate4)}/hr</span>}
                {r.cents === null && <span className="font-semibold text-status-attention">· Not costed</span>}
              </span>
            ))}
          </>
        );
        return (
          <li key={l.key} className="px-4 py-3">
            {body}
          </li>
        );
      })}
    </ul>
  );
}

function Notes({ items }: { items: Array<{ who: string; text: string; href?: string; problem?: boolean }> }) {
  if (!items.length) return null;
  return (
    <section className="card px-5 py-4" aria-labelledby="cost-notes" data-cost-notes>
      <h2 id="cost-notes" className="text-sm font-semibold text-charcoal">
        To check
      </h2>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm">
        {items.map((n, i) => (
          <li key={i} className={n.problem ? "text-status-attention" : "text-charcoal/75"}>
            <span className="font-medium text-charcoal">{n.who}:</span> {n.text}
            {n.href && (
              <>
                {" "}
                <Link href={n.href} className="font-medium text-lilac-700 underline underline-offset-2">
                  Review profile
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function notesFor(who: string, staffId: string, d: CostDay, withDate = false) {
  const prefix = withDate ? `${weekdayName(d.date)}: ` : "";
  return [
    ...d.problems.map((t) => ({ who, text: prefix + t, problem: true, href: /pay rate/i.test(t) ? `/staff/${staffId}?tab=employment` : undefined })),
    ...d.notes.filter((t) => !/^Leave is estimated/.test(t)).map((t) => ({ who, text: prefix + t })),
  ];
}

// ---- A day ------------------------------------------------------------------------

export function DayBreakdown({ week, date, href }: { week: CostWeek; date: string; href: CostsHref }) {
  const i = week.dates.indexOf(date);
  const total: CostDayTotal = week.days[i];
  const people = week.people.filter((p) => rowsFor(p.days[i]).length > 0);
  const lines = people.map((p) => ({
    key: p.name,
    href: href({ staff: p.id, day: null }),
    head: (
      <Link href={href({ staff: p.id, day: null })} className="flex items-center gap-2.5 hover:underline">
        <StaffAvatar fullName={p.name} size="row" decorative />
        <span className="min-w-0 break-words">{p.name}</span>
      </Link>
    ),
    d: p.days[i],
  }));
  const leaveHours = sumUnits(total.leaveByKind);
  return (
    <div className="flex flex-col gap-5">
      <CostSummary
        title="Estimated daily wages"
        totalCents={total.cents}
        subtitle="All paid entries for the day"
        shiftCents={total.shiftCents}
        shiftUnits={total.shiftUnits}
        leaveCents={total.leaveCents}
        leaveBy={total.leaveByKind}
        units={total.units}
        countLabel={`${total.staffCount} staff`}
        incomplete={total.incomplete}
      />
      <section className="card overflow-hidden p-0" aria-labelledby="day-breakdown">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-5 py-4">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id="day-breakdown" className="text-base font-semibold text-charcoal">
              Staff breakdown
            </h2>
            <p className="text-sm text-charcoal/60">Select a name to see their week</p>
          </div>
          <span className="flex items-center gap-1 text-xs text-charcoal/60">
            <LockIcon className="h-3.5 w-3.5" /> Management only
          </span>
        </div>
        {lines.length === 0 ? (
          <p className="px-5 py-6 text-sm text-charcoal/60">Nobody is rostered or on leave {weekdayName(date)}.{total.closed ? ` ${total.closed}.` : ""}</p>
        ) : (
          <>
            <BreakdownTable caption={`Staff costs for ${weekdayName(date)} ${formatShortDate(date)}`} first="Staff member" lines={lines} footer={{ label: "Day total", breakMin: total.unpaidBreakMinutes, units: total.units, cents: total.cents, incomplete: total.incomplete }} />
            <BreakdownCards lines={lines} />
          </>
        )}
      </section>
      <section className="card flex gap-4 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-charcoal">How this day adds up</h2>
          <p className="mt-1 text-sm text-charcoal/70">
            {formatHours(total.shiftUnits)} paid shift hours{leaveHours ? ` plus ${formatHours(leaveHours)} hours of paid leave` : ""}. Each person&apos;s shifts that day are added together and one 30-minute unpaid break comes off when their day is over 5 hours.
            {people.some((p) => p.days[i].shifts.some((s) => s.coveringFor)) ? " Cover is included once, under the person working the shift." : ""}
            {leaveHours ? " Leave is estimated at the person's base hourly rate." : ""}
          </p>
        </div>
      </section>
      <Notes items={people.flatMap((p) => notesFor(p.name, p.id, p.days[i]))} />
    </div>
  );
}

// ---- One person ---------------------------------------------------------------------

export function StaffBreakdown({ person, href }: { person: CostPersonWeek; href: CostsHref }) {
  const leaveBy: Partial<Record<EntryKind, number>> = {};
  for (const d of person.days) for (const e of leaveKinds(d)) leaveBy[e.kind] = (leaveBy[e.kind] ?? 0) + e.units;
  const lines = person.days.map((d) => ({
    key: d.date,
    href: href({ day: d.date, staff: null }),
    head: (
      <Link href={href({ day: d.date, staff: null })} className="inline-flex items-center gap-1 font-semibold text-charcoal hover:underline" data-staff-day-link={d.date}>
        {weekdayName(d.date)} {formatShortDate(d.date)}
        <ChevronRightIcon className="h-3.5 w-3.5 text-charcoal/40" />
      </Link>
    ),
    d,
  }));
  const shown = lines.filter((l) => rowsFor(l.d).length > 0);
  const example = person.days.find((d) => d.shiftUnits > 0 && d.rate4 !== null);
  const breakTotal = person.days.reduce((n, d) => n + d.minutes.unpaidBreak, 0);
  const confirmed = person.confirmed ? Object.values(person.confirmed).reduce((n, v) => n + Number(v || 0), 0) : null;
  return (
    <div className="flex flex-col gap-5">
      <CostSummary
        title="Estimated weekly wages"
        totalCents={person.cents}
        subtitle={`${person.rate4 !== null ? `${formatRate(person.rate4)} per hour · ` : ""}week of ${formatShortDate(person.days[0].date)}`}
        shiftCents={person.shiftCents}
        shiftUnits={person.shiftUnits}
        leaveCents={person.leaveCents}
        leaveBy={leaveBy}
        units={person.units}
        countLabel={`${person.daysRostered} ${person.daysRostered === 1 ? "day" : "days"} rostered`}
        incomplete={person.incomplete}
      />
      {person.rateProblem && person.units > 0 && (
        <p role="alert" className="card border-status-attention/40 px-5 py-3 text-sm text-charcoal" data-rate-alert>
          {person.rateProblem}, so their hours can&apos;t be costed. Their hours are still shown, and every total that includes them is marked as a known subtotal.{" "}
          <Link href={`/staff/${person.id}?tab=employment`} className="font-medium text-lilac-700 underline underline-offset-2">
            Review profile
          </Link>
        </p>
      )}
      <section className="card overflow-hidden p-0" aria-labelledby="staff-breakdown">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-5 py-4">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id="staff-breakdown" className="text-base font-semibold text-charcoal">
              Daily breakdown
            </h2>
            <p className="text-sm text-charcoal/60">Select a day to see the whole team</p>
          </div>
          <span className="flex items-center gap-1 text-xs text-charcoal/60">
            <LockIcon className="h-3.5 w-3.5" /> Management only
          </span>
        </div>
        {shown.length === 0 ? (
          <p className="px-5 py-6 text-sm text-charcoal/60">Nothing rostered or recorded this week.</p>
        ) : (
          <>
            <BreakdownTable caption={`${person.name}'s week`} first="Day" lines={shown} footer={{ label: "Week total", breakMin: breakTotal, units: person.units, cents: person.cents, incomplete: person.incomplete }} />
            <BreakdownCards lines={shown} />
          </>
        )}
      </section>
      {example && (
        <section className="card px-5 py-4">
          <h2 className="text-sm font-semibold text-charcoal">How {weekdayName(example.date)} is calculated</h2>
          <p className="mt-1 text-sm text-charcoal/70">
            {formatHours(example.minutes.gross * 100)} hours rostered
            {example.minutes.unpaidBreak ? ` less a ${example.minutes.unpaidBreak}-minute unpaid break leaves ${formatHours(example.shiftUnits)} paid hours` : `, no unpaid break (5 hours or less), so ${formatHours(example.shiftUnits)} paid hours`}.{" "}
            <strong className="text-charcoal">
              {formatHours(example.shiftUnits)} × {formatRate(example.rate4)} = {formatMoney(example.shiftCents)}
            </strong>
            , rounded once to the cent.{person.leaveCents > 0 ? " Paid leave is estimated at the base rate." : ""}
          </p>
        </section>
      )}
      {confirmed !== null && (
        <p className="text-sm text-charcoal/70" data-confirmed-hours>
          Hours worked confirmed in Hours &amp; pay this week: <span className="font-semibold text-charcoal">{Math.round(confirmed * 100) / 100} hours</span>. That&apos;s shown for comparison only; this estimate uses the rostered hours.
        </p>
      )}
      <Notes items={person.days.flatMap((d) => notesFor(person.name, person.id, d, true))} />
    </div>
  );
}
