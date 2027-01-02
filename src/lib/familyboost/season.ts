// Stage 5d: each quarter's FamilyBoost statements, from the quarter ending
// to every family having theirs. Pure (no database), so it's tested on its
// own. Statements are always worked out from issued invoices, so there's
// nothing to build in advance: what Earlydesk does by itself is notice the
// quarter has ended, check what's still in the way, and tell Ethan (Home →
// Needs you, and the steps at the top of Fees → FamilyBoost). Nothing is
// approved or emailed without him.

import { quarterByKey, quarterOf, type Quarter } from "@/lib/familyboost/quarters";

/** The first quarter Earlydesk prepares statements for. */
export const FIRST_SEASON_QUARTER = "2026-Q4";
/** How long after a quarter ends Home keeps reminding (statements still unsent). */
export const SEASON_DAYS = 120;
/** Before a quarter ends, a heads-up this many days ahead. */
export const HEADS_UP_DAYS = 14;

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "October–December 2026" */
export function quarterName(q: Quarter): string {
  const long = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const m = Number(q.start.slice(5, 7)) - 1;
  return `${long[m]}–${long[m + 2]} ${q.start.slice(0, 4)}`;
}
const dayMonth = (date: string) => `${Number(date.slice(8, 10))} ${SHORT_MONTHS[Number(date.slice(5, 7)) - 1]}`;

export type Season =
  /** The quarter has ended: statements can be approved and sent. */
  | { phase: "ended"; quarter: Quarter; endedOn: string; daysSinceEnd: number }
  /** The quarter ends soon: a heads-up to issue its invoices. */
  | { phase: "ending"; quarter: Quarter; endsOn: string; daysLeft: number }
  | null;

/** Which quarter needs attention today, if any. A quarter that ended within
 * SEASON_DAYS comes first (its statements may still be unsent); otherwise
 * the current quarter in its last HEADS_UP_DAYS. Never before 2026-Q4. */
export function seasonOn(today: string): Season {
  const first = quarterByKey(FIRST_SEASON_QUARTER)!;
  const current = quarterOf(today);
  const previous = quarterOf(addDays(current.start, -1));
  if (previous.start >= first.start) {
    const since = daysBetween(previous.end, today);
    if (since >= 1 && since <= SEASON_DAYS) return { phase: "ended", quarter: previous, endedOn: previous.end, daysSinceEnd: since };
  }
  if (current.start >= first.start) {
    const left = daysBetween(today, current.end);
    if (left >= 0 && left < HEADS_UP_DAYS) return { phase: "ending", quarter: current, endsOn: current.end, daysLeft: left };
  }
  return null;
}

/** What's known about a quarter's statements (cheap counts, for Home). */
export type SeasonCounts = {
  /** Invoices for weeks in the quarter that are still drafts. */
  draftInvoices: number;
  /** Families charged something in the quarter (issued invoices, or
   * confirmed weeks before Earlydesk), not counting those with FamilyBoost
   * statements turned off. */
  families: number;
  /** Current statements approved but not sent yet. */
  approved: number;
  /** Of those, the ones with no email to send to: they're given by hand, so they aren't waiting to be sent. */
  byHand?: number;
  /** Current statements sent. */
  sent: number;
  /** October–December 2026 only: weeks before Earlydesk still at Estimate,
   * and whether they've been worked out at all. null = not this quarter or
   * not available (before 0107). */
  historical: { worked: boolean; estimates: number } | null;
  /** false before 0108 (statements can't be approved or sent yet). */
  storedReady: boolean;
};

export type SeasonStep = {
  key: "invoices" | "before_earlydesk" | "statements" | "send";
  title: string;
  detail: string;
  done: boolean;
  actionLabel: string;
  href: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The steps for a quarter, in order. Shown at the top of Fees →
 * FamilyBoost; the first one not done is what Home → Needs you raises. */
export function seasonSteps(quarter: Quarter, c: SeasonCounts, ended: boolean): SeasonStep[] {
  const fb = `/finances/familyboost?quarter=${quarter.key}`;
  const steps: SeasonStep[] = [
    {
      key: "invoices",
      title: "Issue every invoice in the quarter",
      detail: c.draftInvoices
        ? `${plural(c.draftInvoices, "invoice for a week in", "invoices for weeks in")} ${quarterName(quarter)} ${c.draftInvoices === 1 ? "is" : "are"} still a draft. Drafts don't count on a statement.`
        : ended
          ? "Every invoice in the quarter has been issued."
          : `No drafts waiting so far. Issue the last week's invoices before ${dayMonth(quarter.end)}.`,
      done: c.draftInvoices === 0 && ended,
      actionLabel: "Open Invoices",
      href: "/finances/invoices",
    },
  ];
  if (c.historical) {
    const h = c.historical;
    steps.push({
      key: "before_earlydesk",
      title: "Confirm the fees before Earlydesk (1 Oct – 22 Nov)",
      detail: !h.worked ? "Not worked out yet: press Work out estimates, check each family, then confirm." : h.estimates ? `${plural(h.estimates, "week is", "weeks are")} still at Estimate.` : "All confirmed.",
      done: h.worked && h.estimates === 0,
      actionLabel: "Open Fees before Earlydesk",
      href: `${fb}#before-earlydesk`,
    });
  }
  const left = Math.max(0, c.families - c.approved - c.sent);
  steps.push({
    key: "statements",
    title: "Check and approve each family's statement",
    detail: !ended
      ? `Statements can be approved from ${dayMonth(addDays(quarter.end, 1))}.`
      : !c.storedReady
        ? "Needs the 0108 update in Supabase before statements can be approved."
        : left
          ? `${plural(left, "family", "families")} still to approve, of ${c.families}.`
          : c.families
            ? "All approved."
            : "No family was charged in this quarter.",
    done: ended && c.storedReady && left === 0,
    actionLabel: "Open FamilyBoost",
    href: fb,
  });
  const byHand = c.byHand ?? 0, toSend = c.approved - byHand;
  steps.push({
    key: "send",
    title: "Send them",
    detail: !ended || !c.storedReady ? "After approving." : toSend ? `${plural(toSend, "approved statement isn't", "approved statements aren't")} sent yet.` : c.sent ? `${c.sent} of ${c.families} sent.` : "Nothing approved yet.",
    done: ended && c.storedReady && toSend === 0 && c.sent + byHand >= c.families,
    actionLabel: "Open FamilyBoost",
    href: fb,
  });
  return steps;
}

export type SeasonNotice = {
  id: string;
  title: string;
  context: string;
  when: string;
  urgency: "high" | "medium" | "low";
  actionLabel: string;
  href: string;
};

/** The one line for Home → Needs you, or null when there's nothing to do. */
export function seasonNotice(season: Season, c: SeasonCounts | null): SeasonNotice | null {
  if (!season || !c) return null;
  const name = quarterName(season.quarter);
  if (season.phase === "ending") {
    const steps = seasonSteps(season.quarter, c, false);
    const hist = steps.find((s) => s.key === "before_earlydesk" && !s.done);
    // Before the end, only worth raising for the weeks before Earlydesk
    // (they take a while to check).
    if (!hist) return null;
    return {
      id: `familyboost-${season.quarter.key}-before`,
      title: `FamilyBoost: confirm the fees before Earlydesk for ${name}`,
      context: hist.detail,
      when: season.daysLeft === 0 ? "Quarter ends today" : `Quarter ends in ${plural(season.daysLeft, "day", "days")}`,
      urgency: "low",
      actionLabel: hist.actionLabel,
      href: hist.href,
    };
  }
  const steps = seasonSteps(season.quarter, c, true);
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  if (c.families === 0 && c.draftInvoices === 0 && next.key !== "before_earlydesk") return null;
  const urgency = season.daysSinceEnd > 30 ? "high" : "medium";
  const titles: Record<SeasonStep["key"], string> = {
    invoices: `FamilyBoost statements for ${name}: issue the last invoices first`,
    before_earlydesk: `FamilyBoost statements for ${name}: confirm the fees before Earlydesk`,
    statements: `FamilyBoost statements for ${name} are ready to check and approve`,
    send: `FamilyBoost statements for ${name}: some aren't sent yet`,
  };
  return {
    id: `familyboost-${season.quarter.key}`,
    title: titles[next.key],
    context: next.detail,
    when: `Quarter ended ${dayMonth(season.endedOn)}`,
    urgency,
    actionLabel: next.actionLabel,
    href: next.href,
  };
}
