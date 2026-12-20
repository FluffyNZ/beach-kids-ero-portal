import "server-only";
import { getStatementsDue } from "@/lib/data/statements-due";
import { createClient } from "@/lib/supabase/server";
import { seasonNotice, seasonOn } from "@/lib/familyboost/season";
import { getSeasonCounts } from "@/lib/data/familyboost-season";
import { getRosterRooms } from "@/lib/data/roster";
import type { RosterShift } from "@/lib/types";
import { getWeekdayRoomRoll, WEEKDAYS } from "@/lib/data/roster-ratios";
import { getDayStatuses } from "@/lib/data/day-status";
import { getStaffLeaveForRange } from "@/lib/data/calendar";
import { getFeeReview, type FeeReviewData } from "@/lib/data/finance-hub";
import { getOpenHazards } from "@/lib/data/health-safety";
import { hazardDateLabel, hazardDateSummary, openSinceLabel, statusReviewText, statusReviewWord } from "@/lib/health-safety/hazard-labels";
import { HAZARD_RISK_LABEL, STAFF_DOCUMENT_CATEGORY_LABEL } from "@/lib/constants";
import { floatRoomIdOf } from "@/lib/roster-activity";
import { pickupStatus, type ContactRow, type RestrictionRow } from "@/lib/children/records";
import { taskTitle } from "@/lib/tasks/order";
import { timeLabel } from "@/lib/calendar/dates";
import { displayName } from "@/lib/name-format";
import { addDays, formatCurrency, formatShortDate, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";
import { centreShortDays, shortDaysText, childGaps, homeTaskOrder, rosterJobWeek, upToDate, draftsWaiting, nextWeekday, type AreaState, type ChildGapInput, type DraftInvoiceRow } from "@/lib/home/desk";
import { getPayParityHome } from "@/lib/data/pay-parity-home";
import { readyCheckCount, readyCheckLines, readyCheckVisible } from "@/lib/fees/ready-check";
import { getSafetyData } from "@/lib/data/safety-checks";
import { getRegistrationMoveList } from "@/lib/data/registration";
import { loadTeacherCertificates } from "@/lib/certificates/load";
import type { TeacherCertificate } from "@/lib/certificates/current";
import { getPoliceVetsDue } from "@/lib/data/police-vets";
import { OVERSEAS_EXISTING_DEADLINE, reminderWords } from "@/lib/safety-checks/status";
import { centreNeeds, daysBetween, dueWords, getTodayOverview, nzDateOf, plural, relativeDayLabel, timedShifts, type AttentionItem, type AttentionUrgency, type TodayOverview } from "@/lib/data/home-dashboard";

// ---------------------------------------------------------------------------
// Home, the management "working desk": this week's jobs, Needs you and the
// open tasks. Today and Coming up are in lib/data/home-dashboard.ts; the
// rules themselves are in lib/home/desk.ts.
//
// Ground rules:
//   - Nothing here writes or changes any record.
//   - Every read's failure is kept. An area whose check couldn't be read is
//     reported as "couldn't check" — it is never counted as up to date.
//   - Daily hazard checks are deliberately not a Needs you line yet: none
//     are being recorded, so the line would be on every day.
// ---------------------------------------------------------------------------

/** Hazard notes older than this are summarised into one line pointing at
 * the register, so months-old notes don't permanently crowd Home. */
const HAZARD_RECENT_DAYS = 28;
/** A drafted email is mentioned once it has sat unsent this long. */
const DRAFT_STALE_DAYS = 2;
/** More than this many ERO checklist items (or overdue tasks) become one line. */
const COLLAPSE_OVER = 3;

function namesList(names: string[], max = 3): string {
  const shown = names.slice(0, max).join(", ");
  return names.length > max ? `${shown} + ${names.length - max} more` : shown;
}

function wordList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function timesList(times: string[]): string {
  return wordList(times.map((t) => timeLabel(t)));
}


// ---------------------------------------------------------------------------
// This week's fees — read once, used by the Fees job and by Needs you
// ---------------------------------------------------------------------------

export type FeeWeek = { ok: true; data: FeeReviewData } | { ok: false };

/** The Fees page's own figures for a week. Never throws. */
export async function loadFeeWeek(weekStart: string): Promise<FeeWeek> {
  try {
    return { ok: true, data: await getFeeReview(weekStart) };
  } catch {
    return { ok: false };
  }
}

// ---------------------------------------------------------------------------
// Needs you
// ---------------------------------------------------------------------------

/** Every area Needs you checks, in the order they're named. */
export const NEEDS_YOU_AREAS = [
  "rosters and cover",
  "children's records",
  "accident records",
  "drills",
  "hazards",
  "staff documents",
  "evidence documents",
  "fees",
  "FamilyBoost statements",
  "family emails",
  "ERO checklist",
  "tasks",
] as const;
type Area = (typeof NEEDS_YOU_AREAS)[number];

export type NeedsYou = {
  items: AttentionItem[];
  /** Areas that were checked on this load and had nothing. */
  clear: string[];
  /** Areas that couldn't be read — not counted as fine. */
  failed: string[];
};

export async function getNeedsYou(overview: TodayOverview, feeWeekP?: Promise<FeeWeek>, opts: { payParity?: boolean; safety?: boolean; registration?: boolean } = {}): Promise<NeedsYou> {
  const supabase = createClient();
  // Teaching Council registration (0140): management logins. Started now, read near the end.
  const registrationP = opts.registration
    ? Promise.all([getRegistrationMoveList(), loadTeacherCertificates(supabase, overview.today)]).catch(() => null)
    : Promise.resolve(undefined);
  // Pay parity (0119): admin logins only. Started now, read at the end.
  const payParityP = opts.payParity ? getPayParityHome().catch(() => null) : Promise.resolve(undefined);
  // Safety checking (0134): admin only. Started now, read near the end.
  const safetyP = opts.safety ? getSafetyData().catch(() => null) : Promise.resolve(undefined);
  const vetsDueP = opts.safety ? getPoliceVetsDue().catch(() => null) : Promise.resolve(null);
  const today = overview.today;
  const items: AttentionItem[] = [];
  const areas: AreaState[] = [];
  /** Records how an area's check went: failed beats found beats clear. */
  const mark = (area: Area, failed: boolean, countBefore: number) => areas.push({ area, state: failed ? "failed" : items.length > countBefore ? "found" : "clear" });

  const nextWeek = addDays(overview.weekStart, 7);
  // FamilyBoost (5d): only around a quarter's end, a few small counts.
  const season = seasonOn(today);
  const seasonCountsP = season ? getSeasonCounts(season.quarter, supabase).catch(() => null) : Promise.resolve(null);
  // Draft invoices not yet approved (the weekly job's drafts, or any made by hand).
  const invoiceDraftsP = Promise.resolve(
    supabase.from("invoices").select("id, week_start_date, created_at, approved_at, status, hold_reason").eq("status", "draft").is("approved_at", null),
  ).catch((e) => ({ data: null, error: e }));
  const [
    weeksResult,
    childrenResult,
    accidentsResult,
    drillResult,
    openHazards,
    staffResult,
    staffDocsResult,
    staffQualsResult,
    evidenceResult,
    draftsResult,
    criteriaResult,
    assessmentsResult,
    actionsResult,
    feeWeek,
  ] = await Promise.all([
    supabase.from("roster_weeks").select("id, week_start_date").in("week_start_date", [overview.weekStart, nextWeek]),
    supabase.from("children").select("id, full_name, start_date, allergy_status, bill_payer_id").eq("status", "active"),
    // Only the date and whether a parent has signed — no child or incident details.
    supabase.from("accident_illness_records").select("id, incident_date, parent_signed").eq("parent_signed", false),
    supabase.from("emergency_drills").select("drill_date, next_due_date").order("drill_date", { ascending: false }).limit(1),
    getOpenHazards().catch(() => null),
    supabase.from("staff").select("id, full_name").eq("status", "active"),
    supabase.from("staff_documents").select("id, staff_id, category, expiry_date").not("expiry_date", "is", null),
    supabase.from("staff_qualifications").select("staff_id, next_review_date").not("next_review_date", "is", null),
    supabase.from("evidence").select("id, title, review_date, expiry_date"),
    supabase.from("email_messages").select("id, staff_id, reminder_event_date, created_at, updated_at").eq("status", "draft"),
    supabase.from("ero_criteria").select("id, code, title"),
    supabase.from("criterion_assessments").select("criterion_id, compliance_status, evidence_status"),
    supabase.from("actions").select("id, description, due_date, status, criterion_id, responsible_person").neq("status", "completed"),
    feeWeekP ?? loadFeeWeek(overview.weekStart),
  ]);

  // --- Rosters and cover ----------------------------------------------------
  {
    const before = items.length;
    let failed = Boolean(weeksResult.error);
    const weekRows = (weeksResult.data ?? []) as Array<{ id: string; week_start_date: string }>;
    const enteredWeekIds = new Set<string>();
    if (!failed && weekRows.length > 0) {
      const { data, error } = await supabase.from("roster_shifts").select("week_id").in("week_id", weekRows.map((w) => w.id));
      if (error) failed = true;
      else ((data ?? []) as Array<{ week_id: string }>).forEach((s) => enteredWeekIds.add(s.week_id));
    }
    const entered = (weekStart: string) => weekRows.some((w) => w.week_start_date === weekStart && enteredWeekIds.has(w.id));

    if (!failed) {
      const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sun … 6 Sat
      const weekend = weekday === 0 || weekday === 6;
      // This week matters Monday to Friday; next week from Thursday on.
      if (!weekend && !entered(overview.weekStart)) {
        items.push({
          id: `roster-${overview.weekStart}`,
          category: "Roster",
          title: "This week's roster hasn't been entered",
          context: `Week of ${formatShortDate(overview.weekStart)}`,
          when: "This week",
          urgency: "high",
          actionLabel: "Open roster",
          href: `/roster?week=${overview.weekStart}`,
          sortKey: 0,
        });
      }
      if ((weekend || weekday >= 4) && !entered(nextWeek)) {
        items.push({
          id: `roster-${nextWeek}`,
          category: "Roster",
          title: "Next week's roster hasn't been entered",
          context: `Week of ${formatShortDate(nextWeek)}`,
          when: `Starts ${formatShortDate(nextWeek)}`,
          urgency: weekday === 4 ? "medium" : "high",
          actionLabel: "Open roster",
          href: `/roster?week=${nextWeek}`,
          sortKey: 1,
        });
      }
    }

    // Today, across the whole centre and going by bookings (floats count).
    // Earlydesk doesn't know who actually turns up, so this is a heads-up
    // for planning — not a statement that the centre is out of ratio.
    // Room-by-room figures aren't raised here; they're on Roster → Coverage.
    if (overview.shortNow) {
      const s = overview.shortNow;
      items.push({
        id: "centre-short",
        category: "Staffing",
        title: `On bookings, the centre is ${plural(s.short, "adult", "adults")} short at ${timesList(s.times)}`,
        context: `${s.needed} needed for the children booked · ${s.rostered} rostered, floats included${s.times.length > 1 ? " (at the tightest time)" : ""}`,
        when: "Today",
        urgency: "high",
        actionLabel: "Open roster",
        href: `/roster?week=${overview.weekStart}`,
        sortKey: 1,
      });
    } else if (overview.cover.some((c) => c.uncertain)) {
      items.push({
        id: "centre-ages",
        category: "Staffing",
        title: "Today's staffing can't be confirmed",
        context: `${plural(overview.unknownAges, "child booked today has", "children booked today have")} no date of birth, and it matters whether they're under two`,
        when: "Today",
        urgency: "medium",
        actionLabel: "Review ratios",
        href: "/roster/ratios",
        sortKey: 2,
      });
    }
    mark("rosters and cover", failed, before);
  }

  // --- Children's records -----------------------------------------------------
  {
    const before = items.length;
    let failed = Boolean(childrenResult.error);
    const kids = (childrenResult.data ?? []) as Array<{ id: string; full_name: string; start_date: string | null; allergy_status: string | null; bill_payer_id: string | null }>;
    if (!failed && kids.length > 0) {
      const ids = kids.map((k) => k.id);
      const [contactsResult, restrictionsResult] = await Promise.all([
        supabase.from("child_contacts").select("id, child_id, person_id, full_name, can_pick_up, forbidden_access").in("child_id", ids),
        supabase.from("child_access_restrictions").select("*").in("child_id", ids).is("archived_at", null),
      ]);
      // Without the contacts (or the restrictions on them) nobody can be said
      // to be cleared, so that half isn't guessed.
      const contactsOk = !contactsResult.error && !restrictionsResult.error;
      if (!contactsOk) failed = true;
      const contacts = (contactsResult.data ?? []) as ContactRow[];
      const restrictions = (restrictionsResult.data ?? []) as RestrictionRow[];
      const input: ChildGapInput[] = kids.map((k) => ({
        id: k.id,
        name: k.full_name,
        startDate: k.start_date,
        hasFamilyAccount: Boolean(k.bill_payer_id),
        allergyStatus: k.allergy_status,
        clearedToCollect: contactsOk
          ? pickupStatus(contacts.filter((c) => c.child_id === k.id), restrictions.filter((r) => r.child_id === k.id), today).filter((p) => p.cleared).length
          : 1, // unknown: never reported as "nobody"
      }));
      const gaps = childGaps(input, today);

      gaps.starting.forEach((c) => {
        const days = daysBetween(today, c.startDate);
        items.push({
          id: `starting-${c.id}`,
          category: "Children",
          title: `${displayName(c.name)} starts ${formatShortDate(c.startDate)} with gaps in their record`,
          context: c.gaps.map((g, i) => (i === 0 ? g.charAt(0).toUpperCase() + g.slice(1) : g)).join(" · "),
          when: relativeDayLabel(c.startDate, today),
          urgency: days <= 7 ? "high" : "medium",
          actionLabel: "Open child",
          href: `/children/${c.id}`,
          sortKey: 3 + days,
        });
      });
      if (gaps.nobodyToCollect.length > 0) {
        const list = gaps.nobodyToCollect;
        items.push({
          id: "children-collect",
          category: "Children",
          title: `Nobody is cleared to collect ${list.length === 1 ? displayName(list[0].name) : plural(list.length, "child", "children")}`,
          context: list.length === 1 ? "No contact is marked as able to collect" : namesList(list.map((c) => displayName(c.name))),
          when: null,
          urgency: "medium",
          actionLabel: list.length === 1 ? "Open contacts" : "Open pick-up list",
          href: list.length === 1 ? `/children/${list[0].id}?tab=contacts` : "/children/pickup",
          sortKey: 12,
        });
      }
      if (gaps.allergiesUnconfirmed.length > 0) {
        const list = gaps.allergiesUnconfirmed;
        items.push({
          id: "children-allergies",
          category: "Children",
          title: `Allergies not confirmed for ${list.length === 1 ? displayName(list[0].name) : plural(list.length, "child", "children")}`,
          context: list.length === 1 ? "Neither “none known” nor an allergy is recorded" : namesList(list.map((c) => displayName(c.name))),
          when: null,
          urgency: "medium",
          actionLabel: list.length === 1 ? "Open health" : "Open children",
          href: list.length === 1 ? `/children/${list[0].id}?tab=health` : "/children",
          sortKey: 13,
        });
      }
    }
    mark("children's records", failed, before);
  }

  // --- Accident records waiting on a signature -------------------------------------
  {
    const before = items.length;
    const unsigned = accidentsResult.error ? [] : ((accidentsResult.data ?? []) as Array<{ id: string; incident_date: string; parent_signed: boolean }>).filter((r) => !r.parent_signed);
    if (unsigned.length > 0) {
      const oldest = unsigned.map((r) => r.incident_date).sort()[0];
      items.push({
        id: "accidents-unsigned",
        category: "Health & safety",
        title: `${plural(unsigned.length, "accident record is", "accident records are")} waiting on a parent's signature`,
        context: unsigned.length === 1 ? `From ${formatShortDate(oldest)}` : `Oldest from ${formatShortDate(oldest)}`,
        when: null,
        urgency: daysBetween(oldest, today) > 7 ? "high" : "medium",
        actionLabel: "Open records",
        href: "/records/accidents-illness?signed=no",
        sortKey: 6,
      });
    }
    mark("accident records", Boolean(accidentsResult.error), before);
  }

  // --- Emergency drills ---------------------------------------------------------
  {
    const before = items.length;
    if (!drillResult.error) {
      const last = ((drillResult.data ?? []) as Array<{ drill_date: string; next_due_date: string | null }>)[0];
      const dueDays = last?.next_due_date ? daysBetween(today, last.next_due_date) : null;
      if (!last || (dueDays !== null && dueDays <= 30)) {
        const words = dueDays !== null ? dueWords(dueDays) : { when: "None logged yet", urgency: "medium" as AttentionUrgency };
        items.push({
          id: "drill",
          category: "Health & safety",
          title: "Emergency drill due",
          context: last ? `Last drill ${formatShortDate(last.drill_date)}` : "No drill has been logged yet",
          when: words.when,
          urgency: words.urgency,
          actionLabel: "Log drill",
          href: "/emergency-drills",
          sortKey: 30 + (dueDays ?? 0),
        });
      }
    }
    mark("drills", Boolean(drillResult.error), before);
  }

  // --- Hazards -------------------------------------------------------------------
  // One line per open hazard ENTRY from the last few weeks; older ones are
  // one line pointing at the register. Entries are never merged because
  // their wording looks alike. Dates use the same wording as Health & Safety.
  {
    const before = items.length;
    const openEntries = openHazards ?? [];
    const recentEntries: typeof openEntries = [];
    const olderEntries: typeof openEntries = [];
    openEntries.forEach((h) => {
      const ref = h.foundOn ?? (h.weekStart || nzDateOf(h.createdAt));
      (daysBetween(ref, today) <= HAZARD_RECENT_DAYS ? recentEntries : olderEntries).push(h);
    });
    const riskRank = { high: 0, medium: 1, low: 2 } as const;
    recentEntries.forEach((h) => {
      const review = statusReviewWord(h);
      items.push({
        id: `hazard-${h.id}`,
        category: "Hazard",
        title: h.description,
        context: [h.roomName, `${HAZARD_RISK_LABEL[h.risk]} risk`, review ? statusReviewText(review) : null].filter(Boolean).join(" · "),
        when: openSinceLabel(h, today) ?? hazardDateLabel(h, today),
        urgency: h.risk === "high" ? "high" : "medium",
        actionLabel: "Review hazard",
        href: h.href,
        sortKey: 5 + riskRank[h.risk],
      });
    });
    if (olderEntries.length > 0) {
      const rooms = Array.from(new Set(olderEntries.map((h) => h.roomName))).sort();
      const toReview = olderEntries.filter((h) => statusReviewWord(h)).length;
      items.push({
        id: "hazard-older",
        category: "Hazard",
        title: `${plural(olderEntries.length, "hazard entry", "hazard entries")} from earlier weeks still marked open`,
        context: [
          rooms.join(", "),
          olderEntries.length > 1 ? "each entry counted separately" : null,
          toReview > 0 ? `${plural(toReview, "entry says", "entries say")} it was dealt with — manager to review status` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        when: hazardDateSummary(olderEntries, today),
        urgency: "low",
        actionLabel: "Review hazard register",
        href: "/records/hazards/register",
        sortKey: 40,
      });
    }
    mark("hazards", openHazards === null, before);
  }

  // --- Staff documents and qualifications ------------------------------------------
  {
    const before = items.length;
    const failed = Boolean(staffResult.error || staffDocsResult.error || staffQualsResult.error);
    const staffById = new Map<string, string>(((staffResult.data ?? []) as Array<{ id: string; full_name: string }>).map((s): [string, string] => [s.id, s.full_name]));
    if (!staffResult.error) {
      ((staffDocsResult.data ?? []) as Array<{ id: string; staff_id: string; category: string; expiry_date: string | null }>).forEach((d) => {
        const name = staffById.get(d.staff_id);
        if (!name || !d.expiry_date) return; // former staff don't clutter Home
        const days = daysBetween(today, d.expiry_date);
        if (days > 30) return;
        items.push({
          id: `staffdoc-${d.id}`,
          category: "Staff",
          title: `${STAFF_DOCUMENT_CATEGORY_LABEL[d.category as StaffDocumentCategory] ?? "Document"} ${days < 0 ? "has expired" : "expires soon"}`,
          context: name,
          when: days < 0 ? `Expired ${plural(Math.abs(days), "day", "days")} ago` : days === 0 ? "Expires today" : `Expires in ${plural(days, "day", "days")}`,
          urgency: dueWords(days).urgency,
          actionLabel: "Review document",
          href: `/staff/${d.staff_id}`,
          sortKey: 20 + days,
        });
      });
      ((staffQualsResult.data ?? []) as Array<{ staff_id: string; next_review_date: string | null }>).forEach((q) => {
        const name = staffById.get(q.staff_id);
        if (!name || !q.next_review_date) return;
        const days = daysBetween(today, q.next_review_date);
        if (days > 30) return;
        const { when, urgency } = dueWords(days);
        items.push({
          id: `qual-${q.staff_id}`,
          category: "Staff",
          title: "Qualification review due",
          context: name,
          when,
          urgency,
          actionLabel: "Review qualification",
          href: `/staff/${q.staff_id}`,
          sortKey: 25 + days,
        });
      });
    }
    mark("staff documents", failed, before);
  }

  // --- Evidence documents due for review ----------------------------------------------
  {
    const before = items.length;
    ((evidenceResult.data ?? []) as Array<{ id: string; title: string; review_date: string | null; expiry_date: string | null }>).forEach((e) => {
      const dates = [e.review_date, e.expiry_date].filter((d): d is string => Boolean(d));
      if (dates.length === 0) return;
      const soonest = dates.map((d) => daysBetween(today, d)).sort((a, b) => a - b)[0];
      if (soonest > 30) return;
      const { when, urgency } = dueWords(soonest);
      items.push({
        id: `evidence-${e.id}`,
        category: "Document",
        title: e.title,
        context: "Evidence library",
        when: soonest < 0 ? when.replace("Overdue", "Review overdue") : when.replace("Due", "Review due"),
        urgency,
        actionLabel: "Review document",
        href: "/evidence",
        sortKey: 20 + soonest,
      });
    });
    mark("evidence documents", Boolean(evidenceResult.error), before);
  }

  // --- Fees with nobody to bill -----------------------------------------------------------
  {
    const before = items.length;
    if (feeWeek.ok) {
      const unlinked = feeWeek.data.rows.find((r) => r.status === "unlinked");
      if (unlinked && unlinked.children.length > 0) {
        const amount = feeWeek.data.totals.unlinkedParentPays;
        items.push({
          id: "fees-unlinked",
          category: "Fees",
          title: `${plural(unlinked.children.length, "child has", "children have")} fees this week and no family account to bill`,
          context: amount > 0 ? `${formatCurrency(amount)} for the week of ${formatShortDate(feeWeek.data.weekStart)}` : `Week of ${formatShortDate(feeWeek.data.weekStart)}`,
          when: "This week",
          urgency: "medium",
          actionLabel: "Open Fees",
          href: `/finances/fees?week=${feeWeek.data.weekStart}&status=unlinked`,
          sortKey: 8,
        });
      }
    }
    // Mondays: the Fees check before Tuesday's drafts (F3), when something isn't ready.
    if (feeWeek.ok && new Date(`${today}T00:00:00Z`).getUTCDay() === 1 && readyCheckVisible(today, feeWeek.data.weekStart, feeWeek.data.rows)) {
      const lines = readyCheckLines({ weekStart: feeWeek.data.weekStart, closures: feeWeek.data.closures, rows: feeWeek.data.rows, movers: [] });
      const n = readyCheckCount(lines);
      if (n > 0)
        items.push({
          id: "fees-ready-check",
          category: "Fees",
          title: `Fees check: ${plural(n, "thing", "things")} before Tuesday's drafts`,
          context: lines.filter((l) => l.state === "look" || l.state === "failed").map((l) => l.label).join(" · "),
          when: "Today",
          urgency: "medium",
          actionLabel: "Open the check",
          href: `/finances/fees?week=${feeWeek.data.weekStart}`,
          sortKey: 6,
        });
    }
    // Drafts that have waited a day for approval (nothing is sent until they are).
    const draftsRes = (await invoiceDraftsP) as { data: DraftInvoiceRow[] | null; error: unknown };
    const waiting = draftsRes.error ? null : draftsWaiting(draftsRes.data ?? [], new Date());
    if (waiting) {
      const weeks = waiting.weeks.map((w) => formatShortDate(w));
      const ready = waiting.count - waiting.held;
      items.push({
        id: "invoice-drafts",
        category: "Fees",
        title: `${plural(waiting.count, "draft invoice is", "draft invoices are")} waiting for approval`,
        context: [
          weeks.length === 1 ? `Week of ${weeks[0]}` : `Weeks of ${weeks.join(", ")}`,
          waiting.held > 0 ? (ready > 0 ? `${ready} ready, ${waiting.held} on hold` : `all ${waiting.held} on hold`) : null,
          `drafted ${formatShortDate(nzDateOf(waiting.oldestCreatedAt))}`,
        ]
          .filter(Boolean)
          .join(" · "),
        when: waiting.days >= 1 ? `Waiting ${plural(waiting.days, "day", "days")}` : "Since yesterday",
        urgency: waiting.days >= 3 ? "high" : "medium",
        actionLabel: "Review drafts",
        href: "/finances/invoices?status=drafts",
        sortKey: 7,
      });
    }
    // Statements due under each family's own setting (weekly, fortnightly or monthly). Never sent by themselves.
    const statementsDue = await getStatementsDue().catch(() => null);
    if (statementsDue && statementsDue.length) {
      items.push({
        id: "statements-due",
        category: "Fees",
        title: `Statements ready to send (${plural(statementsDue.length, "family", "families")})`,
        context: "Families who asked for a regular statement. Check each one and send it yourself.",
        when: "Today",
        urgency: "low",
        actionLabel: "See who",
        href: "/finances/statements/due",
        sortKey: 8,
      });
    }
    mark("fees", !feeWeek.ok || Boolean(draftsRes.error), before);
  }

  // --- FamilyBoost statements (5d) ------------------------------------------------------------
  // From the day after a quarter ends until every family's statement is
  // sent: what's in the way, one step at a time. Nothing is approved or
  // emailed by itself.
  {
    const before = items.length;
    const counts = await seasonCountsP;
    const notice = seasonNotice(season, counts);
    if (notice) {
      items.push({
        id: notice.id,
        category: "FamilyBoost",
        title: notice.title,
        context: notice.context,
        when: notice.when,
        urgency: notice.urgency,
        actionLabel: notice.actionLabel,
        href: notice.href,
        sortKey: 9,
      });
    }
    // Only checked around a quarter's end; otherwise not listed at all.
    if (season) mark("FamilyBoost statements", counts === null, before);
  }

  // --- Emails drafted to families and not sent ------------------------------------------------
  // A draft prepared ahead for a birthday or first day that hasn't come yet
  // is waiting, not forgotten.
  {
    const before = items.length;
    const stale = ((draftsResult.data ?? []) as Array<{ id: string; staff_id: string | null; reminder_event_date: string | null; created_at: string; updated_at: string | null }>)
      .filter((d) => !d.staff_id)
      .filter((d) => !d.reminder_event_date || d.reminder_event_date <= today)
      .map((d) => nzDateOf(d.updated_at ?? d.created_at))
      .filter((date) => daysBetween(date, today) >= DRAFT_STALE_DAYS)
      .sort();
    if (stale.length > 0) {
      items.push({
        id: "email-drafts",
        category: "Email",
        title: `${plural(stale.length, "drafted email hasn't", "drafted emails haven't")} been sent`,
        context: stale.length === 1 ? `Drafted ${formatShortDate(stale[0])}` : `Oldest drafted ${formatShortDate(stale[0])}`,
        when: null,
        urgency: "medium",
        actionLabel: "Open drafts",
        href: "/email/history?status=draft",
        sortKey: 14,
      });
    }
    mark("family emails", Boolean(draftsResult.error), before);
  }

  const criterionById = new Map<string, { id: string; code: string; title: string }>(
    ((criteriaResult.data ?? []) as Array<{ id: string; code: string; title: string }>).map((c): [string, { id: string; code: string; title: string }] => [c.id, c])
  );

  // --- ERO checklist (standing items) ---------------------------------------------------------
  {
    const before = items.length;
    const ero: AttentionItem[] = [];
    let notCompliant = 0;
    let unsure = 0;
    let evidenceOnly = 0;
    ((assessmentsResult.data ?? []) as Array<{ criterion_id: string; compliance_status: string; evidence_status: string }>).forEach((a) => {
      const criterion = criterionById.get(a.criterion_id);
      if (!criterion) return;
      const status = a.compliance_status;
      const evidenceMissing = a.evidence_status === "missing" && status !== "not_assessed" && status !== "na";
      if (status === "no" || status === "unsure") {
        if (status === "no") notCompliant += 1;
        else unsure += 1;
        // One row per criterion — missing evidence is mentioned alongside.
        ero.push({
          id: `criterion-${criterion.id}-${status}`,
          category: "ERO checklist",
          title: `${criterion.code} — ${criterion.title}`,
          context: `${status === "no" ? "Marked not compliant" : "Marked unsure"}${evidenceMissing ? " · evidence missing" : ""}`,
          when: null,
          urgency: status === "no" ? "medium" : "low",
          actionLabel: "Review criterion",
          href: `/checklist/${criterion.code}`,
          sortKey: 50,
        });
      } else if (evidenceMissing) {
        evidenceOnly += 1;
        ero.push({
          id: `criterion-${criterion.id}-evidence`,
          category: "ERO checklist",
          title: `${criterion.code} — ${criterion.title}`,
          context: "Evidence still missing",
          when: null,
          urgency: "low",
          actionLabel: "Add evidence",
          href: `/checklist/${criterion.code}`,
          sortKey: 55,
        });
      }
    });
    if (ero.length > COLLAPSE_OVER) {
      items.push({
        id: "ero-checklist",
        category: "ERO checklist",
        title: `${ero.length} ERO checklist items need a look`,
        context: [
          notCompliant > 0 ? `${notCompliant} marked not compliant` : null,
          unsure > 0 ? `${unsure} marked unsure` : null,
          evidenceOnly > 0 ? `${evidenceOnly} with evidence missing` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        when: null,
        urgency: notCompliant > 0 ? "medium" : "low",
        actionLabel: "Open checklist",
        href: "/checklist",
        sortKey: 50,
      });
    } else items.push(...ero);
    mark("ERO checklist", Boolean(criteriaResult.error || assessmentsResult.error), before);
  }

  // --- Tasks that are overdue or due today -----------------------------------------------------
  // Everything else that's open is in the Tasks card beside this list.
  {
    const before = items.length;
    const due = ((actionsResult.data ?? []) as Array<{ id: string; description: string; due_date: string | null; criterion_id: string | null; responsible_person: string | null }>)
      .filter((a) => a.due_date && a.due_date <= today)
      .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
    if (due.length > COLLAPSE_OVER) {
      items.push({
        id: "tasks-due",
        category: "Task",
        title: `${due.length} tasks are overdue or due today`,
        context: `Oldest was due ${formatShortDate(due[0].due_date!)}`,
        when: dueWords(daysBetween(today, due[0].due_date!)).when,
        urgency: "high",
        actionLabel: "Open tasks",
        href: "/tasks",
        sortKey: 10,
      });
    } else {
      due.forEach((a) => {
        const criterion = a.criterion_id ? criterionById.get(a.criterion_id) : undefined;
        const days = daysBetween(today, a.due_date!);
        const { when, urgency } = dueWords(days);
        items.push({
          id: `action-${a.id}`,
          category: "Task",
          title: taskTitle(a.description ?? ""),
          context: criterion ? `ERO criterion ${criterion.code}` : a.responsible_person?.trim() || null,
          when,
          urgency,
          actionLabel: "Open task",
          href: criterion ? `/checklist/${criterion.code}` : `/tasks?open=${a.id}`,
          sortKey: 10 + days,
        });
      });
    }
    mark("tasks", Boolean(actionsResult.error), before);
  }

  // --- Pay parity (admin only) ---------------------------------------------
  {
    const before = items.length;
    const home = await payParityP;
    const view = home?.view ?? null;
    if (home === null) areas.push({ area: "pay parity", state: "failed" });
    // Only named as an area once someone is tracked: otherwise there's nothing to check.
    else if (home && view && view.ready && view.teachers.some((t) => t.tracked)) {
      // Nearing a step shows under Coming up (with Prepare email), not here.
      view.alerts
        .filter((a) => a.kind !== "soon")
        .forEach((a) =>
          items.push({ id: a.id, category: "Pay parity", title: a.title, context: a.context, when: a.when, urgency: a.urgency, actionLabel: a.kind === "due" ? "Review step" : "Open pay parity", href: a.href, sortKey: a.sortKey }),
        );
      // A recorded step: its confirmation email and letter.
      home.confirmations.forEach((c) =>
        items.push({ id: c.id, category: "Pay parity", title: c.title, context: c.context, when: null, urgency: "medium", actionLabel: c.action.label, href: c.action.href, sortKey: 2 }),
      );
      areas.push({ area: "pay parity", state: items.length > before ? "found" : "clear" });
    }
  }

  // --- Safety checking (admin only) ---------------------------------------------
  {
    const before = items.length;
    const safety = await safetyP;
    if (safety === null || safety?.state === "error") areas.push({ area: "safety checks", state: "failed" });
    else if (safety?.state === "ready") {
      for (const p of safety.people) {
        if (!p.reminder || p.daysLeft === null || !p.current) continue;
        const overdue = p.reminder === "overdue";
        items.push({
          id: `safety-${p.staffId}`,
          category: "Safety check",
          title: `${p.name}'s safety check ${overdue ? "is overdue" : "is due"}`,
          context: `Next check due ${formatShortDate(p.current.next_due)} · last done ${formatShortDate(p.current.completed_on)}`,
          when: reminderWords(p.reminder, p.daysLeft),
          urgency: overdue || p.reminder === 7 ? "high" : p.reminder === 30 ? "medium" : "low",
          actionLabel: p.inProgress ? "Continue check" : "Start recheck",
          href: p.inProgress ? `/staff/${p.staffId}/safety-check?check=${p.inProgress.id}` : `/staff/${p.staffId}?tab=documents#panel-safety-checking`,
          sortKey: overdue ? 0 : p.daysLeft,
        });
      }
      // Checks started in Earlydesk and not finished (when no reminder already points there).
      for (const p of safety.people) {
        if (!p.inProgress || (p.reminder && p.current)) continue;
        items.push({
          id: `safety-progress-${p.staffId}`,
          category: "Safety check",
          title: `${p.name}'s ${p.inProgress.kind === "initial" ? "safety check" : "safety recheck"} is in progress`,
          context: `Started ${formatShortDate(nzDateOf(p.inProgress.created_at))} · not complete until it's signed`,
          when: null,
          urgency: "medium",
          actionLabel: "Continue check",
          href: `/staff/${p.staffId}/safety-check?check=${p.inProgress.id}`,
          sortKey: 20,
        });
      }
      for (const p of safety.people.filter((x) => x.notSuitable)) {
        items.push({
          id: `safety-not-suitable-${p.staffId}`,
          category: "Safety check",
          title: `${p.name}'s safety check recorded Not suitable`,
          context: `Decided ${formatShortDate(p.current?.completed_on ?? null)} · needs management review`,
          when: null,
          urgency: "high",
          actionLabel: "Open safety checking",
          href: `/staff/${p.staffId}?tab=documents#panel-safety-checking`,
          sortKey: 1,
        });
      }
      const missing = safety.people.filter((p) => p.status === "missing" || (p.status === "needs_review" && !p.notSuitable));
      if (missing.length > 0) {
        const uploads = missing.filter((p) => p.status === "needs_review").length;
        items.push({
          id: "safety-missing",
          category: "Safety check",
          title: `${plural(missing.length, "staff member has", "staff members have")} no safety check recorded`,
          context: uploads > 0 ? `${uploads} with a Safety Checking upload to record with its date` : "Record each check with its date",
          when: null,
          urgency: "high",
          actionLabel: "Open safety checking",
          href: "/staff/safety-checking?show=missing",
          sortKey: 3,
        });
      }
      const overseas = safety.people.filter((p) => p.overseasOutstanding).length;
      if (overseas > 0) {
        const left = daysBetween(today, OVERSEAS_EXISTING_DEADLINE);
        items.push({
          id: "safety-overseas",
          category: "Safety check",
          title: `${plural(overseas, "core worker's", "core workers'")} overseas convictions to consider`,
          context: `Required for existing core workers by ${formatShortDate(OVERSEAS_EXISTING_DEADLINE)}`,
          when: left < 0 ? `Overdue by ${-left} days` : `${left} days left`,
          urgency: left <= 30 ? "high" : left <= 90 ? "medium" : "low",
          actionLabel: "Show who",
          href: "/staff/safety-checking?show=overseas",
          sortKey: 30,
        });
      }
      // Police vet results of people who have left (0137): an admin confirms each destruction.
      const vetsDue = await vetsDueP;
      if (vetsDue && vetsDue.length > 0) {
        const total = vetsDue.reduce((n, d) => n + d.count, 0);
        items.push({
          id: "police-vets-due",
          category: "Safety check",
          title: `${plural(total, "Police vet result is", "Police vet results are")} due for secure destruction`,
          context: `${vetsDue.map((d) => d.name).slice(0, 3).join(", ")}${vetsDue.length > 3 ? ` and ${vetsDue.length - 3} more` : ""} ${vetsDue.length === 1 ? "has" : "have"} left`,
          when: null,
          urgency: "medium",
          actionLabel: vetsDue.length === 1 ? "Open their results" : "Show who",
          href: vetsDue.length === 1 ? `/staff/${vetsDue[0].staffId}?tab=documents#panel-police-vets` : "/staff/safety-checking#police-vets-due",
          sortKey: 25,
        });
      }
      areas.push({ area: "safety checks", state: items.length > before ? "found" : "clear" });
    }
  }

  // --- Teaching Council registration (management) ------------------------------
  // Expiring and expired certificates show under Coming up (with Prepare email); these are the rest.
  {
    const before = items.length;
    const reg = await registrationP;
    if (reg === null) areas.push({ area: "Teaching Council registrations", state: "failed" });
    else if (reg && reg[0].state === "ready") {
      const [move, certs] = reg as [Extract<Awaited<ReturnType<typeof getRegistrationMoveList>>, { state: "ready" }>, Map<string, TeacherCertificate>];
      const active = new Map(move.rows.map((r) => [r.staffId, r.name]));
      const awaiting = Array.from(certs.values()).filter((c) => c.source === "records" && c.awaiting && active.has(c.staffId) && c.state !== "expired");
      if (awaiting.length > 0) {
        const names = awaiting.map((c) => active.get(c.staffId)!).sort((a, b) => a.localeCompare(b));
        items.push({
          id: "registration-awaiting",
          category: "Teaching Council",
          title: awaiting.length === 1 ? `${names[0]}'s practising certificate is awaiting verification` : `${awaiting.length} practising certificates are awaiting verification`,
          context: `${awaiting.length === 1 ? "" : `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} · `}Check the Teaching Council register and record it`,
          when: null,
          urgency: "low",
          actionLabel: awaiting.length === 1 ? "Verify" : "Show who",
          href: awaiting.length === 1 ? `/staff/${awaiting[0].staffId}?tab=qualifications#panel-registration` : "/staff/registrations?show=awaiting",
          sortKey: 40,
        });
      }
      const toSort = move.rows.filter((r) => r.plan.kind === "ready" || r.plan.kind === "review" || r.plan.kind === "missing");
      if (toSort.length > 0) {
        const review = toSort.filter((r) => r.plan.kind === "review").length;
        items.push({
          id: "registration-review",
          category: "Teaching Council",
          title: `${plural(toSort.length, "staff member's registration details need", "staff members' registration details need")} setting up`,
          context: [
            `${toSort.filter((r) => r.plan.kind === "ready").length} ready to move`,
            review ? `${review} to review` : null,
            `${toSort.filter((r) => r.plan.kind === "missing").length} missing`,
          ].filter((x) => x && !/^0 /.test(x)).join(" · "),
          when: null,
          urgency: review > 0 ? "medium" : "low",
          actionLabel: "Open registration details",
          href: "/staff/registrations/move",
          sortKey: 41,
        });
      }
      areas.push({ area: "Teaching Council registrations", state: items.length > before ? "found" : "clear" });
    }
  }

  const urgencyRank: Record<AttentionUrgency, number> = { high: 0, medium: 1, low: 2 };
  items.sort((a, b) => urgencyRank[a.urgency] - urgencyRank[b.urgency] || a.sortKey - b.sortKey);
  return { items, ...upToDate(areas) };
}

/** What Needs you shows if the whole check broke: nothing was checked, so
 * nothing is called fine. */
export function needsYouUnreadable(today: string = nzTodayDateString()): NeedsYou {
  // FamilyBoost is only checked around a quarter's end.
  return { items: [], clear: [], failed: NEEDS_YOU_AREAS.filter((a) => a !== "FamilyBoost statements" || seasonOn(today) !== null) };
}

// ---------------------------------------------------------------------------
// This week's jobs
// ---------------------------------------------------------------------------

export type JobTile = {
  key: "fees" | "roster" | "leave";
  title: string;
  /** Which week, or what the job covers. */
  scope: string;
  state: string;
  detail: string;
  tone: "ready" | "attention" | "action" | "neutral";
  chip: string | null;
  button: { label: string; href: string } | null;
  /** True when the job's records couldn't be read. */
  failed?: boolean;
};

function failedTile(key: JobTile["key"], title: string, scope: string, href: string): JobTile {
  return { key, title, scope, state: "Couldn't check", detail: "This couldn't be loaded just now. Refresh the page, or open it to see.", tone: "neutral", chip: null, button: { label: `Open ${title}`, href }, failed: true };
}

function feesJob(weekStart: string, feeWeek: FeeWeek): JobTile {
  const scope = `Week of ${formatShortDate(weekStart)}`;
  const href = `/finances/fees?week=${weekStart}`;
  if (!feeWeek.ok) return failedTile("fees", "Fees", scope, href);
  const { rows, totals } = feeWeek.data;
  const linked = rows.filter((r) => r.billPayerId);
  const count = (status: string) => linked.filter((r) => r.status === status).length;
  const invoiced = count("invoiced") + count("changed");
  const changed = count("changed");
  const ready = count("ready");
  const onHold = count("on_hold");
  const unlinked = rows.find((r) => r.status === "unlinked");
  const unlinkedCount = unlinked?.children.length ?? 0;

  if (linked.length === 0 && unlinkedCount === 0) {
    return { key: "fees", title: "Fees", scope, state: "Nothing to bill", detail: "No fees are worked out for this week.", tone: "neutral", chip: null, button: { label: "Open Fees", href } };
  }
  const allInvoiced = linked.length > 0 && invoiced === linked.length;
  const state = allInvoiced
    ? `All ${linked.length} invoiced`
    : invoiced > 0
      ? `${invoiced} of ${linked.length} invoiced`
      : ready > 0
        ? `${ready} of ${linked.length} ready to invoice`
        : "Not invoiced yet";
  const detail = [
    `${formatCurrency(totals.parentPays)} for families to pay`,
    invoiced > 0 && !allInvoiced && ready > 0 ? `${ready} ready` : null,
    onHold > 0 ? `${onHold} with 20 Hours ECE to confirm` : null,
    changed > 0 ? `${changed} changed since invoicing` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    key: "fees",
    title: "Fees",
    scope,
    state,
    detail,
    tone: unlinkedCount > 0 || changed > 0 ? "attention" : allInvoiced ? "ready" : ready > 0 ? "attention" : "neutral",
    chip: unlinkedCount > 0 ? (totals.unlinkedParentPays > 0 ? `${formatCurrency(totals.unlinkedParentPays)} with no family account` : `${plural(unlinkedCount, "child", "children")} with no family account`) : null,
    button: { label: allInvoiced && changed === 0 ? "Open Fees" : "Review fees", href },
  };
}

async function rosterJob(today: string): Promise<JobTile> {
  const supabase = createClient();
  const thisWeek = mondayOfDateString(today);
  const nextWeek = addDays(thisWeek, 7);
  try {
    // Read here, with the error kept: the shared roster loader can't tell
    // "no roster" from "couldn't read".
    const { data: weekRows, error } = await supabase.from("roster_weeks").select("id, week_start_date, status, needs_review").in("week_start_date", [thisWeek, nextWeek]);
    if (error) return failedTile("roster", "Roster", `Week of ${formatShortDate(thisWeek)}`, `/roster?week=${thisWeek}`);
    const rows = (weekRows ?? []) as Array<{ id: string; week_start_date: string; status: string; needs_review: boolean | null }>;
    const thisRow = rows.find((r) => r.week_start_date === thisWeek);
    const thisApproved = Boolean(thisRow && thisRow.status === "approved" && !thisRow.needs_review);
    const week = rosterJobWeek(today, thisApproved);
    const scope = `${week === thisWeek ? "This week" : "Next week"} · ${formatShortDate(week)}`;
    const href = `/roster?week=${week}`;

    const weekRow = rows.find((r) => r.week_start_date === week);
    let shifts: RosterShift[] = [];
    if (weekRow) {
      const { data: shiftRows, error: shiftError } = await supabase.from("roster_shifts").select("*").eq("week_id", weekRow.id);
      if (shiftError) return failedTile("roster", "Roster", scope, href);
      shifts = (shiftRows ?? []) as RosterShift[];
    }
    if (!weekRow || shifts.length === 0) {
      return {
        key: "roster",
        title: "Roster",
        scope,
        state: "Not started",
        detail: "No shifts have been entered yet.",
        tone: week === thisWeek ? "action" : "attention",
        chip: null,
        button: { label: "Start roster", href },
      };
    }

    // Going by bookings, the days that week on which the whole centre
    // (floats included) wouldn't have enough adults at a check time.
    const dates = WEEKDAYS.map((_, i) => addDays(week, i));
    const dayStatus = await getDayStatuses(week, dates[4]).catch(() => null);
    const [rooms, rolls, leave] = await Promise.all([
      getRosterRooms(),
      Promise.all(WEEKDAYS.map((w, i) => getWeekdayRoomRoll(w.key, new Date(`${dates[i]}T12:00:00Z`), dayStatus?.centreDays[dates[i]], dates[i]))),
      getStaffLeaveForRange(week, addDays(week, 5)),
    ]);
    const floatRoomId = floatRoomIdOf(rooms);
    const shortDays = centreShortDays(
      dates.map((date, i) => ({
        date,
        needs: centreNeeds(rolls[i]),
        shifts: timedShifts(shifts.filter((s) => s.shift_date === date), floatRoomId),
        awayAllDay: new Set(leave.filter((l) => l.status === "approved" && !l.start_time && date >= l.start_date && date <= l.end_date).map((l) => l.staff_id)),
      }))
    );

    const approved = weekRow.status === "approved";
    const changed = approved && Boolean(weekRow.needs_review);
    return {
      key: "roster",
      title: "Roster",
      scope,
      state: changed ? "Changed since approval" : approved ? "Approved" : "Draft",
      detail: shortDays.length > 0 ? shortDaysText(shortDays) : "Enough staff are rostered for the children booked, every day (floats included).",
      tone: shortDays.length > 0 || changed || !approved ? "attention" : "ready",
      chip: shortDays.length > 0 ? `${plural(shortDays.length, "day", "days")} short` : null,
      button: { label: approved && !changed ? "Open roster" : "Continue roster", href },
    };
  } catch {
    return failedTile("roster", "Roster", `Week of ${formatShortDate(thisWeek)}`, `/roster?week=${thisWeek}`);
  }
}

async function leaveJob(today: string): Promise<JobTile> {
  const supabase = createClient();
  const href = "/roster/leave";
  const [requests, staff] = await Promise.all([
    supabase.from("staff_leave").select("id, staff_id, start_date").eq("status", "requested").gte("end_date", today).order("start_date", { ascending: true }),
    supabase.from("staff").select("id, full_name"),
  ]);
  if (requests.error) return failedTile("leave", "Leave", "Requests from staff", href);
  const rows = (requests.data ?? []) as Array<{ id: string; staff_id: string; start_date: string }>;
  if (rows.length === 0) {
    return { key: "leave", title: "Leave", scope: "Requests from staff", state: "Nothing waiting", detail: "No leave requests to decide.", tone: "ready", chip: null, button: { label: "Open leave", href } };
  }
  const nameById = new Map<string, string>(((staff.data ?? []) as Array<{ id: string; full_name: string }>).map((s): [string, string] => [s.id, s.full_name]));
  const names = Array.from(new Set(rows.map((r) => nameById.get(r.staff_id)?.trim().split(/\s+/)[0] ?? "A staff member")));
  const first = rows.map((r) => r.start_date).sort()[0];
  const soon = daysBetween(today, first) <= 14;
  return {
    key: "leave",
    title: "Leave",
    scope: "Requests from staff",
    state: `${plural(rows.length, "request", "requests")} waiting`,
    detail: `From ${namesList(names)} · earliest starts ${formatShortDate(first)}`,
    tone: soon ? "action" : "attention",
    chip: soon ? "Starts within 2 weeks" : null,
    button: { label: "Review leave", href },
  };
}

/** The three weekly jobs, each with where it's up to. A job whose records
 * couldn't be read says so; the others still show. */
export async function getJobs(today: string, feeWeekP?: Promise<FeeWeek>): Promise<JobTile[]> {
  const weekStart = mondayOfDateString(today);
  const [feeWeek, roster, leave] = await Promise.all([
    feeWeekP ?? loadFeeWeek(weekStart),
    rosterJob(today),
    leaveJob(today).catch(() => failedTile("leave", "Leave", "Requests from staff", "/roster/leave")),
  ]);
  return [feesJob(weekStart, feeWeek), roster, leave];
}

/** The three tiles when the jobs couldn't be read at all. */
export function jobsUnreadable(today: string): JobTile[] {
  const weekStart = mondayOfDateString(today);
  const scope = `Week of ${formatShortDate(weekStart)}`;
  return [
    failedTile("fees", "Fees", scope, `/finances/fees?week=${weekStart}`),
    failedTile("roster", "Roster", scope, `/roster?week=${weekStart}`),
    failedTile("leave", "Leave", "Requests from staff", "/roster/leave"),
  ];
}

// ---------------------------------------------------------------------------
// Tasks on Home
// ---------------------------------------------------------------------------

export type HomeTask = { id: string; title: string; who: string | null; due: string | null; overdue: boolean; dueToday: boolean };
export type HomeTasks = { items: HomeTask[]; total: number; failed: boolean };

/** The open tasks, overdue and due today first, then soonest due. */
export async function getHomeTasks(limit = 5): Promise<HomeTasks> {
  const supabase = createClient();
  const today = nzTodayDateString();
  const { data, error } = await supabase.from("actions").select("id, description, due_date, status, responsible_person, assigned_staff_id, created_at").neq("status", "completed");
  if (error) return { items: [], total: 0, failed: true };
  const rows = (data ?? []) as Array<{ id: string; description: string | null; due_date: string | null; responsible_person: string | null; assigned_staff_id: string | null; created_at: string }>;
  const ordered = homeTaskOrder(rows.map((r) => ({ ...r, due: r.due_date ? r.due_date.slice(0, 10) : null, createdAt: r.created_at })), today).slice(0, limit);
  const staffIds = Array.from(new Set(ordered.map((r) => r.assigned_staff_id).filter((id): id is string => Boolean(id))));
  const nameById = new Map<string, string>();
  if (staffIds.length > 0) {
    const { data: staff } = await supabase.from("staff").select("id, full_name").in("id", staffIds);
    ((staff ?? []) as Array<{ id: string; full_name: string }>).forEach((s) => nameById.set(s.id, s.full_name));
  }
  return {
    items: ordered.map((r) => ({
      id: r.id,
      title: taskTitle(r.description ?? ""),
      who: (r.assigned_staff_id ? nameById.get(r.assigned_staff_id) : null) ?? (r.responsible_person?.trim() || null),
      due: r.due,
      overdue: r.due !== null && r.due < today,
      dueToday: r.due === today,
    })),
    total: rows.length,
    failed: false,
  };
}

// ---------------------------------------------------------------------------
// Before you go (the end-of-day view, from 3pm on a day the centre is open)
// ---------------------------------------------------------------------------

export type EndOfDayTomorrow = {
  date: string;
  closedReason: string | null;
  childrenExpected: number | null;
  staffRostered: number | null;
  /** Names of staff on approved leave; null when leave couldn't be read. */
  away: string[] | null;
};

export type EndOfDay = {
  items: AttentionItem[];
  tomorrow: EndOfDayTomorrow | null;
  /** What was checked and had nothing. */
  clear: string[];
  /** What couldn't be checked: never counted as fine. */
  failed: string[];
};

export async function getEndOfDay(overview: TodayOverview): Promise<EndOfDay> {
  const supabase = createClient();
  const today = overview.today;
  const tomorrowDate = nextWeekday(today);
  const items: AttentionItem[] = [];
  const clear: string[] = [];
  const failed: string[] = [];

  const [accidents, tomorrow] = await Promise.all([
    Promise.resolve(supabase.from("accident_illness_records").select("id").eq("incident_date", today).eq("parent_signed", false)).catch((e) => ({ data: null, error: e })),
    getTodayOverview(tomorrowDate).catch(() => null),
  ]);

  // Today's daily hazard checks.
  if (overview.dailyChecks && overview.dailyChecks.total > 0) {
    const left = overview.dailyChecks.total - overview.dailyChecks.signedOff;
    if (left > 0)
      items.push({
        id: "eod-checks",
        category: "Health & safety",
        title: `${plural(left, "room's daily hazard check isn't", "rooms' daily hazard checks aren't")} signed off`,
        context: `${overview.dailyChecks.signedOff} of ${overview.dailyChecks.total} signed off today`,
        when: "Today",
        urgency: "medium",
        actionLabel: "Open daily checks",
        href: "/records/hazards",
        sortKey: 1,
      });
    else clear.push("daily checks");
  }

  // Accident and illness records from today still waiting on a parent.
  if ((accidents as { error: unknown }).error) failed.push("today's accident records");
  else {
    const n = (((accidents as { data: unknown[] | null }).data) ?? []).length;
    if (n > 0)
      items.push({
        id: "eod-accidents",
        category: "Accident record",
        title: `${plural(n, "accident record from today needs", "accident records from today need")} a parent's signature`,
        context: "Best done at pick-up",
        when: "Today",
        urgency: "high",
        actionLabel: "Open records",
        href: "/records/accidents-illness",
        sortKey: 0,
      });
    else clear.push("today's accident records");
  }

  // Tomorrow: already-known gaps.
  let summary: EndOfDayTomorrow | null = null;
  if (!tomorrow) failed.push("tomorrow's roster");
  else {
    summary = {
      date: tomorrowDate,
      closedReason: tomorrow.closedReason,
      childrenExpected: tomorrow.childrenExpected,
      staffRostered: tomorrow.rosterEntered ? tomorrow.staffRosteredToday : null,
      away: tomorrow.away ? tomorrow.away.map((a) => a.name) : null,
    };
    const day = daysBetween(today, tomorrowDate) === 1 ? "Tomorrow" : new Intl.DateTimeFormat("en-NZ", { weekday: "long", timeZone: "UTC" }).format(new Date(`${tomorrowDate}T00:00:00Z`));
    const rosterHref = `/roster?week=${mondayOfDateString(tomorrowDate)}`;
    if (!tomorrow.closedReason) {
      if (tomorrow.rosterFailed) failed.push("tomorrow's roster");
      else if (!tomorrow.rosterEntered)
        items.push({
          id: "eod-roster",
          category: "Roster",
          title: `${day}'s roster hasn't been entered`,
          context: `Week of ${formatShortDate(mondayOfDateString(tomorrowDate))}`,
          when: day,
          urgency: "high",
          actionLabel: "Open roster",
          href: rosterHref,
          sortKey: 2,
        });
      else if (tomorrow.shortNow) {
        const short = tomorrow.shortNow;
        items.push({
          id: "eod-short",
          category: "Roster",
          title: `${day}, on bookings the centre is ${plural(short.short, "adult", "adults")} short at ${short.times.map(timeLabel).join(", ")}`,
          context: `${short.needed} needed · ${short.rostered} rostered, floats included`,
          when: day,
          urgency: "high",
          actionLabel: "Open roster",
          href: rosterHref,
          sortKey: 3,
        });
      } else clear.push(`${day === "Tomorrow" ? "tomorrow" : day}'s roster`);
    }
  }

  const urgencyRank: Record<AttentionUrgency, number> = { high: 0, medium: 1, low: 2 };
  items.sort((a, b) => urgencyRank[a.urgency] - urgencyRank[b.urgency] || a.sortKey - b.sortKey);
  return { items, tomorrow: summary, clear, failed };
}
