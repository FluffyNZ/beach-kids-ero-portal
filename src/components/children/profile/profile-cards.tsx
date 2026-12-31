// The cards on a child's profile (p213). Server-rendered from one ChildWeek,
// so every figure on Overview, Bookings and Fees is the same calculation.
// Three money questions are always answered separately:
//   1. this child's share for the week (after WINZ);
//   2. the family's draft or issued invoice for the week;
//   3. what the family has to pay today (issued invoices less credit).
// An amount that can't be worked out is a dash with the way to fix it,
// never $0.

import Link from "next/link";
import type { ChildWeek } from "@/lib/data/child-week";
import { DELIVERY_LABEL } from "@/lib/invoices/workflow";
import { DAY_LABEL, DAY_SHORT, fmtHours, type FeeCalc } from "@/lib/fees/agreement";
import { TabLink } from "@/components/children/child-profile-shell";
import { DayStrip } from "@/components/children/profile/week-tools";
import { RecordAbsenceButton } from "@/components/children/profile/absence-drawer";
import { clock, weekLabel } from "@/lib/children/week-format";
import { ChangeDaysButton } from "@/components/children/profile/regular-days";
import { ArrowRightIcon, InfoIcon } from "@/components/icons";
import { childHref } from "@/lib/children/profile-links";
import { AWAY_REASON_LABEL, awayDatesLabel, type AwayReason } from "@/lib/time-away";
import { cn, formatCurrency } from "@/lib/utils";

const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : formatCurrency(n));
const link = "text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 rounded";
const shortWeek = (w: string) => weekLabel(w).replace(/ \d{4}$/, "");

export function Card({ id, title, action, footer, children, className }: { id?: string; title: string; action?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={cn("flex min-w-0 scroll-mt-4 flex-col rounded-2xl border border-charcoal/10 bg-white", className)}>
      <header className="flex min-h-[52px] items-center justify-between gap-3 px-4 pt-3 sm:px-5">
        <h2 id={id ? `${id}-title` : undefined} className="text-[17px] font-semibold tracking-tight text-charcoal">{title}</h2>
        {action}
      </header>
      <div className="flex-1 px-4 pb-4 pt-1 sm:px-5">{children}</div>
      {footer && <div className="border-t border-charcoal/10 px-4 py-1.5 sm:px-5">{footer}</div>}
    </section>
  );
}

export function FootLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn(link, "flex min-h-[44px] items-center justify-between gap-2")}>
      {children}
      <ArrowRightIcon className="h-4 w-4" />
    </Link>
  );
}

function FootTab({ tab, children }: { tab: string; children: React.ReactNode }) {
  return (
    <TabLink tab={tab} className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left">
      {children}
      <ArrowRightIcon className="h-4 w-4" />
    </TabLink>
  );
}

export function Line({ label, hint, value, strong = false, testid }: { label: React.ReactNode; hint?: React.ReactNode; value: React.ReactNode; strong?: boolean; testid?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 border-t border-charcoal/10 py-2.5 first:border-t-0", strong && "font-semibold")} data-line={testid}>
      <dt className="min-w-0 text-sm text-charcoal">
        {label}
        {hint && <span className="mt-0.5 block text-[13px] font-normal text-charcoal/70">{hint}</span>}
      </dt>
      <dd className={cn("whitespace-nowrap text-sm font-semibold tabular-nums text-charcoal", strong && "text-xl tracking-tight")}>{value}</dd>
    </div>
  );
}

export function Note({ tone = "info", children, testid }: { tone?: "info" | "warn"; children: React.ReactNode; testid?: string }) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm text-charcoal", tone === "warn" ? "bg-status-attentionBg" : "bg-lilac-50")} data-note={testid}>
      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Pill({ tone = "plain", children }: { tone?: "plain" | "ok" | "warn"; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold", tone === "ok" ? "bg-status-readyBg text-charcoal" : tone === "warn" ? "bg-status-attentionBg text-charcoal" : "bg-lilac-100 text-charcoal")}>{children}</span>;
}

/** "10 h × $7.50" for an hourly fee, or what the fixed fee is. */
function basis(calc: FeeCalc): string {
  if (calc.feeType === "fixed") return "Fixed weekly fee";
  return `${fmtHours(calc.chargedHours)} × ${formatCurrency(calc.hourlyRate)}`;
}

const first = (w: ChildWeek) => w.member.name;

/** Why the fee can't be shown, with the exact place to fix it. */
export function FeeProblem({ w, childId, back }: { w: ChildWeek; childId: string; back: string | null }) {
  const p = (w.unverified ? [w.unverified] : w.money?.child.problems ?? []).join(" ");
  const fix = w.unverified
    ? null
    : /No booked sessions|No booked hours|to be confirmed/i.test(p)
      ? { label: "Add booked days", href: childHref(childId, { tab: "bookings", week: w.weekStart, edit: "days", anchor: "bookings", back }) }
      : { label: "Check the fee agreement", href: childHref(childId, { tab: "fees", week: w.weekStart, edit: "agreement", anchor: "fee-settings", back }) };
  return (
    <Note tone="warn" testid="fee-unknown">
      <p className="font-semibold">The fee for this week can&apos;t be worked out yet.</p>
      <p>{p || "Something needs checking first."}</p>
      {fix && <Link href={fix.href} className={cn(link, "mt-1 inline-block")}>{fix.label}</Link>}
    </Note>
  );
}

// 1. The child's share ---------------------------------------------------------

export function ChildFeeCard({ w, childId, back }: { w: ChildWeek; childId: string; back: string | null }) {
  const m = w.money;
  if (!m) return null;
  const c = m.child;
  const unknown = c.share === null;
  return (
    <Card id="child-fee" title={`${first(w)}’s fee`} action={<TabLink tab="fees">Breakdown</TabLink>} footer={<FootLink href={childHref(childId, { tab: "fees", week: w.weekStart, edit: "agreement", anchor: "fee-settings", back })}>Review fee agreement</FootLink>}>
      <p className="text-[32px] font-bold leading-tight tracking-tight tabular-nums text-charcoal" data-child-share>{money(c.share)}</p>
      <p className="text-[13px] text-charcoal/70">
        {unknown ? "Not worked out yet" : c.noCharge ? `No charge · ${c.noCharge}` : c.status === "estimate" ? `Estimate for ${first(w)} · ${shortWeek(w.weekStart)}` : `Family pays for ${first(w)} · ${shortWeek(w.weekStart)}`}
      </p>
      {unknown ? (
        <div className="mt-3"><FeeProblem w={w} childId={childId} back={back} /></div>
      ) : (
        <dl className="mt-3">
          {c.waived > 0 ? <Line label="Fee waived" hint={c.noCharge ?? undefined} value={`−${formatCurrency(c.waived)}`} testid="waived" /> : <Line label="Fee before WINZ" hint={basis(w.calc)} value={money(c.feeBeforeWinz)} testid="before-winz" />}
          <Line label="WINZ applied" hint={c.winzOnFile !== null && c.winzOnFile > c.winzApplied ? `${formatCurrency(c.winzOnFile)} a week on file` : undefined} value={c.winzApplied > 0 ? `−${formatCurrency(c.winzApplied)}` : formatCurrency(0)} testid="winz" />
          {m.usualShare !== null && m.usualShare !== c.share && <Line label="Usual family share" value={money(m.usualShare)} testid="usual" />}
        </dl>
      )}
      {c.status === "estimate" && !unknown && <p className="mt-2 text-[13px] text-charcoal/70">20 Hours ECE isn&apos;t confirmed against a signed form yet, so this is an estimate.</p>}
    </Card>
  );
}

// 2 and 3. The family's invoice for the week, and what's due today -------------------------

export function familyWeekLabel(w: ChildWeek): { label: string; amount: number | null; pill: string; tone: "plain" | "ok" | "warn" } {
  const m = w.money!;
  const inv = m.invoice;
  if (!inv) return { label: "Expected weekly fee", amount: m.familyNow, pill: "No draft", tone: "plain" };
  if (inv.unissued) return { label: inv.stage === "draft" ? "Family draft" : `Family draft · ${DELIVERY_LABEL[inv.stage]}`, amount: inv.total, pill: "Unissued", tone: "plain" };
  return { label: "Issued invoice", amount: inv.total, pill: inv.paid >= inv.total && inv.total > 0 ? "Paid" : "Issued", tone: "ok" };
}

export function FamilyCard({ w }: { w: ChildWeek }) {
  const m = w.money;
  if (!m) return null;
  if (!m.family) {
    return (
      <Card id="family-fee" title="Family account">
        <Note tone="warn" testid="no-family">
          <p className="font-semibold">No family account is linked.</p>
          <p>Fees can&apos;t be invoiced until this child is linked to the account that pays.</p>
          <TabLink tab="whanau" className="mt-1">Link a family account</TabLink>
        </Note>
      </Card>
    );
  }
  const f = familyWeekLabel(w);
  const inv = m.invoice;
  const names = [first(w), ...m.siblings.map((s) => s.name)];
  const changed = inv && inv.unissued && m.familyNow !== null && Math.round(inv.total * 100) !== Math.round(m.familyNow * 100);
  const a = m.account;
  return (
    <Card id="family-fee" title={`${m.family.name.trim().split(/\s+/).slice(-1)[0]} family`} action={<Pill tone={f.tone}>{f.pill}</Pill>} footer={<FootLink href={`/finances/clients/${m.family.id}`}>View family account</FootLink>}>
      <dl>
        <Line label={f.label} hint={`${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]} · ${shortWeek(w.weekStart)}`} value={<span className="text-xl tracking-tight" data-family-week>{money(f.amount)}</span>} testid="family-week" />
        {changed && <Line label="Recalculated now" hint="The saved draft is different. Review it in Weekly fees." value={money(m.familyNow)} testid="family-now" />}
        {a ? (
          a.creditRemaining > 0 && a.unpaid === 0 ? (
            <Line label="Credit remaining" hint="Nothing to pay today" value={<span data-to-pay>{formatCurrency(a.creditRemaining)}</span>} testid="to-pay" />
          ) : (
            <Line label="To pay now" hint="Issued invoices less credit" value={<span data-to-pay>{formatCurrency(a.toPayNow)}</span>} testid="to-pay" />
          )
        ) : (
          <Line label="To pay now" hint="Couldn't be checked" value="—" testid="to-pay" />
        )}
      </dl>
      {inv?.unissued && <p className="mt-2 text-[13px] text-charcoal/70">This week&apos;s charge hasn&apos;t been issued, so it isn&apos;t in the amount to pay now.</p>}
    </Card>
  );
}

/** The family account in full, for the Fees tab: unpaid, credit, allocation and reminder holds kept apart. */
export function FamilyAccountCard({ w }: { w: ChildWeek }) {
  const m = w.money;
  if (!m?.family || !m.account) return <FamilyCard w={w} />;
  const a = m.account;
  const f = familyWeekLabel(w);
  const inv = m.invoice;
  return (
    <Card id="family-account" title="Family account" action={<Pill tone={f.tone}>{f.pill}</Pill>} footer={<FootLink href={`/finances/clients/${m.family.id}`}>Open {m.family.name}&apos;s account</FootLink>}>
      <p className="text-[13px] font-semibold text-charcoal/70">{a.creditRemaining > 0 && a.unpaid === 0 ? "Credit remaining" : "To pay now"}</p>
      <p className="text-[28px] font-bold leading-tight tracking-tight tabular-nums text-charcoal" data-account-to-pay>{formatCurrency(a.creditRemaining > 0 && a.unpaid === 0 ? a.creditRemaining : a.toPayNow)}</p>
      <dl className="mt-2">
        <Line label="Unpaid issued invoices" hint={a.unpaidCount ? `${a.unpaidCount} invoice${a.unpaidCount === 1 ? "" : "s"}` : undefined} value={formatCurrency(a.unpaid)} testid="unpaid" />
        <Line label="Available family credit" value={a.credit > 0 ? `−${formatCurrency(a.credit)}` : formatCurrency(0)} testid="credit" />
      </dl>
      {a.credit > 0 && a.unpaid > 0 && (
        <div className="mt-2">
          <Note testid="credit-hold">Credit {a.credit >= a.unpaid ? "covers the unpaid amount" : "covers part of the unpaid amount"}. It still needs putting against an invoice, and reminders stay on hold until it is.</Note>
        </div>
      )}
      {!a.checked && <div className="mt-2"><Note tone="warn" testid="account-unchecked">Credit and bank payments couldn&apos;t be checked just now, so reminders are on hold.</Note></div>}
      <div className="mt-3 border-t border-charcoal/10 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-charcoal">{weekLabel(w.weekStart)}</h3>
          {inv ? <Pill>{inv.unissued ? `Draft ${inv.number}` : `${inv.number}`}</Pill> : <Pill>No draft</Pill>}
        </div>
        <dl className="mt-1">
          <Line label={first(w)} hint={m.child.feeType === "fixed" ? "Fixed weekly fee" : "After WINZ"} value={money(m.child.share)} testid="acct-child" />
          {m.siblings.map((s) => <Line key={s.id} label={s.name} hint={s.feeType === "fixed" ? "Fixed weekly fee" : "After WINZ"} value={money(s.share)} testid="acct-sibling" />)}
          <Line label={inv ? (inv.unissued ? "Saved family draft" : "Issued invoice") : "Expected family fee"} value={money(inv ? inv.total : m.familyNow)} strong testid="acct-family" />
        </dl>
        {inv && (
          <Link href={`/finances/invoices/${inv.id}`} className={cn(link, "mt-1 inline-flex min-h-[44px] items-center")} data-open-invoice>
            Open {inv.unissued ? "the draft" : "the invoice"} to review, send or record a payment
          </Link>
        )}
      </div>
    </Card>
  );
}

// Booked sessions ---------------------------------------------------------------

function bookedSummary(w: ChildWeek): string {
  const booked = w.days.filter((d) => d.start && d.end);
  if (!booked.length) return "No booked days";
  const hours = booked.reduce((n, d) => n + d.hours, 0);
  const awayN = w.days.filter((d) => d.state === "away").length;
  return `${fmtHours(hours)} booked · ${awayN ? `${awayN} day${awayN === 1 ? "" : "s"} away` : "No absences"}`;
}

export function regularSummary(w: ChildWeek): string {
  const booked = w.days.filter((d) => d.start && d.end);
  if (w.member.booking?.tbc) return "Booked days to be confirmed";
  if (!booked.length) return "No booked days yet";
  const names = booked.map((d) => DAY_LABEL[d.day]);
  const run = booked.length > 2 && booked.every((d, i) => i === 0 || w.days.indexOf(d) === w.days.indexOf(booked[i - 1]) + 1);
  const dayText = run ? `${names[0]} to ${names[names.length - 1]}` : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const same = booked.every((d) => d.start === booked[0].start && d.end === booked[0].end);
  const total = booked.reduce((n, d) => n + d.hours, 0);
  return `${dayText}${same ? ` · ${clock(booked[0].start)}–${clock(booked[0].end)}` : ""} · ${fmtHours(total)}`;
}

export function BookedCard({ w, canEditDays }: { w: ChildWeek; canEditDays: boolean }) {
  return (
    <Card id="booked-week" title="Booked sessions" action={canEditDays ? <ChangeDaysButton className={link}>Change days</ChangeDaysButton> : undefined} footer={<FootTab tab="bookings">View bookings</FootTab>}>
      <p className="text-sm text-charcoal/70" data-booked-summary>{bookedSummary(w)}</p>
      <div className="mt-3"><DayStrip days={w.days} /></div>
      <p className="mt-3 text-sm text-charcoal/70">Choose a day to record time away.</p>
    </Card>
  );
}

export function UpcomingChanges({ w, canEditDays }: { w: ChildWeek; canEditDays: boolean }) {
  if (!w.upcoming.length) return null;
  const DM = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <Card id="upcoming-bookings" title="Upcoming changes">
      <ul className="divide-y divide-charcoal/10">
        {w.upcoming.map((b) => {
          const days = (Object.keys(b.times) as Array<keyof typeof b.times>).filter((d) => b.times[d].start && b.times[d].end);
          return (
            <li key={`${b.effective_from}-${b.created_at}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm text-charcoal" data-upcoming={b.effective_from}>
              <span>
                <span className="font-semibold">From {DM.format(new Date(`${b.effective_from}T00:00:00Z`)).replace(/,/g, "")}</span>
                <span className="block text-charcoal/70">{days.length ? days.map((d) => DAY_SHORT[d]).join(", ") : "No booked days"}{days.length ? ` · ${clock(b.times[days[0]].start)}–${clock(b.times[days[0]].end)}` : ""}</span>
              </span>
              {canEditDays && <ChangeDaysButton className={link} from={b.effective_from ?? undefined}>Review</ChangeDaysButton>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function AbsencesCard({ w, canRecord }: { w: ChildWeek; canRecord: boolean }) {
  const inWeek = w.days.filter((d) => d.state === "away" && d.away);
  const seen = new Set<string>();
  const rows = inWeek.filter((d) => (d.away!.start === d.away!.end ? true : !seen.has(d.away!.id) && Boolean(seen.add(d.away!.id))));
  const DL = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <Card id="time-away" title="Absences" action={canRecord ? <RecordAbsenceButton className={link}>Record absence</RecordAbsenceButton> : undefined}>
      {rows.length === 0 ? (
        <p className="text-sm text-charcoal/70" data-no-absences>No time away recorded for this week.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {rows.map((d) => {
            const a = d.away!;
            const range = a.start !== a.end;
            return (
              <li key={`${a.id}-${d.date}`} className="flex items-center justify-between gap-3 py-2.5" data-absence-row={d.date}>
                <div className="min-w-0 text-sm text-charcoal">
                  <p className="font-semibold">{range ? awayDatesLabel(a.start, a.end) : DL.format(new Date(`${d.date}T00:00:00Z`)).replace(/,/g, "")}</p>
                  <p className="text-charcoal/70">
                    {AWAY_REASON_LABEL[a.reason as AwayReason] ?? "Away"} · {d.attended ? "Attended, so charged as usual" : a.charge === "waive" ? "No charge" : a.charge === "charge" ? "Charge as booked" : "Charged as booked until an admin decides the fee"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!a.charge && <Pill tone="warn">Fee to decide</Pill>}
                  {canRecord && <RecordAbsenceButton date={d.date} className={cn(link, "min-h-[44px]")}>Review</RecordAbsenceButton>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// The calculation -----------------------------------------------------------------

export function FundedHoursTable({ w }: { w: ChildWeek }) {
  const src = w.calc.eceSource;
  const title = src === "confirmed" ? "20 Hours ECE · Signed allocation" : src === "suggested" ? "20 Hours ECE · Suggested, not confirmed" : src === "not_using" ? "Not using 20 Hours ECE here" : src === "none" ? "Under 3: no 20 Hours ECE" : "Age not recorded";
  return (
    <div data-funded-table>
      <p className="text-sm text-charcoal/70">{title}</p>
      <div className="mt-2 text-[13px] text-charcoal">
        <div className="grid grid-cols-[0.9fr_1.4fr_0.9fr_0.9fr] gap-x-2">
        <span className="pb-1 text-xs text-charcoal/70">Day</span>
        <span className="pb-1 text-xs text-charcoal/70">Session</span>
        <span className="pb-1 text-right text-xs text-charcoal/70">ECE used</span>
        <span className="pb-1 text-right text-xs text-charcoal/70">Fee hours</span>
        </div>
        {w.days.map((d) => (
          <div key={d.date} className="grid grid-cols-[0.9fr_1.4fr_0.9fr_0.9fr] gap-x-2 border-t border-charcoal/10 py-2" data-funded-day={d.date}>
            <span className="font-semibold">{DAY_SHORT[d.day]} <span className="tabular-nums">{Number(d.date.slice(8))}</span></span>
            <span>{d.state === "away" ? (d.attended ? "Attended" : d.away?.charge === "waive" ? "No charge" : d.away?.charge === "charge" ? "Sick · billed" : "Away · billed") : d.state === "booked" ? `${clock(d.start).replace(" am", "").replace(" pm", "")}–${clock(d.end).replace(" am", "").replace(" pm", "")}` : d.state === "closed" ? "Closed" : d.state === "not_booked" ? "Off" : d.state === "not_started" ? "Not started" : d.state === "left" ? "Left" : "To confirm"}</span>
            <span className="text-right tabular-nums">{fmtHours(d.funded)}</span>
            <span className="text-right font-semibold tabular-nums">{fmtHours(d.charged)}</span>
          </div>
        ))}
        <div className="grid grid-cols-[0.9fr_1.4fr_0.9fr_0.9fr] gap-x-2 border-t border-charcoal/10 pt-2 font-semibold">
          <span>Total</span>
          <span className="font-normal">{fmtHours(w.calc.bookedHours)} booked</span>
          <span className="text-right tabular-nums">{fmtHours(w.calc.fundedHours)}</span>
          <span className="text-right tabular-nums">{fmtHours(w.calc.chargedHours)}</span>
        </div>
      </div>
    </div>
  );
}

/** How this child's share for the week is made up, line by line, with the usual week beside it when they differ. */
export function FeeBreakdownCard({ w, childId, back, action }: { w: ChildWeek; childId: string; back: string | null; action?: React.ReactNode }) {
  const m = w.money;
  if (!m) return null;
  const c = m.child;
  const k = w.calc;
  const waivedDays = w.days.filter((d) => d.state === "away" && d.away?.charge === "waive" && !d.attended);
  const waivedHours = waivedDays.reduce((n, d) => n + d.hours, 0);
  const extra = Math.max(0, Math.round((k.countedHours - (k.bookedHours - waivedHours)) * 100) / 100);
  const closed = w.days.filter((d) => d.state === "closed");
  const saved = m.invoice?.lines.find((l) => l.childId === childId) ?? null;
  return (
    <Card id="fee-breakdown" title={`${first(w)}’s fee for ${shortWeek(w.weekStart)}`} action={action}>
      <p className="text-[32px] font-bold leading-tight tracking-tight tabular-nums text-charcoal" data-fee-share>{money(c.share)}</p>
      <p className="text-[13px] text-charcoal/70">{c.share === null ? "Not worked out yet" : c.status === "estimate" ? "Estimate: 20 Hours ECE isn't confirmed yet" : `Family pays for ${first(w)} after WINZ`}</p>
      {c.share === null ? (
        <div className="mt-3"><FeeProblem w={w} childId={childId} back={back} /></div>
      ) : (
        <>
          <dl className="mt-3" data-fee-lines>
            <Line label="Booked sessions" value={fmtHours(k.bookedHours)} testid="booked" />
            {closed.length > 0 && <Line label="Centre closed" hint={closed.map((d) => DAY_SHORT[d.day]).join(", ")} value="Not charged" testid="closed" />}
            {waivedDays.length > 0 && <Line label="No-charge absences" hint={waivedDays.map((d) => DAY_SHORT[d.day]).join(", ")} value={`−${fmtHours(waivedHours)}`} testid="no-charge" />}
            {extra > 0 && <Line label="Extra hours attended" value={`+${fmtHours(extra)}`} testid="extra" />}
            {k.feeType === "hourly" ? (
              <>
                <Line label="20 Hours ECE used" hint={k.eceSource === "confirmed" ? "Signed allocation" : k.eceSource === "suggested" ? "Suggested from bookings, not confirmed" : k.eceSource === "not_using" ? "Not using 20 Hours ECE here" : k.eceSource === "none" ? "Under 3" : "Age not recorded"} value={k.fundedHours > 0 ? `−${fmtHours(k.fundedHours)}` : fmtHours(0)} testid="ece" />
                <Line label={`${fmtHours(k.chargedHours)} chargeable × ${formatCurrency(k.hourlyRate)}`} value={formatCurrency(k.baseFee)} testid="base" />
              </>
            ) : (
              <Line label="Fixed weekly fee" hint="The same each week, whatever hours are booked" value={formatCurrency(k.baseFee)} testid="base" />
            )}
            {(k.fixedAbsenceDiscount ?? 0) > 0 && <Line label="No-charge days" hint="Their share of the fixed fee" value={`−${formatCurrency(k.fixedAbsenceDiscount ?? 0)}`} testid="fixed-absence" />}
            {k.siblingDiscount > 0 && <Line label="Sibling discount" value={`−${formatCurrency(k.siblingDiscount)}`} testid="sibling" />}
            {k.agreementDiscount > 0 && <Line label="Agreed discount" hint={w.agreement?.discount_reason ?? undefined} value={`−${formatCurrency(k.agreementDiscount)}`} testid="discount" />}
            {k.waiverAmount > 0 && <Line label="Fee waived" hint={k.noCharge?.reason ?? w.member.ctx.waiver?.public_reason ?? "Waiver"} value={`−${formatCurrency(k.waiverAmount)}`} testid="waiver" />}
            {(k.pauseAmount ?? 0) > 0 && <Line label="Fees paused" hint={k.noCharge?.reason ?? undefined} value={`−${formatCurrency(k.pauseAmount ?? 0)}`} testid="pause" />}
            <Line label="WINZ applied" hint={c.winzOnFile !== null ? `${formatCurrency(c.winzOnFile)} a week on file${c.winzOnFile > c.winzApplied ? ". Only the fee is covered" : ""}` : "No WINZ subsidy on file"} value={c.winzApplied > 0 ? `−${formatCurrency(c.winzApplied)}` : formatCurrency(0)} testid="winz" />
            <Line label={`${first(w)}’s share`} value={<span data-fee-share-line>{formatCurrency(c.share)}</span>} strong testid="share" />
            {m.usualShare !== null && m.usualShare !== c.share && <Line label="Usual week" hint={k.differences.length ? k.differences.join(" ") : undefined} value={formatCurrency(m.usualShare)} testid="usual" />}
            {saved && <Line label={m.invoice?.unissued ? `Saved on draft ${m.invoice.number}` : `On invoice ${m.invoice?.number}`} hint={Math.round(saved.share * 100) !== Math.round((c.share ?? 0) * 100) ? (m.invoice?.unissued ? "Different from the figure above. Review the draft in Weekly fees." : "Issued invoices keep their amount.") : "Matches"} value={formatCurrency(saved.share)} testid="saved" />}
          </dl>
          {(k.review ?? []).map((r) => <div key={r.code} className="mt-2"><Note tone="warn" testid={r.code}>{r.text}</Note></div>)}
          <details className="mt-3 border-t border-charcoal/10 pt-1" data-fee-days>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-lilac-700">Show day-by-day calculation</summary>
            <FundedHoursTable w={w} />
          </details>
        </>
      )}
    </Card>
  );
}

const STAGE_TONE = (s: string) => (s === "sent" ? "ok" : s === "failed" ? "warn" : "plain") as "ok" | "warn" | "plain";

/** This child's line on each family invoice. Actions live on the invoice itself, never here. */
export function ChildInvoiceHistory({ w, childId }: { w: ChildWeek; childId: string }) {
  const m = w.money;
  if (!m) return null;
  return (
    <Card id="invoice-history" title="Invoice history">
      {m.history.length === 0 ? (
        <p className="text-sm text-charcoal/70" data-no-invoices>No invoices include {first(w)} yet.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10" data-child-invoices>
          {m.history.map((i) => {
            const payment = i.unissued ? null : i.writtenOff > 0 ? "Paid · part written off" : i.balance !== null && i.balance <= 0 ? "Paid" : i.paid > 0 ? `Part paid · ${formatCurrency(i.balance ?? 0)} left` : "Unpaid";
            return (
              <li key={i.id} data-child-invoice={i.number}>
                <Link href={`/finances/invoices/${i.id}?from=${encodeURIComponent(childHref(childId, { tab: "fees", week: i.weekStart }))}`} className="flex min-h-[56px] items-center justify-between gap-3 py-2.5 hover:bg-lilac-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700">
                  <span className="min-w-0 text-sm text-charcoal">
                    <span className="font-semibold">Week of {shortWeek(i.weekStart)}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-charcoal/70">
                      <Pill tone={STAGE_TONE(i.stage)}>{DELIVERY_LABEL[i.stage]}</Pill>
                      {!i.unissued && <span>{i.emailedTo ? "Email sent" : "No email"}</span>}
                      {payment && <span>· {payment}</span>}
                      <span>· {i.number}</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums text-charcoal">{i.childShare === null ? "On hold" : formatCurrency(i.childShare)}</span>
                    <span className="block text-[13px] tabular-nums text-charcoal/70">Family {formatCurrency(i.familyTotal)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[13px] text-charcoal/70">Each row shows {first(w)}&apos;s own line. Open an invoice to review, send or record a payment for the whole family.</p>
    </Card>
  );
}

// Readiness --------------------------------------------------------------------

export type ReadinessItem = { text: string; href: string };

/**
 * What is still to do, in three separate parts: the care and enrolment
 * record, bookings, and billing. One being complete never implies another
 * is: a full care record says nothing about whether fees can be invoiced.
 * Each item goes straight to the field that needs it. Billing is left out
 * entirely for a login that can't see fees.
 */
export function ReadinessCard({ care, bookings, billing }: { care: ReadinessItem[] | null; bookings: ReadinessItem[]; billing: ReadinessItem[] | null }) {
  const parts: Array<{ key: string; title: string; items: ReadinessItem[] | null }> = [
    { key: "care", title: "Care and enrolment", items: care },
    { key: "bookings", title: "Bookings", items: bookings },
    ...(billing ? [{ key: "billing", title: "Billing", items: billing }] : []),
  ];
  if (parts.every((p) => p.items !== null && p.items.length === 0)) {
    return (
      <p className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-readiness="ready">
        Nothing waiting: the care record, bookings{billing ? " and billing" : ""} are each complete.
      </p>
    );
  }
  return (
    <Card id="readiness" title="Still to do">
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3" data-readiness="todo">
        {parts.map((p) => (
          <div key={p.key} data-ready-part={p.key} data-ready-count={p.items === null ? "unknown" : p.items.length}>
            <p className="flex items-center gap-2 text-sm font-semibold text-charcoal">
              {p.title}
              {p.items === null ? <Pill tone="warn">Unable to check</Pill> : p.items.length === 0 ? <Pill tone="ok">Ready</Pill> : <Pill tone="warn">{p.items.length} to do</Pill>}
            </p>
            {p.items && p.items.length > 0 && (
              <ul className="mt-1 flex flex-col">
                {p.items.slice(0, 5).map((i) => (
                  <li key={i.text}>
                    <Link href={i.href} className="flex min-h-[36px] items-center text-sm text-lilac-700 underline-offset-4 hover:underline">{i.text}</Link>
                  </li>
                ))}
                {p.items.length > 5 && <li className="text-[13px] text-charcoal/70">and {p.items.length - 5} more</li>}
              </ul>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
