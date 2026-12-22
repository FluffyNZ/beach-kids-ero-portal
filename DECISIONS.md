# Earlydesk decisions

Decisions Ethan has made. Add new ones at the top of the right table with the date (NZ). Don't change an old decision; add a new row that replaces it and say which one it replaces. Older decisions (D1–D9) are in `EARLYDESK_ROADMAP.md`.

## Standing rules (apply to all work)

| Rule |
|---|
| Ethan approves each stage before the next one starts. |
| Production is read-only during development: no test children, attendance, invoices, emails, social posts, Xero matches, settings changes or scheduled job runs on live data. |
| Database migrations are shown to Ethan first and applied only after his explicit yes. |
| No emails to families or staff during development, not even test emails, unless Ethan asks. Test with fictional people and a fake email service. |
| Preserve all existing records: invoices, confirmed ECE hours, fee calculations, discounts, subsidies, balances, staff documents, history, scheduled emails, Xero connections. |
| Never change or reconcile anything in Xero automatically. Suggestions never approve themselves. |
| Never decide automatically that a person is safe to work with children. A document existing is not a verification; Ethan confirms he has reviewed it. |
| No fuzzy or name-only matching that grants access, links records or selects a person. |
| Sensitive records (safety checks, Police vet results, contracts, payroll, sign-in codes) are restricted in the database to authorised roles, not just hidden in the UI. |
| Payroll, employment agreements, raw Police vet material, real children's photos and real sign-in codes never go into Git, logs, AI tools or test deployments. |
| No facial recognition. Missing permission is never treated as approval. Tagging a child never publishes a photo. |
| Never show placeholders, sample details or unresolved tokens to families. Don't show fee figures when fee information is incomplete. |
| No new npm dependencies without approval. |

## Product decisions

| Date | Area | Decision |
|---|---|---|
| 21 Dec 2026 | Staff directory | Redesigned to Ethan's prototype (p199). Ethan's calls: the app stays on Inter (matching the staff profiles) rather than switching one page to DM Sans; practising certificates from the registration records count as renewals in the directory; renewals use only the newest version of each document (an older, replaced file never raises an alert, as on the profile). Needs attention = active staff with a missing required document, a document expired or due within 90 days, or a qualification review overdue or due within 90 days; each person counted once; optional details never count. "On file" never means a safety check is confirmed. Claude's calls: former staff show "Former staff" in Documents (no alerts); a qualification review shows under the qualification; the Room column says "No room" for relievers without one and Employment says Relief. |
| 21 Dec 2026 | First aid bookings | Built to Ethan's design (PDF). A booking is for one or two active staff; the same person can't be on two active first aid bookings on the same day. A booking never changes a certificate, expiry date or compliance status; the certificate is still uploaded as before. Each person gets their own email (reviewed, test-sent and confirmed before sending) with their own "Add to calendar" link: a signed-out .ics in Pacific/Auckland time with no names or notes, which stops working when the booking is cancelled or they're taken off it. The Calendar shows one read-only event per booking to managers and admins only. Claude's calls for Ethan to confirm: the "Send test" goes to the signed-in manager's own address; a cancelled booking is kept and shown as cancelled; when the booking changes after an email was sent, Prepare makes a fresh email for that version and the old one stays in history. |
| 21 Dec 2026 | Staff profiles (Claude's calls overnight, for Ethan to confirm) | Documents lists every staff document, qualification ones too (the same file is also under Qualifications). Safety checking is a second part of Documents, admin only. Earlier versions of a document are kept and shown on request. Pay parity and payroll details live under Employment › Pay & payroll. Pay rate, tax code, mobile and date of birth are hidden until shown. General notes edit in place. On a phone, contact details come first. |
| 20 Dec 2026 | Staff profiles | Redesign to Ethan's 15-page concept in six stages, each shown before the next. Sections: Overview, Schedule & availability, Documents, Qualifications, Employment, More (Professional growth, Notes). Every existing ?tab= link keeps working. No business rule changes; no upload dates shown. |
| 20 Dec 2026 | Documents | Documents can be renamed and moved between categories without re-uploading. The stored file, original name, ids and upload date never change; every change is in a permanent history; contracts admin only; moving a file never completes a safety check. Claude doesn't rename or recategorise live documents; ChatGPT does a separate organisation review. |
| 20 Dec 2026 | Safety checking | A completed safety check recorded in Earlydesk counts as "Safety Checking" on file, even with no PDF attached. In-progress, abandoned, "not suitable" and amended-away checks don't count. |
| 20 Dec 2026 | Coordination | Claude is the primary developer. ChatGPT (Codex) does independent review, testing, research, design and data organisation. Shared state lives in these root files in GitHub. |
| 19 Dec 2026 | Settling-in plans | Unticked "free" changes wording only. Settling visits are kept apart from bookings, attendance confirmations, fees and 20 Hours ECE. A changed visit after the welcome is flagged, with a "Prepare updated visit email" action (welcome-style design); never sent automatically. |
| 19 Dec 2026 | Documents | "Uploaded [date]" is hidden on document displays; real upload timestamps are kept in the database and audit history. |
| 22 Dec 2026 | Fees and dates in the public handbook | At Ethan's request the handbook may show **standard centre fees** (the hourly rate and session prices, before funding). Children's details, individual family charges, discounts, balances and codes stay out. The amounts live in the centre's editable handbook content, never read from family accounts or the finance system. Families no longer see a "Last updated" date anywhere (page, footer, print or PDF); publication times and the private Published versions list are kept. This supersedes the sentence "Fee amounts are never in the handbook" in the 21 Dec "Handbook in emails" decision; the email button and fallback are unchanged. |
| 21 Dec 2026 | Handbook in emails | A "Whānau handbook" email section: a button to the published handbook, or the template's own fallback words while none is published. The address is filled in when an email is prepared, never typed into a template, so new editions carry through. An edited welcome template's handbook line becomes the section's fallback when it's opened (stored templates, drafts and sent emails aren't rewritten). ~~Fee amounts are never in the handbook.~~ (superseded 22 Dec 2026, see above) |
| 18–19 Dec 2026 | Sign-in codes | Codes belong to the individual adult, not the child or family. Admins only manage and reveal codes. Codes are encrypted; masked in tests, history and drafts; only sent to an authorised, unrestricted adult with a verified individual email, immediately after approval (no scheduling, no stored retries). |
| 18 Dec 2026 | Welcome email | Nothing sends automatically on enrolment. One copy per recipient. Children's photos stay out of the sent email (other photos can be added to the template). |
| 18 Dec 2026 | Public handbook | Address is `earlydesk.nz/handbook`. Only published content and approved images are public, enforced in the server and database. No drafts, private data, QR code for a draft, or email on publish. Must allow per-centre addresses later without breaking the existing link. |
| 17 Dec 2026 | Safety checking | Dashboard reminders only; no automatic emails. |
| 17 Dec 2026 | Staff | Qualified teachers don't need a Police vet document (Teaching Council vets them); directors need only safety check and two forms of ID. |
| 17 Dec 2026 | Morning email | Admins only for now; Monday to Friday; no automatic retry. |
| 13 Dec 2026 | Card payments | Stripe stays in test mode until Ethan approves live payments. |
| 12 Dec 2026 | Fees | Bill from bookings, no charge for closed days, short days charge only open hours. |


## Email redesign (p200, 21 Dec 2026)

- **One Email item.** Business Inbox is Email's first tab (`/email/inbox`); old `/inbox` links redirect with only their known, safe parameters. One mailbox connection, one unread count (the same live status as before), one set of permissions. The Email badge is the unread count for logins with inbox access; for anyone else it's this week's email reminders, in grey and labelled. Reminders are never added to unread.
- **Five views, one row per message.** A message's copies (saved together: same created time and author) are one row with its copies underneath. Never grouped by subject, sender or time alone. Each message is in exactly one of Drafts, Scheduled or Sent; failed, held, stuck or partly sent ones are in Needs attention with a reason and one next step, never back in Drafts as ordinary drafts. Search, filters, order and place are kept per view for the browser session only (never in the address).
- **Scheduled emails are locked.** Every draft write carries a "not scheduled" condition, so a stale tab, bulk action or direct request can't change, send or delete a scheduled email. Only Change time (time only, keeps the approval; a date-bound email on a new day needs a fresh review), Return to Drafts and Cancel schedule & edit, which change all copies together in one locked step (0153).
- **Scheduled family welcomes** use their own release path, never the ordinary sender. Approval stores a fingerprint of each adult's copy for the delivery day, not the content. At release every copy is built again from the records; any difference, failed check, or a first day on or before the delivery day holds it back to a draft with the reason. A sign-in code is never scheduled (refused on the page, by the server and by the database). A copy whose provider answer is lost stays "sending" and is checked again with the same delivery key, which can only deliver once.
- **Business drafts are Earlydesk drafts**, not Gmail drafts: only typed text and Gmail ids, for their author, in the connected mailbox. A newer save from another tab or device is never overwritten. Attachments and the quoted email aren't kept. Schedule send isn't offered for Gmail emails (shown as unavailable with the reason).
- **Templates**: shown as "Short welcome note" and "Family welcome · personalised" (stored names unchanged). Enrolment templates without a Childcare Subsidy reminder are flagged for review, never changed.

## Email → Templates (p201, 22 Dec 2026)

- **One list, one row style.** Every template is a row drawn like the Practising certificate renewal row: artwork, name, one line, one action. Other permitted actions sit under ⋯. No category headings or instructions on the page.
- **Workflow rows open their existing chooser or preparation step**, never send or schedule. Each keeps its own server-side permissions; a row is shown only to logins allowed to use it (certificate and sign-in codes as before, pay parity for admins, first aid when first aid bookings are ready).
- **Hiding stock starters is reversible and conservative.** A template is hidden only when it is one of the 16 original stock keys, has no design, has never been edited (no editor recorded and its update time equals its creation time). Nothing is deleted or deactivated. Lookups by key (reminders, drafts, old links) still find them.
- **Saved designs and text templates open a copy.** Using a template never changes the shared template; Edit shared template is a separate, named action.
- **Thumbnails use banner artwork only**, never photo blocks, so no child or recipient appears in the list.

## Professional Growth Cycle (p202, 22 Dec 2026)

- **One history per staff member.** The 0056 cycles and goals are reused; the newest open cycle leads; several open cycles are chosen explicitly; nothing starts a cycle silently. The legacy reflections field stays management-only and is never copied into My growth; nothing is backfilled from it or from the Professional Growth Cycle document category.
- **Permissions are assignments, not titles.** An admin gives a login work, coach, mentor or review access for chosen staff members (Settings → Users & access). Revocable, audited, never to oneself. Management keeps cycles and goals but sees work only when it's shared with them.
- **Drafts are private; sharing copies a version.** Others read only the version that was shared, while they're in its audience (and, for named people, still assigned). Changing who sees it, sharing edits or adding a reviewer is explained first. Nothing is deleted: authors archive and restore in open cycles; closed cycles are read-only.
- **Separate decisions in the review.** Participation, professional judgement, cycle closure and certificate type are separate; the judgement is blank until chosen; unresolved concerns need support and a review date and aren't a fail; only an assigned reviewer who isn't the teacher, after confirming eligibility outside Earlydesk, can issue; nothing is sent to the Teaching Council.
- **References, not copies.** Linking existing work stores a reference and the person's own note — never the original's content, children, photos or signed links. Suggestions are worked out locally from the person's own words, explained, unticked until chosen, and remembered when rejected. No AI service is used.
- **Calendar:** one review item per open cycle; check-ins only for the two people in them, without notes.

