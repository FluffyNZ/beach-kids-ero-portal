# Earlydesk handover

**Last updated:** Monday 21 December 2026, by Claude (first aid bookings, p198, on branch `claude/first-aid-bookings`).

Update this file at the end of every piece of work. Keep it to the current state; history belongs in git and `EARLYDESK_ROADMAP.md`. No personal staff, child or family details, passwords or confidential records here.

## Where `main` is

- GitHub `main` = commit `a40a9ff` (up to p189: staff profile redesign stage 1). Vercel deploys `main`.
- Live database: migrations up to **0151** all applied (0151 applied 20 Dec 2026; no existing document changed; live functions match the tested copies).
- Staff profile redesign stages 2–6 (p190–p194) committed (f73e19b); p195 statements committed (main b038020).
- Written to Ethan's computer, **not yet committed**: p196 (whānau handbook section in emails; handbook page print / save as PDF, last updated, facts lists; editor readiness list).
- p196 committed and pushed (main 768d177). **Whānau handbook published 21 Dec 2026** (first edition, at Ethan's request; saved and published through the normal handbook functions as his login). Welcome emails now show the handbook button. Ethan will update the written complaints procedure (old Ministry/ERO numbers) and re-upload it to Policies later.
- p197 (per-family "Come back for a play" switch on the welcome email; no migration) committed and pushed (main 0af3de2).
- Written to Ethan's computer, **for branch `claude/first-aid-bookings`, not on `main`**: p198 first aid bookings. Needs migration **0152** (not applied live). Don't merge or deploy until Ethan approves the migration and the review.
- Next Claude package number: **p199**.

## Work in progress

| Task | Owner | State | Areas and files |
|---|---|---|---|
| Staff profile redesign (6 stages). Stage 1 live (p189). Stages 2–6 committed (p190–p194, main f73e19b) | Claude | Done; Ethan reviewing in use | `src/app/(portal)/staff/[id]/page.tsx`, `src/components/staff/profile/*` (stage 2: `employment-details.tsx`), `src/lib/staff-profile/employment.ts`, `src/lib/page-titles.ts`, `src/lib/staff-profile/*`, `src/lib/data/staff-profile.ts`, `src/components/ui/record-shell.tsx`, `src/components/icons.tsx`, `src/components/staff/{staff-actions-menu,document-menu,required-documents-panel}.tsx`, `src/app/globals.css`. Stages 2–6 will touch every `src/components/staff/*` profile panel |
| Statements: a "Cancelled invoices" list (voided invoices the family was sent, marked Voided, $0 to pay, never in totals or balances) and an optional note when sending a statement | Claude | Committed (p195, b038020) | `src/lib/finance-ledger.ts` (`voidedInvoiceLines`, `StatementSummary.voided`), `src/components/finances/{finance-documents,send-statement-panel}.tsx`, `src/lib/email/invoice-email.ts`, `src/lib/actions/statements.ts`, `src/app/(portal)/finances/statements/page.tsx` |
| Whānau handbook: email section (button while published, the template's own fallback otherwise; any template can add it; welcome uses it in place of its handbook line), handbook page print / save as PDF and "Last updated" on the home page, always-open facts lists, mailto/tel links, editor readiness list; completed handbook wording (draft only) | Claude | Built and tested (p196); not committed. Handbook acknowledgement is a proposed next stage (ROADMAP) | `src/lib/email-design/{model,render,render-earlydesk,presets}.ts`, `src/components/email/design/{design-canvas,design-dialogs}.tsx`, `src/app/(portal)/email/design/page.tsx`, `src/lib/handbook/{link,content,document}.ts` (document.ts is generated from the approved design source by Claude's generator; edit through it), `src/components/settings/handbook-editor.tsx`, `src/lib/data/{email-hub,onboarding}.ts`, `src/lib/onboarding/welcome.ts` |
| First aid bookings (p198): Staff → Qualifications → First aid → Book first aid; one booking for one or two staff; personalised emails with an "Add to calendar" link (signed-out, per-person, revocable .ics in NZ time); read-only Calendar event for managers and admins; booking never changes certificates or expiry dates | Claude | Built and tested on fictional data; on branch `claude/first-aid-bookings`; migration 0152 waiting for Ethan's approval | `supabase/migrations/0152_first_aid_bookings.sql`, `src/lib/first-aid/booking.ts`, `src/lib/data/first-aid{,-send,-public}.ts`, `src/lib/actions/first-aid.ts`, `src/lib/actions/email.ts` (send guard), `src/app/(portal)/staff/first-aid/**`, `src/app/first-aid/calendar/[token]/route.ts`, `src/components/staff/first-aid/*`, `src/components/staff/profile/qualifications-parts.tsx`, `src/app/(portal)/staff/[id]/page.tsx` (First aid card), `src/lib/email-design/{model,render,render-earlydesk,presets}.ts`, `public/email/{banner-first-aid.jpg,icon-calendar-white.png}`, `src/lib/calendar/categories.ts`, `src/components/calendar/calendar-item-ui.tsx`, `src/app/(portal)/calendar/page.tsx`, `src/lib/supabase/middleware.ts`, `src/lib/access.ts`, `src/components/icons.tsx` |
| Document organisation review of live documents | ChatGPT | Can start: p187 is live. Claude must not rename or recategorise live documents | Live data only, through the new screens |

ChatGPT: p183–p188 are on `main` and ready for independent review. Please don't change staff profile files (`src/components/staff/*`, the staff profile page) while the redesign is in progress; send findings instead.

## Database migrations not yet applied live

- **0152 first aid bookings** (p198). Adds three tables (bookings, attendees with each person's calendar link, and the link from each booking email to its email row), three functions (save, cancel, and the signed-out calendar lookup) and their access rules. Changes no existing table, function or record. Waiting for Ethan's approval.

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

1. Import the sign-in codes on the Sign-in codes page.
2. Welcome template allergy wording (I-6).
3. Handbook wording (I-7).
4. Six decisions in the Family access Stage C plan.

## Next for Claude (once Ethan chooses)

Handbook link in the welcome email; investigate I-1.
