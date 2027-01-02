# Monthly staff update: handover (p223, 2 January 2027)

**Status: Built, on branch `claude/staff-update`. Not merged, not deployed. Migration 0167 is Proposed and has not been run on the live database.**

## What it does

- **Email → Staff Update.** One draft a month. On the 25th Earlydesk prepares next month's draft with suggested dates, upcoming policy reviews and last month's outcomes. A person writes, chooses and approves. Nothing is sent without an approval.
- **The email.** One private copy for each person. It links to My day, never to a file.
- **My day.** A "This month at Beach Kids" card, each person's own policy reviews, and a history of updates, receipts and private replies.
- **Responses.** Deliveries, signatures, questions and the decision are kept apart. Team reviews also show in Policies → Review & history.

## Who can do what

| Action | Who |
|---|---|
| Prepare a draft, see counts | Admin and manager logins |
| Approve, schedule, remind | Admins, and managers given "Can approve" in Settings and planning |
| Read a reply or private kōrero | Only the review leads named when it was sent. Being an admin isn't enough |
| Record the decision, or a formal review | Admins only |
| Approve a policy version | Unchanged: in Policies, by an admin |
| Read, reply, sign | The staff member, through their own linked login |

## Rules worth knowing

- A review is tied to one exact policy version. A newer version retires the review. Signatures stay with the version that person read and never carry over.
- Signing needs the person's own login, the box ticked and the button pressed. A repeat returns the same receipt. A paper or in-person record never counts as a signature.
- Approval fixes the words, people, dates and versions. At send time these are checked again. A changed event, policy, approver or closed day takes it back to a draft with the reason. More than six hours late also needs a fresh approval.
- Publishing and emailing are separate. If an email fails, the task is still in My day.
- A changed or shared email address holds that one copy. It's never sent to the new address without someone choosing to.
- Staff updates can't be edited, resent or deleted from the ordinary email screens.

## Scheduler

Migration 0167 adds one Supabase job, `earlydesk-staff-update`. It checks every minute and calls `/api/cron/staff-update` only when there's work. It uses the existing `earlydesk_cron_secret` and `CRON_SECRET`, so there's nothing new to set up.

**To turn off automatic drafts:** Email → Staff Update → Settings and planning → untick "Prepare a draft automatically". "Prepare update" still works by hand.

**To stop everything, including approved sends and reminders:** run `select cron.unschedule('earlydesk-staff-update');`. Running 0167 again puts it back.

## Going live (Ethan's steps)

1. Merge and deploy the code. Until 0167 is run, the Staff Update tab says it isn't switched on and everything else works as before.
2. Approve migration 0167. It adds 17 tables, three empty columns on `centre_events`, functions, one guard on `email_messages` and the job above. It creates no update, review or email. A rollback is at the end of the file; use it only before anything has been signed.
3. In Settings and planning, choose the sign-off names, who private replies go to, and who can approve.
4. Set up staff logins (Settings → Users & access). Without one, a person gets the email but can't read or sign online.
5. Send a test to yourself and open it on a phone and in Outlook.

## Files

- Database: `supabase/migrations/0167_staff_updates.sql`
- Rules, email and sending: `src/lib/staff-update/`, `src/lib/actions/staff-update.ts`, `src/app/api/cron/staff-update/route.ts`
- Management: `src/app/(portal)/email/staff-update/`, `src/components/staff-update/`
- Staff: `src/app/(kaiako)/my/reviews/`, `src/app/(kaiako)/my/updates/`
- Small changes to Email (tabs, Scheduled, Sent), Calendar ("Include in monthly staff update"), Policies (Team reviews), My day and sign-out (Switch account)
- Header art: `public/email/coast-staff.png`. Unit tests: `tests/staff-update.test.cjs`

## Tests run

All on made-up people, a local Postgres database and captured mail. No real email was sent.

- Database rules: 152 of 152.
- The whole January example in the real screens (draft, approval, send, sign, reply, new draft, decision, February): 82 of 82.
- Awkward cases (two editors, failed saves and emails, long names, phone and iPad, withdrawn reviews, signed out, before the migration): 56 of 56.
- Unit tests: 32 of 32, nine of them new. Production build passes. Lint is unchanged at 36 existing errors, none in these files.
- Existing suites with no failures: email templates, tests, schedule (dated), bulk drafts, inbox, contacts, signatures, Christmas, first visit, welcome, birthdays, policies, Home, dashboard, permissions, sign-in codes, day status, one-off availability, shared roster, follow-ups.
- Existing suites with failures: `schedule` (5, needs 21 December as today), `kaiako` (1, already listed as known), `timeaway` (stops at its second check), `welcomesend` (1) and `stage5a` (1). The last three were rerun on the code before this work and fail the same way.

## Not verified

- Real Gmail, Outlook or Apple Mail, and a real iPhone or iPad. Checked in Chromium at phone, iPad and desktop sizes, and with images blocked.
- The live scheduler calling the live site. The job's due check and the route's work were tested separately.
- Real staff logins and the real policies store.
