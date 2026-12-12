# Home for management (Stage 1a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the management Home page as a working desk: this week's jobs, Needs you, Coming up, Today, Tasks, search.

**Architecture:** Rules live in one pure file (`src/lib/home/desk.ts`) so they can be tested without a database. Server loaders in `src/lib/data/home-desk.ts` read existing tables and call those rules. The page keeps its staged loading (Suspense per section). No database change.

**Tech Stack:** Next.js 14 app router, Supabase (existing tables only), Tailwind with the existing Earlydesk classes. No new packages.

**Spec:** `EARLYDESK_STAGE1_HOME_DESIGN.md` (approved by Ethan 12 Dec 2026).

## Global Constraints

- Home only reads. No writes, no migration, no new dependency.
- Management logins only; a kaiako login is redirected before this page (existing behaviour, keep it).
- Never fabricate Beach Kids data; tests use made-up people only; no email is sent by any test.
- "Today" is the New Zealand date (`nzTodayDateString`).
- The "up to date" line names only areas whose check ran without error and found nothing.
- Daily hazard checks are NOT a Needs you line in this stage.
- Rooms come from `roster_rooms` (via `shiftRooms`, which leaves out Float); `HOME_ROOM_NAMES` is no longer used by Home.
- Keep "expected" and "bookings" wording; never "attendance".
- Type-check error count stays at the baseline (308 in the workspace copy).
- Learning Stories stay hidden.

## Review Focus

1. A check that fails to load (network or missing table) must show as "couldn't check", never as fine. Test: `home.js` "failed check is not reported as up to date".
2. A weekend, a closed day and a week with no roster must not raise staffing alarms. Tests: `homedesk.test.ts` "closed day has no short times"; `home.js` weekend and closed-day cases.
3. Rooms combine at the start and end of the day, so staffing by time is judged across the whole centre, not per room (a per-room timed check would have flagged almost every day on the live roster). Test: `homedesk.test.ts` "two rooms sharing one opener is not short when the centre total is covered".
4. A child with no date of birth, or a 29 February birthday, must not break milestones. Test: `homedesk.test.ts` "milestones: missing and leap-day birthdays".
5. Search input with %, _ or quotes, or one character, must not match everything or error. Tests: `homedesk.test.ts` "search: wildcard characters are literal"; `home.js` "one letter searches nothing".

---

### Task 1: Rules (`src/lib/home/desk.ts`) with unit tests

**Files:** Create `src/lib/home/desk.ts`; test `unit/homedesk.test.ts` + `unit/build-homedesk.mjs` (workspace only).

**Produces:**
- `centreCoverByTime(needs: TimeNeed[], shifts: TimedShift[], awayAllDay: Set<string>): TimeCover[]` where `TimeNeed = { time: string; under2: number; over2: number; unknown: number }`, `TimedShift = { staffId: string; role: string | null; start: string; end: string }`, `TimeCover = { time: string; required: number; present: number; short: number }`. Present = different people on a shift covering the time (start ≤ time < end) whose role isn't admin or event and who aren't away all day. Required = `minStaffFor(under2, over2 + unknown)` = ceil(u2/5) + ceil(o2/10).
- `shortSummary(cover: TimeCover[]): { times: string[]; needed: number; rostered: number; short: number } | null` (the worst time decides needed/rostered).
- `ageMilestones(children: { id: string; name: string; roomId: string | null; dateOfBirth: string | null }[], from: string, toInclusive: string): Milestone[]`, `Milestone = { childId; name; roomId; date; age: 2 | 3 | 5; note }`. Notes: 2 "Counts in the over-2 ratio from this date", 3 "20 Hours ECE can start from this date", 5 "Turns five".
- `childGaps(children: ChildGapInput[], today: string, soonDays = 14)` → `{ starting: { id; name; startDate; gaps: string[] }[]; allergiesUnconfirmed: { id; name }[]; nobodyToCollect: { id; name }[] }` (a child listed under `starting` isn't repeated in the other two).
- `upToDate(areas: { area: string; state: "clear" | "found" | "failed" }[]): { clear: string[]; failed: string[] }`.
- `rosterJobWeek(today: string, thisWeekApproved: boolean): string` (Monday of the week the Roster tile is about: next week on Fri–Sun or once this week is approved).
- `searchTerm(raw: string): { text: string; digits: string } | null` (null under 2 characters; escapes `%`, `_`, `\`, `,`, quotes).

- [ ] Write `homedesk.test.ts` with the cases named in Review Focus plus: cover counts a float, ignores admin/event; whole-day leave removes a person; `shortSummary` null when covered; milestones inside/outside the window and ordering; childGaps for no family account / allergies / nobody to collect / started long ago; upToDate split; rosterJobWeek for Mon–Thu, Fri, Sat, Sun, approved; searchTerm cases.
- [ ] Run: `node build-homedesk.mjs && node homedesk.test.js` → fails (module missing).
- [ ] Implement, run again → all pass.

### Task 2: Loaders (`src/lib/data/home-desk.ts`, changes to `home-dashboard.ts`)

**Files:** Create `src/lib/data/home-desk.ts`. Modify `src/lib/data/home-dashboard.ts` (Today from database rooms, allergies per room, away and cover, centre cover by time; milestones and approved-only leave in Coming up; `getAttentionItems` replaced by `getNeedsYou`).

**Produces:**
- `getTodayOverview(): Promise<TodayOverview>` gains `rooms[].allergyCount: number`, `away: { name: string; coveredBy: string | null }[]`, `cover: TimeCover[]`, `shortNow: ReturnType<typeof shortSummary>`; loses nothing callers still use.
- `getNeedsYou(overview: TodayOverview): Promise<{ items: AttentionItem[]; clear: string[]; failed: string[] }>`. Areas: "rosters and cover", "children's records", "accident records", "drills", "hazards", "staff documents", "evidence documents", "fees", "family emails", "ERO checklist", "tasks". Tasks appear here only when overdue or due today. More than three ERO checklist items collapse into one line. Accident records unsigned: one line (count, oldest date) → `/records/accidents-illness`. Fees with no family account: one line with the amount → `/finances/fees`. Email drafts older than 2 days: one line with the count → `/email`.
- `getJobs(today: string): Promise<JobTile[]>`, `JobTile = { key: "fees" | "roster" | "leave"; title: string; state: string; detail: string; tone: "ready" | "attention" | "action" | "neutral"; chip: string | null; button: { label: string; href: string } | null; failed?: boolean }`.
- `getHomeTasks(limit = 5): Promise<{ items: { id; title; who: string | null; due: string | null; overdue: boolean }[]; total: number }>`.

- [ ] Implement against the test copy; each loader returns `failed` rather than throwing when its read errors.

### Task 3: Search (`src/lib/actions/home-search.ts`, `src/components/home/home-search.tsx`)

**Produces:** `searchHome(query: string): Promise<{ children: Hit[]; contacts: Hit[]; staff: Hit[] } | { error: string }>`, `Hit = { id: string; title: string; detail: string | null; href: string }`. Refuses unless `managementOnly()` passes. At most 6 hits a group. Contacts open the child's profile on the Contacts tab.

### Task 4: Components and page

**Files:** Create `src/components/home/{jobs-strip,today-card,tasks-card,home-search}.tsx`. Modify `attention-list.tsx` (title "Needs you", up-to-date footer), `coming-up.tsx` (milestone kind), `dashboard-header.tsx` (search slot), `src/app/(portal)/dashboard/page.tsx`. No longer rendered by Home: `recent-activity.tsx`, `quick-actions.tsx`, `today-panel.tsx`, `room-overview.tsx` (files stay; nothing else imports them).

Layout: header + search; jobs strip; then two columns on large screens (main: Needs you, Coming up; side: Today, Tasks, email card). One column on phones in the order jobs, Needs you, Today, Coming up, Tasks, email.

### Task 5: Test app, browser tests, regression, delivery

- [ ] Add a `home=1` seed to the test app (made-up rooms, children, staff, a roster with one centre-wide gap, an unsigned accident, a starter with gaps, a draft email, tasks, birthdays, a milestone).
- [ ] `tests/home.js`: every Needs you line appears when true and goes when fixed; the up-to-date line; failed check; jobs in each state; Coming up with email states and a milestone; Today; Tasks; search; phone width without sideways scrolling; kaiako sent to `/my`; weekend; closed day; no roster.
- [ ] Update `homeperf.js`, `quicktasks.js`, `inbox*.js`, `titles.js` only where Home's markup changed.
- [ ] Run every unit and browser suite; type-check stays at 308.
- [ ] Compare each device file with the workspace base before delivering; deliver with `expectedMtimeMs`.
- [ ] After Ethan pushes: read-only look at live Home against the pages it points to.

---

## Carried out (12 December 2026)

All five tasks done in the workspace and the files delivered to the project folder. Nothing committed, pushed or deployed from the workspace; no database change; no live record changed.

**Added to the plan while building:** `roomDayGaps`, `homeTaskOrder`, `phonePattern`, `phoneMatches` in `src/lib/home/desk.ts`; `loadFeeWeek`, `needsYouUnreadable`, `jobsUnreadable` in `src/lib/data/home-desk.ts`; `rosterFailed`, `unassignedChildren` on the Today overview; an asterisk is removed from search text (the database's web layer reads it as "anything").

**Checks run (test copy, made-up people):**
- Rules: `homedesk` unit tests 49/49, each seen failing before its code existed.
- Browser: `home.js` 85 checks (every Needs you line when true and gone when fixed; the up-to-date line; failed and broken reads; each job state; Coming up; Today; Tasks; search including %, _, *, quotes, phone formats and "no access"; phone width; manager and kaiako logins; Thursday, a closed day, the weekend, no roster).
- Four rules were broken on purpose to confirm the browser tests notice; three were caught. The fourth (dropping the closed-day guard on the centre check) changes nothing, because a closed day has no children expected.
- Every other unit and browser suite re-run; type-check errors 287 (was 308; none in the new or changed files; the drop is the old list code being replaced).
- The last review was my own read-through against this plan and its Review Focus, not a second reviewer.

**Still to do:** the last step above (read-only look at the live Home after Ethan pushes).

