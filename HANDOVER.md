# Earlydesk handover

**Last updated:** Monday 21 December 2026, by Claude (Email redesign, p200, for branch `claude/email-workspace`).

Update this file at the end of every piece of work. Keep it to the current state; history belongs in git and `EARLYDESK_ROADMAP.md`. No personal staff, child or family details, passwords or confidential records here.

## Where `main` is

- GitHub `main` = commit `a40a9ff` (up to p189: staff profile redesign stage 1). Vercel deploys `main`.
- Live database: migrations up to **0152** all applied (0152 first aid bookings applied 21 Dec 2026 with Ethan's approval, before the code is merged: it only adds tables and functions; no existing function, staff document or email changed, checked by fingerprint before and after).
- Staff profile redesign stages 2–6 (p190–p194) committed (f73e19b); p195 statements committed (main b038020).
- Written to Ethan's computer, **not yet committed**: p196 (whānau handbook section in emails; handbook page print / save as PDF, last updated, facts lists; editor readiness list).
- p196 committed and pushed (main 768d177). **Whānau handbook published 21 Dec 2026** (first edition, at Ethan's request; saved and published through the normal handbook functions as his login). Welcome emails now show the handbook button. Ethan will update the written complaints procedure (old Ministry/ERO numbers) and re-upload it to Policies later.
- p197 (per-family "Come back for a play" switch on the welcome email; no migration) committed and pushed (main 0af3de2).
- p198 first aid bookings: committed (the local `main` was at 05ee25b on 21 Dec with it included). Migration **0152** is applied live (21 Dec 2026).
- Written to Ethan's computer, **for branch `claude/staff-directory-redesign`, not on `main`**: p199 Staff directory redesign (all four stages). No migration. Don't merge or deploy until Ethan approves.
- Written to Ethan's computer, **for branch `claude/email-workspace`, not on `main`**: p200 Email redesign (all six stages). Needs migrations **0153, 0154, 0155** (not applied; see below). Don't merge or deploy until Ethan approves.
- Next Claude package number: **p201**.

## Work in progress

| Task | Owner | State | Areas and files |
|---|---|---|---|
| Staff profile redesign (6 stages). Stage 1 live (p189). Stages 2–6 committed (p190–p194, main f73e19b) | Claude | Done; Ethan reviewing in use | `src/app/(portal)/staff/[id]/page.tsx`, `src/components/staff/profile/*` (stage 2: `employment-details.tsx`), `src/lib/staff-profile/employment.ts`, `src/lib/page-titles.ts`, `src/lib/staff-profile/*`, `src/lib/data/staff-profile.ts`, `src/components/ui/record-shell.tsx`, `src/components/icons.tsx`, `src/components/staff/{staff-actions-menu,document-menu,required-documents-panel}.tsx`, `src/app/globals.css`. Stages 2–6 will touch every `src/components/staff/*` profile panel |
| Statements: a "Cancelled invoices" list (voided invoices the family was sent, marked Voided, $0 to pay, never in totals or balances) and an optional note when sending a statement | Claude | Committed (p195, b038020) | `src/lib/finance-ledger.ts` (`voidedInvoiceLines`, `StatementSummary.voided`), `src/components/finances/{finance-documents,send-statement-panel}.tsx`, `src/lib/email/invoice-email.ts`, `src/lib/actions/statements.ts`, `src/app/(portal)/finances/statements/page.tsx` |
| Whānau handbook: email section (button while published, the template's own fallback otherwise; any template can add it; welcome uses it in place of its handbook line), handbook page print / save as PDF and "Last updated" on the home page, always-open facts lists, mailto/tel links, editor readiness list; completed handbook wording (draft only) | Claude | Built and tested (p196); not committed. Handbook acknowledgement is a proposed next stage (ROADMAP) | `src/lib/email-design/{model,render,render-earlydesk,presets}.ts`, `src/components/email/design/{design-canvas,design-dialogs}.tsx`, `src/app/(portal)/email/design/page.tsx`, `src/lib/handbook/{link,content,document}.ts` (document.ts is generated from the approved design source by Claude's generator; edit through it), `src/components/settings/handbook-editor.tsx`, `src/lib/data/{email-hub,onboarding}.ts`, `src/lib/onboarding/welcome.ts` |
| First aid bookings (p198): Staff → Qualifications → First aid → Book first aid; one booking for one or two staff; personalised emails with an "Add to calendar" link (signed-out, per-person, revocable .ics in NZ time); read-only Calendar event for managers and admins; booking never changes certificates or expiry dates | Claude | Built and tested on fictional data; on branch `claude/first-aid-bookings`; migration 0152 applied live | `supabase/migrations/0152_first_aid_bookings.sql`, `src/lib/first-aid/booking.ts`, `src/lib/data/first-aid{,-send,-public}.ts`, `src/lib/actions/first-aid.ts`, `src/lib/actions/email.ts` (send guard), `src/app/(portal)/staff/first-aid/**`, `src/app/first-aid/calendar/[token]/route.ts`, `src/components/staff/first-aid/*`, `src/components/staff/profile/qualifications-parts.tsx`, `src/app/(portal)/staff/[id]/page.tsx` (First aid card), `src/lib/email-design/{model,render,render-earlydesk,presets}.ts`, `public/email/{banner-first-aid.jpg,icon-calendar-white.png}`, `src/lib/calendar/categories.ts`, `src/components/calendar/calendar-item-ui.tsx`, `src/app/(portal)/calendar/page.tsx`, `src/lib/supabase/middleware.ts`, `src/lib/access.ts`, `src/components/icons.tsx` |
| Staff directory redesign (p199): Staff header with a Staff tools menu (each tool keeps its exact access), Active / Needs attention / Former tabs with live counts (each person counted once), search with "/" and accent-insensitive matching, room and employment filters, Group by room, sortable columns, one bordered table (photo, room, employment, qualification, documents, calendar and ⋯ shortcuts to the profile's parts), opened rows naming renewals with dates, missing required documents and reviews with optional details kept apart, phone list with a Filters sheet, and the view and place kept when coming back from a profile | Claude | Built and tested on fictional data; for branch `claude/staff-directory-redesign` | `src/app/(portal)/staff/page.tsx`, `src/components/staff/staff-directory.tsx`, `src/components/staff/directory/{types,format,menu,row,filters-sheet}.ts(x)`, `src/lib/data/staff-directory.ts`, `src/components/staff/new-staff-button.tsx`, `src/components/icons.tsx` |
| Email redesign (p200): one Email item (Business Inbox is Email's first tab at `/email/inbox`; old `/inbox` links redirect); Home's New emails card unchanged, View inbox and each row open the right place in Email; five views (Inbox, Drafts, Scheduled, Sent with a Centre email / Business Inbox source filter, Templates), one row per message with its private copies underneath, Needs attention filter with a reason and one next step; Email tools (Reminders, Enquiries, Full history, Mailbox settings); scheduled emails read-only with Change time / Return to Drafts / Cancel schedule & edit, changed atomically against the scheduler (0153) and protected from bulk send, delete and typing; scheduled family welcomes from Children or Email (per-adult preview for the delivery day, never with a sign-in code, rechecked and held at release if anything changed) (0154); saved Business Inbox drafts and replies, resumed on any device by their author, never overwriting a newer save (0155); "Short welcome note" vs "Family welcome · personalised"; personal-line address check | Claude | Built and tested on fictional data; for branch `claude/email-workspace` | `src/app/(portal)/email/{page,drafts,scheduled,sent,reminders,inbox/*}`, `src/app/(portal)/inbox/*` (redirects now), `src/components/email/shell/*`, `src/components/email/{scheduled-view,new-email-menu,email-page,schedule-send,template-library}.tsx`, `src/components/children/welcome-schedule.tsx`, `src/components/inbox/{inbox-list,composer,thread-view}.tsx`, `src/lib/data/email-workspace.ts`, `src/lib/actions/{email-schedule,email-workspace,welcome-schedule,inbox-drafts}.ts`, `src/lib/onboarding/{scheduled,release,photos}.ts`, `src/lib/email/{routes,schedule-lock}.ts`, cron route, sidebar and mobile nav |
| Document organisation review of live documents | ChatGPT | Can start: p187 is live. Claude must not rename or recategorise live documents | Live data only, through the new screens |

ChatGPT: p183–p188 are on `main` and ready for independent review. Please don't change staff profile files (`src/components/staff/*`, the staff profile page) while the redesign is in progress; send findings instead.

## Database migrations not yet applied live

For p200 (Email redesign), all needing Ethan's approval before they're applied, in order:

- **0153** `email_schedule_change`: cancels or moves every copy of a scheduled email in one locked step, so the scheduler can't send some copies while others are cancelled. Adds one function; changes no data. Before it runs, Cancel still works (copy by copy, refusing if any copy is sending) and Change time explains it needs the update. Rollback: drop the function.
- **0154** scheduled family welcomes: six columns on `family_onboarding_emails` (time, who approved, a fingerprint per adult's copy, hold reason and time, release claim), functions to schedule / unschedule / move and, for the scheduler only, claim / hold / finish; and the once-a-minute job also wakes when a welcome is due (same address and secret). Changes no existing welcome or function. Rollback steps are in the file.
- **0155** `inbox_drafts`: saved Business Inbox drafts (only typed text and Gmail ids; closed to browsers like the other inbox tables). Rollback: drop the table.

(0152 applied 21 Dec 2026. The live copy of its save function has three explanatory comments left out; the code is identical to the repo file.)

## Recently completed

| Package | What | State |
|---|---|---|
| p185 | Completed safety check counts as Safety Checking on file; 0150 | Live |
| p184 | Shared coordination docs | Committed |
| p183 | Settling visits on My day (0149), sign-in code email, welcome code on file, handbook editor (0144), statements due | Live. Handbook not yet published |
| p182 | Settling visits on Attendance, staffing ratios, booked roll; 0148 | Live |
| p181 | "Uploaded [date]" hidden on document displays | Live |
| p179–p180 | Settling visits on Home and Calendar; updated visit email; 0147 | Live |
| p178 | Settling-in plans; 0146 | Live |
| p177 | Sign-in codes storage and import review; 0145 | Committed, migration applied. **No codes imported yet** |

## Testing done (on fictional data in Claude's workspace)

- p200 (Email redesign): Postgres tests `test_0153` 19/19 (bad action, stale time, too soon/far, moved together, cancel keeps a design approval, a copy already sending refuses everything, both orders of a race with the scheduler), `test_0154` 37/37 (code refused, version, fingerprints for exactly the recipients, scheduled can't be saved, sent now or get a copy, change time only with the same copies, stale page, scheduler-only functions, claim once, cancel refused once claimed, 0143's one-copy rule, hold only before anything went, finish outcomes, saving clears the hold, cancel-then-claim race), `test_0155` 10/10. Browser tests (fake Gmail and mail service): `emailws/s1` 30/30 (bulk delete/send, review send, single send, typing over a schedule, discard, attachments, stale ticks all refused; read-only view; change time keeps content; stale tab; locked while sending; cancel beats the scheduler; birthday on a new day needs review; before 0153; phone), `emailws/s235` 37/37 (one Email item, unread agrees on Email, Inbox tab and Home, Home marks nothing read, last view remembered but View inbox wins, Home row opens that conversation and Back returns Home, old links, New email order, Email tools, no inbox access, business drafts autosave / resume on a second window / no overwrite of a newer save / discard asks / reply draft with its conversation / someone else's draft refused, 320/390/768px), `emailws/s4` 40/40 (two adults with different children, fees for the bill payer only, preview for the delivery day, approve & schedule, Email and Children open the same welcome, code refused on page and server, change time, too late after a first day, release sends each adult once even with two runs, held when a contact changed, Return to drafts beats the scheduler, lost provider answer checked again with the same key and never sent twice, phone). Updated for the new behaviour: `schedule` (scheduled emails open read-only), `bdaysched`, `welcomesend` and `welcomeentry` (test wording). Type check clean.
- p199: new browser test `staffdir/flow` 61/61 (tools and their access for admin and manager, menu keyboard and Escape, counts and the each-person-once rule, renewals order and dates, practising certificate, a replaced document never alerting, missing and optional kept apart, search by name, role and without accents, room + employment filters, No room, grouping in the centre's room order, sorting, every shortcut's destination, coming back from a profile, former staff, Add staff, phone wording, the Filters sheet, 44px controls, no sideways scrolling); layout checked at 320, 375, 390, 430, 768, 1024, 1180, 1280 and 1440px. Existing suites updated for the new hooks (Staff tools menu, opened-row markup): staffdocs, safetyonfile, payrollimport, ppstage2, regstage3.

- p198: database test `test_0152` 43/43 (permissions, repeat saves, every check, duplicates, signed-out lookup gives no names or notes, removal and re-adding, cancellation, nothing deleted, other functions and certificates unchanged); unit `firstaid` 34/34 (wording, .ics in summer and winter time, render, pay parity unchanged); browser `firstaid/flow` 56/56 (paired and solo bookings, previews, save without email, duplicate, prepare twice, missing address, test send, partial failure and retry with no double send, removing a person, cancelling, Calendar, kaiako denied); real production build signed out: calendar link 21/21 (phone download, edits, removed person, cancelled, junk links) and the full signed-out crawl 119/119 (the calendar link is the one new public address).

- p197: new browser test `welcomeplay` 6/6; welcome 91, welcomesend 85, welcomeentry 63, welcomehandbook 18, unit welcome 117/117.
- p196: unit `hbblock` 23/23 (published, unpublished, taken down, bad addresses, escaping, plain text, classic look, edited-template upgrade, facts lists) and `welcome` 117/117; browser `welcomehandbook` 18/18 (welcome preview in each state, phone full-width button, edited template keeps its wording, editor section and settings); welcome 91, welcomesend 85, welcomeentry 63, welcomecodes 14, design 74, templates 26, testemail 22, birthday 69, codeemail 15, settling 1–5, ppemails 13, handbookeditor 19, signincodes 39 all pass; ppstage4 54/55 (a Home item now sits below the fold on today's date; test-only, I-9). Real production build, signed out: 119/119, plus the completed draft published on the local test database: page served with its security rules and no-index, no script or security-rule errors, print view works, taken down again (404).
- p195: unit test `voidedlines` 10/10 (totals and balances identical with or without voided invoices; only voided invoices actually sent to the family in the period are listed, not voided drafts or test sends; note escaped); new browser test `voidstatement` 17/17 (preview, send dialog, emails sent to the fake email service, no invoice changed); `feepayments` 62/62, `invoicing` 57/57, `statementsdue` 7/7, `families` 39/39, `feesf1` 18/18; type check and production build pass. `feeagree` 17/23: its failures are about the weeks of 28 December (it has no fixed test date) and it doesn't use statements; logged in ISSUES.
- p192–p194 (stages 4–6): new browser test `profile45` 31/31 (roster history, availability, leave, pay, growth, notes, manager view, phone); small-phone check of every section: no sideways scrolling; the full regression run below.
- p191 (stage 3): unit tests (document groups and search) 9/9; new browser test `profile3` 36/36; safety, Police vet, documents, registration and pay parity suites updated for moved content and passing.

- p190: unit tests (masking, tenure, form checks) 20/20 and Overview 39/39; new browser test `profile2` 38/38; `profile1` 52/52; `paydetails` updated for payroll details moving to Pay & payroll; every staff suite, Home, kaiako and welcome pass; type check and build clean.

- p189: unit tests (Overview rules and sections) 38/38; new browser test `profile1` 52/52 (desktop and phone); every staff profile suite passes after updating three tests for moved content (availability, regstage2, staffdocs/safetyonfile Overview counts); Home, kaiako and welcome suites pass; type check and build clean.

- p187: database test 0151 35/35; unit tests (naming and warnings) 27/27; browser test `docedit` 40/40; staff documents, safety check on file, Police vets, safety 1–4, upload dates, registration, Home and kaiako suites all pass; type check and build clean.

- p185: new database test 0150 9/9; new browser test `safetyonfile` 19/19; staff documents 21/21, Police vets 32/32, safety 34/34, upload dates 27/27.
- p183: database tests for 0144 (74), 0149 (8); unit tests for settling, welcome, sign-in codes, statements due and middleware; browser suites for settling, welcome, sign-in codes, code email, handbook editor, statements due and the main regression suites; type check and production build clean; signed-out crawl of a real build 119/119 (every private page goes to sign-in).
- Known failures: see `ISSUES.md` (I-1, I-5).
- Not tested: anything on the live site after a push. A read-only live check follows each push.

## Built but switched off or unused

- Morning email: no recipients turned on.
- Statements due: no family set to regular statements.
- Whānau app (Stage B): switched off.
- Stripe: test mode only.
- Public handbook: database ready, not published (needs the wording in I-7).
- Sign-in code email and welcome "code on file": nothing to use until codes are imported.

## Waiting on Ethan

0. p200: review the Email redesign previews; approve (or not) migrations 0153, 0154 and 0155; then merge and deploy when ready.
1. Import the sign-in codes on the Sign-in codes page.
2. Welcome template allergy wording (I-6).
3. Handbook wording (I-7).
4. Six decisions in the Family access Stage C plan.

## Next for Claude (once Ethan chooses)

Handbook link in the welcome email; investigate I-1.
