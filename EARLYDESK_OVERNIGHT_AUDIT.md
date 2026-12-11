# Earlydesk overnight audit (11–12 Dec 2026)

This was a testing and reporting job only. Nothing was fixed, committed, pushed or deployed. No live data, settings or scheduled jobs were changed, and no emails went to families.

## The three things I'd fix first

1. **Children are charged before their start date (Critical).** A child with an official start of 8 March 2027 was charged $97.50 a week from the week their bookings were saved, which was December 2026. Clicking **Draft invoice** created a $97.50 invoice for 14–18 Dec 2026, three months before they start. The weekly invoice job uses the same calculation, so it would do this automatically. No real family is affected yet, but the first family enrolled ahead of time will be.
2. **Every page needs to agree on whether a child is attending that day (High).** Before their start date the same child is counted in Tainui's booked count on the Roster, listed on the booked sessions roll and on Attendance, but correctly left off Sunblock. The booked sessions roll also ignores closures: for Christmas week it prints "3 children booked" on Thu 24 and Fri 25 Dec, while the Roster correctly shows 0. Staff print that roll.
3. **Check the weekly invoice job is actually running (High).** The live database has no record of the job ever running, and the newest invoice is for the week of 5 Oct 2026. It may simply be switched off, but if you expect drafts every Monday, they aren't arriving.

## What was tested

| | |
|---|---|
| Branch | `main` |
| Commit | `29f811b` ("email", 11 Dec 2026, 11:22pm NZDT). Matches GitHub `origin/main` at the last fetch. |
| Uncommitted changes | None found in `src/`. Every file's size and modified time matches the Git index, with no untracked or missing files. Git can't be run on your computer from here, so this was checked by reading `.git/index`. |
| Code tested | A copy of your `src/` folder, confirmed file-by-file (by size) to match your project folder. |
| Test environment | The Earlydesk test harness. The real Earlydesk pages, server actions and calculations run in a browser against a **fictional in-browser database**. Emails are caught by a local test mailbox. It is **not** Postgres, so database rules (RLS), constraints, triggers, stored functions and scheduled jobs are not exercised. |
| Live checks | Supabase project BeachKidsERO, read-only SELECT queries returning counts only. No names were read into this report. |

### Checks

| Check | Result |
|---|---|
| Production build (`npm run build`) | **Blocked.** The package registry can't be reached from the test machine, and I can't run commands on your computer. |
| Type check (`npm run type-check`, the same as your GitHub workflow) | **Blocked / not meaningful.** It reports 308 errors here, but they all come from packages that couldn't be installed (`@supabase/*`, React, Next fonts). Your GitHub Actions result isn't visible from here because GitHub isn't signed in. Check the "Type Check" run for `29f811b` on GitHub. |
| Unit tests (21 suites) | All passed: availability 58, day status 22, design email 33, duties 20, ECE suggestions 26, fee payments 67, fees 52, inbox 59/46/18, middleware 31, NSN 24, order rooms 24, permissions 14, quick tasks 35, records 48, stocktake 54, test email 8, contacts 4. |
| Browser test suites (27) | 26 passed in full: availability 51, bulk drafts 19, contacts 11, day status 41, design email 72, duties 11, ECE suggestions 17, fee agreements 23, fee payments 62, hours 11, inbox 38/27/6, NSN 16, order rooms 25, permissions 29, quick tasks 39, records 31, stocktake 44, templates 26, test email 22, page titles 18, quick email to 40 families, Home performance 7. Xero connections had 7 of 8 pass; the 8th is a test-harness limitation (see Not verified). |

---

## Findings

### C1. Critical: fees and draft invoices charge a child before their start date

- **Page:** Children → child → Bookings; Finance → Fees; Draft invoice.
- **Steps (test harness, fictional child "Mere Audit (test)"):**
  1. Add child, Tainui, no start date.
  2. Bookings: Mon and Wed 8:30am–3pm, then Save. The "Fees use the new times from" date defaults to **this week** (7 Dec 2026).
  3. Edit profile → Start date 8 Mar 2027 → Save. The profile shows "Starts 8 Mar".
  4. Finance → Fees, week of 14 Dec 2026 → open "Audit Family (test)".
- **Expected:** no charge before Monday 8 March, because there are no booked days before the start.
- **Actual:**
  - The weeks of 14 Dec, 1 Mar and 8 Mar all show $97.50 (13 h × $7.50).
  - Draft invoice created a $97.50 draft for 14–18 Dec 2026.
  - Changing the start date to 15 March changed nothing.
- **Weekly invoice job:** it uses the same family totals, so it would draft these weeks automatically.
- **Who it affects:** any family enrolled ahead of their start date, which would be charged for weeks before the child attends.
- **Live (read-only):** 0 active children have a future start date today, and there are 0 invoices for weeks before a child's start. No family is affected yet.
- **Recommended fix:**
  - Leave booked days before `start_date` (and after `leaving_date`) out of the fee calculation, draft invoices and the weekly job.
  - Default the bookings "from" date to the start date when one is set.
  - Add a test that a future-start child costs $0 before starting.

### H1. High: a child who hasn't started is counted on several pages; Sunblock is the only one that leaves them off

- **Steps:** as C1, then compare the week of 1 Mar 2027 (before the start):

  | Page | Before the child started |
  |---|---|
  | Roster → Tainui booked (and Whole centre) | Mon 1 Mar 2 → **3**, Wed 3 Mar 7 → **8**. Tuesday correctly unchanged. |
  | Booked sessions roll | Child listed |
  | Attendance (week 1 Mar) | Child listed |
  | Sunblock (week 1 Mar) | Not listed (correct) |
  | Finance → Fees | Charged (see C1) |

- **Also:** a child enrolled with **no** start date shows "Enrolled" straight away and is counted everywhere as soon as bookings are added. There's no "not started yet" state.
- **Expected:** before their start date, the child appears only as upcoming and isn't on the regular roll, booked counts or fees.
- **Who it affects:** staffing and ratio decisions (counts too high) and printed rolls.
- **Recommended fix:** one shared "is this child attending on this date" rule (start date, leaving date, closures) used by the Roster, Room ratios, Coverage, booked roll, Attendance, Sunblock and Fees.

### H2. High: the weekly invoice job has no recorded runs

- **Live (read-only):**
  - `scheduled_job_runs` has **0 rows**.
  - The newest invoice is for the week of **5 Oct 2026**, and there are 0 draft invoices.
  - `vercel.json` schedules `/api/cron/weekly-invoices` every Monday at 19:00 UTC.
  - The route refuses to run unless `CRON_SECRET` is set, and only records a run after that check passes.
- **Expected:** a recorded run each Monday (even one that drafts nothing).
- **Actual:** no record of any run.
- **Who it affects:** families aren't being invoiced automatically. If that's intended (you draft by hand), this is fine.
- **Recommended fix:** check `CRON_SECRET` in Vercel and the cron logs for `/api/cron/weekly-invoices`. Fix C1 **before** switching the job on.
- **Status:** Blocked. Vercel settings and logs can't be seen from here.

### M1. Medium: the booked sessions roll ignores closures and statutory holidays

- **Page:** Attendance → Booked sessions roll.
- **Steps (harness, fictional children, 3 per room):** open the week of 21 Dec 2026.
- **Expected:** Thu 24 Dec (Centre closed) and Fri 25 Dec (Statutory holiday) show as closed with 0 booked, the same as the Roster.
- **Actual:** every room prints "Children booked 3" on Thu 24 and Fri 25, with sessions written in and no closure shown.
- **Who it affects:** staff printing the roll for Christmas week.
- **Recommended fix:** use the same day status as the Roster and Attendance.

### M2. Medium: bookings start from "this week" by default, not the start date

- **Steps:** as C1, step 2.
- **What happens:** a February enrolment with bookings would start counting and charging from February. This is the root of C1 and H1.
- **Recommended fix:** default the date to the child's start date, and warn if it's earlier.

### M3. Medium (live data): 8 active children have no bill payer

- **Live (read-only, counts only):**
  - 8 active children have no bill payer.
  - 2 active children have no booked sessions.
  - 44 active children have no start date recorded.
- **Why it matters:** children without a bill payer are never invoiced. Finance → Fees lists them separately as "unassigned".
- **Recommended fix:** check those 8 on Finance → Fees or the Children list.

### Not implemented (not counted as failures)

- **Settling visits** (free visits on 2 and 4 March, cancelling one, seeing visits separately on the day): no visit feature exists.
- **Free period** (two weeks free, a custom free period, one calendar month vs four weeks): no free-period setting exists. Nothing to check against 20 Hours ECE.
- **Live check-in, present list and emergency list:** Attendance is weekly hours entry. There's no check-in or live "who's here" list.
- **Upcoming enrolments list:** only a "Starts 8 Mar" label on the child and a "starting soon" count on Children.

---

## Verified in test (harness, fictional data)

**Enrolment journey**

- **Adding a child:** added "Mere Audit (test)" from Add child, then reopened the profile. It shows "Enrolled", then "Starts 8 Mar" after the start date was saved from Edit profile.
- **Bookings:** saved Mon and Wed 8:30am–3pm from the Bookings tab, reloaded, and the times, weekly hours and fee estimate were kept.
- **Counts before the start date:** compared before and after on the Roster, booked roll, Attendance, Sunblock and Fees (see H1).
- **Draft invoice:**
  - the $97.50 fee estimate matched the $97.50 draft invoice;
  - after drafting, the Draft invoice button disappears for that family and week;
  - live, a unique index stops a second active invoice for the same family and week.

**Closures**

- **Roster:** Thu 24 Dec shows 0, Fri 25 Dec shows 0, Wed 23 Dec shows 9 (normal), Mon 28 Dec (Boxing Day) shows 0, and Tue 29 Dec (reduced hours) shows 6 (only overlapping bookings).
- **Bookings untouched:** recurring bookings were identical before and after.
- **Attendance and Sunblock:** both mark 24 and 25 Dec as "Centre closed".
- **Calendar:** shows the closure and reduced hours. The booked roll doesn't (M1).
- **Roster day status:** opening a closed day, reopening it, closing it again and splitting a two-day reduced-hours entry all passed (41 checks).

**Roster cover, Float and Admin**

- **Arrange cover:** on Lee Leave (test)'s approved leave on Wed 23 Dec, chose Alex Fortnight (test) (listed as available), Room Pukewa, 8:30–3:00, then Assign cover.
- **After reopening the roster:** Lee's cell shows "Covered by Alex Fortnight (test) 8.30am–3pm · Pukewa", and Alex's row shows "Covering Lee Leave (test)". The leave record was unchanged.
- **Float, Admin and Event:** the shift editor offers all three. Openers and closers, availability flags and leave priority are covered by existing suites (51 and 11 checks).

**Finance**

- Syncing bank lines and "suggested matches" change no family balance until Approve. A double-clicked Approve credits once. Covered by the existing payments suite, 62 checks.

**Email (visual editor)**

- **Building and reopening:** built a newsletter from the template, changed the heading, added two photos and moved that section up, reopened the saved draft, previewed on desktop and phone (photos side by side, then stacked), and saved it as a template.
- **Reuse:** a new draft from that template has no recipients and no approval, and editing it didn't change the template or the emails already sent.
- **Test send:** with 40 families selected, the local test mailbox caught exactly one email, to the test address only. Approval was untouched.
- **Limits:** this is the harness mailbox only. **No delivered email in a real inbox was checked.**

**Other pages**

- All 26 main pages opened on desktop and iPhone size with no errors and no sideways scrolling: Home, Tasks, Calendar, Roster (4 tabs), Attendance, Pickup, Sunblock, Fees, Invoices, Statements, Payments, Email (3), Stock Orders (3), Health & Safety, Daily checks, Accidents & illness, Emergency drills, Settings, Business Inbox.
- Saving on these pages is covered by the existing suites listed above.
- **Learning Stories stays hidden:** not in the menu on any page, and every Learning Stories page shows "paused".

## Verified live (read-only)

- Migrations 0093 and 0094 are applied: Friday opening hours, design email columns, the public `email-images` bucket and the Beach Kids Newsletter template are all present.
- A unique index (`idx_invoices_bill_payer_week_active`) prevents duplicate active invoices for the same family and week.
- There are no children with a future start date and no invoices for weeks before a start date.
- There are no emails stuck in "sending".
- There are no records of the weekly invoice job running, and the latest invoice week is 5 Oct 2026 (H2).

## Not verified or blocked

- **Production build, lint and type check:** blocked (see Checks).
- **Database rules:** RLS, constraints, triggers and stored functions aren't exercised by the harness. Anything that depends on them (for example the duplicate-invoice index) was checked live by reading the database, not by trying to break it.
- **Pages not in the test harness:** the Children directory list, Staff list, Marketing, Policies, ERO & Compliance and Marketing social posts. None were tested.
- **Xero connections page:** one harness check fails because the harness can't render a page part that loads data on the server. This is a harness limitation, not shown to be a real bug.
- **Real delivery of any email, Xero, Meta, the weekly invoice job and marketing publishing:** not triggered, as instructed.
- **Statement vs draft invoice for the test family:** the statement didn't list the family. That's expected, because statements cover issued invoices and the test invoice was only a draft.
