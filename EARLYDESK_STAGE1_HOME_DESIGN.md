# Stage 1a: Home for management (design for approval)

Written 12 December 2026. **Status: approved by Ethan on 12 December 2026; built and delivered to the project folder the same day (see "As built" at the end).** One change made after approval is marked below. (An earlier copy of this page gave the date as the 13th; that was a mistake.)
Companion to `EARLYDESK_ROADMAP.md`. Mock-up (made-up data): https://claude.ai/artifact/WES7utxKAmwojv8pTbUEnr, layout A.

## What this is for

Ethan opens Earlydesk for fees, the roster, checking what's due or needed, and tasks. Today's Home answers "is the audit in order?" and stays silent about most of that. Stage 1a rebuilds Home as a working desk: where each weekly job is up to, what needs him, what today looks like, and what's coming.

## Goals

- One page that shows the weekly jobs with a button to carry on each.
- A Needs you list that looks across the whole of Earlydesk, not only compliance, and can be trusted when it's empty.
- Upcoming birthdays (children and staff), first days and closures, with the email draft one click away.
- Open tasks on Home itself.
- Find a child, parent, phone number or staff member from Home.

## Not in this stage

- Fees by booking (Stage 1F). The Fees job on Home shows what the Fees page already works out and links to it. When 1F is built, only that tile's wording changes.
- The kaiako Home additions (Stages 2 and 5). The kaiako "My day" page is untouched.
- Photos, a financial overview, "since you were last here", the end-of-day view, the morning email.
- Any new record types: planned room moves and enquiry visit dates are not added.

## Must not happen

- Home must never say everything is fine about something it didn't check. The "up to date" line names only what was actually checked on that load.
- A warning that is always on. Daily hazard checks are left out of Needs you until kaiako are doing them (none recorded in the last 30 days, live), otherwise that line would sit there every day and teach everyone to ignore the list.
- No change to any record. Home only reads. No database change. No new software packages.
- Home must not get slower. It loads in stages today; that stays.

## Approaches considered

- **A. Working desk (chosen by Ethan).** Weekly jobs across the top; Needs you and Coming up in the main column; Today and Tasks at the side. Fits how Earlydesk is used now.
- **B. Day briefing.** Today's rooms large at the top. Better once kaiako sign in and the day itself is recorded. Moving from A to B later is a rearrangement of the same parts.
- **C. One single list of everything.** Simplest, but it mixes "decide this" with "this is happening" and gets long. Dropped.

## The page

Top: greeting and date, and a search box.

**1. This week's jobs** (three tiles, each with a state, one line of detail and one button)

| Tile | Shows | Button goes to |
|---|---|---|
| Fees, this week | How many family accounts are ready, the week's total for families to pay, and anything unbilled | Fees |
| Roster, next week | Not started, draft or approved, and how many gaps | That week's roster |
| Leave | How many requests are waiting, and whose | Leave & availability |

On a Friday or weekend the roster tile is about the coming week; otherwise it shows this week until it's approved, then next week.

**2. Needs you.** A line appears only while its condition is true, most urgent first, each with one button to the place to fix it.

| Area | Appears when |
|---|---|
| Staffing | A room hasn't enough different people rostered for its busiest time (the rule Home and Coverage already use); the centre as a whole is short at one of the four check times, with the time; this week's or next week's roster hasn't been entered |
| Children | A child starting within 14 days has no family account, unconfirmed allergies or nobody cleared to collect; any enrolled child has allergies unconfirmed or nobody cleared to collect |
| Health & safety | Accident records waiting on a parent's signature (one line, with the count and the oldest date); a drill due or overdue; an open hazard |
| Staff | A required document, first aid certificate or qualification is missing, expired or expiring soon (the same rule Home uses now) |
| Fees | This week has fees with no family account to bill |
| Email | A drafted email to a family is unsent after 2 days |
| ERO | An overdue checklist item |

Below the list, one line: "Everything else is up to date:" followed by the areas that were checked and had nothing. If a check couldn't be read, it says so and is not counted as fine.

**3. Coming up, next 14 days**, in two groups (this week, next week): children's birthdays with "Prepare birthday email" or "Continue email"; staff birthdays as a reminder; first and last days, with the welcome or farewell email state; calendar events, closures and short days; public holidays; approved leave; and age milestones (turning 2, 3 or 5, with what it changes).

**4. Today** (side column): each room that has children, with children expected, staff rostered, "covered all day" or the time it's short, and how many children have allergies. One line for who is away and whether they're covered. It keeps saying "expected" and "bookings": Earlydesk doesn't record sign-ins.

**5. Tasks** (side column): the open tasks, soonest due first, up to five, with "Add a task" and a link to all of them.

**6. Unread email**: the existing Business Inbox card stays, under Tasks, for logins that have inbox access.

On a phone it's one column in this order: jobs, Needs you, Today, Coming up, Tasks, email.

**Changed after approval (12 Dec 2026), for Ethan to confirm:** the design said a room would be flagged with the time it's short. Checked against the live roster, that would have raised an alarm almost every day, because rooms share staff at the start and end of the day (one or two children in a room at 8am or 3pm with nobody rostered to that room at that minute). So the time-of-day check is made across the whole centre instead, which over the last six weeks would have flagged 4 of 108 check times. Each room keeps the existing rule.

## Removed from Home

Recent activity; the four-figure strip (children booked, staff rostered, rooms operating, needs attention); the quick actions (search and the job buttons replace them). The pages they pointed to are all still in the menu.

## Search

Management logins only. Type at least two characters; results are grouped as Children, Whānau and contacts, Staff, and each opens the matching profile. It matches names, preferred names and phone numbers. It does not search notes, emails or documents. A kaiako login never reaches this page.

## Where the information comes from

Everything is already held in Earlydesk and already shown on another page: fee summary (Fees), roster weeks and cover (Roster, Coverage), leave requests (Leave & availability), child records (Children), accident records and drills (Health & Safety), staff documents (Staff), email drafts and reminders (Email), tasks (Tasks), events and closures (Calendar). Two things are worked out fresh from existing records: the time of day the centre is short (from shift times and the four ratio check times the roster already uses), and age milestones (from dates of birth).

Rooms are read from the database. The three room names written into the code for Home are removed.

## Left to the builder

Exact wording and spacing within the existing Earlydesk style (lilac and charcoal); how the search results are laid out; the order of checks behind Needs you, provided the page still loads in stages; thresholds that aren't stated above.

## How it will be tested before it reaches you

- In the test copy, with made-up children, staff and families only: each Needs you line appears when its condition is true and disappears when fixed; the "up to date" line never names something that wasn't checked; jobs tiles in each state; Coming up with birthdays and email states; search; desktop and phone.
- As an admin, a manager and a kaiako login (who must be sent to their own pages).
- With parts missing: no roster, a closed day, a weekend, the inbox not connected, a check that fails to load.
- Page speed compared with today's Home.
- All existing test suites, and the type check.
- After you push it: a read-only look at the live Home, comparing each line against the page it points to.

The production build can't be run in my workspace; that happens when Vercel deploys.

## What it will cost you

Nothing to set up. Files delivered to the project folder for you to commit and push, as usual.

## As built (12 December 2026)

Built as designed, with the change above and these calls made while building. Each is for Ethan to overrule if he sees it differently.

| Call | Why | What it costs if wrong |
|---|---|---|
| Staffing by time of day is checked across the whole centre, not per room | Per room it flagged almost every day on the live roster | One room alone and short at a given minute isn't flagged by time (each room's busiest-time rule still applies) |
| A 2nd, 3rd or 5th birthday's note sits on the child's birthday row | Two rows for one birthday is clutter | One row where two were expected |
| "Next week's roster hasn't been entered" joins Needs you from Thursday, and is urgent from Friday. Before that it's only on the Roster job | A line that's on every Monday gets ignored | The warning comes later in the week than wanted |
| More than three ERO checklist items become one line; so do more than three overdue or due-today tasks | Keeps the list readable; the Tasks card beside it lists them | Four or more overdue tasks aren't each listed in Needs you |
| A draft prepared ahead for a birthday, first day or last day isn't counted as "unsent" until that day; drafts to staff aren't counted | It's waiting, not forgotten | An early draft that was forgotten isn't flagged until its date |
| Today counts staff in a room the way Coverage does: float, admin and event shifts don't count, and nor does someone on approved leave for the whole day | Home and Coverage used to differ | A room can show fewer staff on Home than the raw roster |
| "Quick task" stays in the header; the Tasks card's "Add a task" opens Tasks with the add box ready | One quick-task sheet, always reachable on a phone | None |
| Coming up has a third heading, "The week after", when the 14 days reach a third week | They do, from midweek | None |
| Search hides the phone number of anyone marked "no access" and shows the warning instead | Same caution as the staff contact pages | A manager has to open the child's contacts to see that number |
| If a section can't load at all it says so in its own place and the rest of Home still shows | Home shouldn't go blank because one part failed | None |

**Not changed:** the kaiako pages, the database, any record. The Attendance roll and Sunblock pages still use the three room names written into the code; only Home was moved to the database's room list in this stage.

**Database reads.** Home now makes more reads than before (in the test copy, about 80 to 110 against 50, depending on the state of the roster), because it looks at more of Earlydesk. They run side by side and the slower sections still arrive after the top of the page. Real speed can only be measured once it's deployed; that is part of the live check. If it feels slower, the first thing to trim is the roster week summary, which reads the same lists once per weekday (it does that on the Roster page too).

**What the live Needs you is likely to show first** (read-only counts on 12 December, no names): accident records waiting on a parent's signature (7, the oldest from January 2025); allergies not confirmed (2 children); nobody marked as able to collect (1 child); fees with no family account (7 enrolled children have none; those with fees this week are counted); and an emergency drill line if no drill is logged. Nothing was open for hazards, staff documents, evidence, unsent drafts, the ERO checklist or overdue tasks.

**Tested** on a test copy with made-up people only: see the end of the plan for the list. **Not yet verified:** anything on the live site. That happens after the files are pushed.

