# Monthly staff update: handover (p223, 2 January 2027)

**Status: Live (2 January 2027, with Ethan's yes). Merged to `main` and pushed (51d57b2). Migration 0167 is applied live and checked: every function matches the tested copy, all 18 tables are closed to direct access, no update, review or email was created, and policies, staff, calendar events and email history are unchanged. No staff update has been sent yet.**

## What it does

- **Email → Staff Update.** One draft a month. On the 25th Earlydesk prepares next month's draft with suggested dates, upcoming policy reviews and last month's outcomes. A person writes, chooses and approves. Nothing is sent without an approval.
- **The email.** One private copy for each person, with their own private link. **Nobody needs a login.**
- **Their page** (`/update/<link>`). The update, the policy itself to read, a private reply, and signing at the end: tick, then draw a signature or type a name.
- **Private replies.** Answering someone emails them a separate link to that one conversation. The words never go in the email.
- **Policy and sign-off sheet.** On each review, and in Policies → Review & history: the policy with everyone's signatures at the back, to print or save as a PDF. The policy file isn't changed.
- **My day.** For anyone who does have a login: A "This month at Beach Kids" card, each person's own policy reviews, and a history of updates, receipts and private replies.
- **Responses.** Deliveries, signatures, questions and the decision are kept apart. Team reviews also show in Policies → Review & history.

## Who can do what

| Action | Who |
|---|---|
| Prepare a draft, see counts | Admin and manager logins |
| Approve, schedule, remind | Admins, and managers given "Can approve" in Settings and planning |
| Read a reply or private kōrero | Only the review leads named when it was sent. Being an admin isn't enough |
| Record the decision, or a formal review | Admins only |
| Approve a policy version | Unchanged: in Policies, by an admin |
| Read, reply, sign | The staff member, from the private link in their own email, or their login |
| Cancel or replace someone's link | Anyone who can approve, in Responses → Everyone's copy and private link |

## Rules worth knowing

- A review is tied to one exact policy version. A newer version retires the review. Signatures stay with the version that person read and never carry over.
- Signing needs the person's private link (or login), the box ticked, a signature and the button pressed. A repeat returns the same receipt. A paper or in-person record never counts as a signature.
- **A private link can sign.** Ethan chose this on 2 January 2027, without an emailed code. It replaces the line in his first brief that a link alone is never a signature. Anyone holding the link could sign as that person, so the email asks people not to forward it, and every signature and sign-off sheet says it was made from a private email link.
- Links last 90 days, or 30 for a reply. They end when cancelled, replaced, or the person leaves. A link only reaches that one person's update. It never shows what they've written, in case it's forwarded.
- The saved email history shows "[their private link]" in place of the link, so management can't open someone's page.
- Opening a page signs nothing and isn't recorded. Mail scanners open links too.
- Approval fixes the words, people, dates and versions. At send time these are checked again. A changed event, policy, approver or closed day takes it back to a draft with the reason. More than six hours late also needs a fresh approval.
- Publishing and emailing are separate. If an email fails, it can be sent again from Responses. Until then, plan a paper copy.
- A changed or shared email address holds that one copy. It's never sent to the new address without someone choosing to.
- Staff updates can't be edited, resent or deleted from the ordinary email screens.

## Scheduler

Migration 0167 adds one Supabase job, `earlydesk-staff-update`. It checks every minute and calls `/api/cron/staff-update` only when there's work. It uses the existing `earlydesk_cron_secret` and `CRON_SECRET`, so there's nothing new to set up.

**To turn off automatic drafts:** Email → Staff Update → Settings and planning → untick "Prepare a draft automatically". "Prepare update" still works by hand.

**To stop everything, including approved sends and reminders:** run `select cron.unschedule('earlydesk-staff-update');`. Running 0167 again puts it back.

## Going live (Ethan's steps)

1. Done: merged and deployed.
2. Done: migration 0167. It adds 18 tables, three empty columns on `centre_events`, functions, one guard on `email_messages` and the job above. It creates no update, review or email. A rollback is at the end of the file; use it only before anything has been signed.
3. In Settings and planning, choose the sign-off names and who private replies go to. For now Ethan is the only approver (admins can always approve).
4. Check every staff member has their own correct email address. A shared address isn't sent. On 2 January two active staff had the same address on their records.
5. Send a test to yourself and open it on a phone and in Outlook. Its link opens a sample page.

## Files

- Database: `supabase/migrations/0167_staff_updates.sql`
- Rules, email and sending: `src/lib/staff-update/`, `src/lib/actions/staff-update.ts`, `src/app/api/cron/staff-update/route.ts`
- Management: `src/app/(portal)/email/staff-update/`, `src/components/staff-update/`
- Staff, from the email: `src/app/update/[token]/`, `src/lib/actions/staff-link.ts`, `src/lib/staff-update/link.ts`. `src/lib/supabase/middleware.ts` lets `/update/<link>` and the PDF viewer files open signed out
- Staff, signed in: `src/app/(kaiako)/my/reviews/`, `src/app/(kaiako)/my/updates/`
- Small changes to Email (tabs, Scheduled, Sent), Calendar ("Include in monthly staff update"), Policies (Team reviews), My day and sign-out (Switch account)
- Header art: `public/email/coast-staff.png`. Unit tests: `tests/staff-update.test.cjs`

## Tests run

All on made-up people, a local Postgres database and captured mail. No real email was sent.

- Database rules: 152 of 152, and 42 of 42 for private links and signatures.
- Opening, reading, replying and signing from the email with nobody signed in, and the sign-off sheet: 37 of 37. The built site was also started to check that these pages open signed out and everything else still asks for a login.
- The whole January example in the real screens (draft, approval, send, sign, reply, new draft, decision, February): 83 of 83.
- Awkward cases (two editors, failed saves and emails, long names, phone and iPad, withdrawn reviews, signed out, before the migration): 56 of 56.
- Unit tests: 32 of 32, nine of them new. Production build passes. Lint is unchanged at 36 existing errors, none in these files.
- Existing suites with no failures: email templates, tests, schedule (dated), bulk drafts, inbox, contacts, signatures, Christmas, first visit, welcome, birthdays, policies, Home, dashboard, permissions, sign-in codes, day status, one-off availability, shared roster, follow-ups.
- Existing suites with failures: `schedule` (5, needs 21 December as today), `kaiako` (1, already listed as known), `timeaway` (stops at its second check), `welcomesend` (1) and `stage5a` (1). The last three were rerun on the code before this work and fail the same way.

## Not verified

- Real Gmail, Outlook or Apple Mail, and a real iPhone or iPad. Checked in Chromium at phone, iPad and desktop sizes, and with images blocked.
- The live scheduler calling the live site. The job's due check and the route's work were tested separately.
- The real policies store.
- Whether ERO would accept this kind of sign-off. Check before relying on it.
