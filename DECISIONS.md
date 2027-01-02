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

## FamilyBoost (p224, 2 Jan 2027)

- Reviewing, approving and sending are three separate steps. Nothing approves, schedules or sends itself.
- Every account is in exactly one group: To approve, Needs review, Delivery or No statement. Anything unresolved is Needs review, even at $0.
- If something can't be read (fees, preferences, centre details), the email waits. It is never assumed to be fine.
- Draft invoices are opened and shown, never issued, voided, waived or changed from FamilyBoost. A $0 draft still needs someone to look.
- The fee amount stays in the PDF. Earlydesk never says a family is eligible or what they'll get back; Inland Revenue decides.
- Downloading a PDF doesn't count as giving it to the family.

## Monthly staff update (p223, 2 Jan 2027)

From Ethan's brief:

- **Nothing goes without an approval.** The 25th prepares a draft only. Changes after approval hold it.
- **Three separate things:** reading a draft, acknowledging an approved policy, and the centre's own review or approval. A signature means "I've read it", not "I agree".
- **Three separate permissions:** approving the email, deciding on a policy, and reading private replies.
- **Staff sign from a private link in their email, with no login and no emailed code** (Ethan, 2 Jan 2027, because logins will wait for the app). This replaces "never a link alone" in the original brief. The signature is drawn or typed, tied to the exact version, and the record says how it was made. Paper and in-person records are still labelled as such.
- **Signatures go with the policy** as a sign-off sheet behind it. The policy file itself is never changed.
- **No leaderboard.** Reminders are private and only go to people who still need to sign.
- **Whānau are asked separately**, with nothing copied from staff.

Claude's choices, for Ethan to change if he'd like:

- An admin who isn't a named lead sees that a reply exists, but not what it says.
- More than six hours late, or on a closed day, an approved update is held rather than sent.
- Relievers are left out unless chosen. Calendar events marked Other can't be included.

## Product decisions

| Date | Area | Decision |
|---|---|---|
| 2 Jan 2027 | Roster: sharing | (p222, changes the p218 row) Names are first name and last initial. Leave recorded as plain Leave shows as "Leave" in the image, with no reason. Sick and unpaid leave still show as no shift. |
| 2 Jan 2027 | Roster: leave | (p222) The leave type Other is called Leave. It isn't counted as paid or unpaid. |
| 2 Jan 2027 | Roster: sharing | (p221) Staff can be put in a different order in the shared roster image, for one week at a time. The order is saved in the browser, as staff ids only, and never changes the roster itself. Working staff first counts a real shift in the week; on call alone doesn't count. |
| 2 Jan 2027 | Staff: roster names | (p220) Staff who go by another name can have it saved as a roster name for the shared roster image. Their full name stays on every other page and document. |
| 2 Jan 2027 | Roster: sharing | (p219, adds to the p218 row) On call shows in the shared roster image. |
| 2 Jan 2027 | Roster: sharing | (p218, Ethan's approved Design 2) The weekly roster can be downloaded or shared as a JPEG. It includes everyone with a shift, approved annual leave or a recorded statutory holiday. Only AL and STAT appear as leave codes; pay, notes and other absences never do. Child numbers are on unless switched off for that week. Nothing is posted automatically. |
| 2 Jan 2027 | Roster: on call | (p217, Ethan's choices) On call time does not count towards rostered hours or wage cost; when someone is called in they get a normal shift and that counts. On call can be all day or set times. Staff see on call days once the roster is approved. |
| 21 Dec 2026 | Staff directory | Redesigned to Ethan's prototype (p199). Ethan's calls: the app stays on Inter (matching the staff profiles) rather than switching one page to DM Sans; practising certificates from the registration records count as renewals in the directory; renewals use only the newest version of each document (an older, replaced file never raises an alert, as on the profile). Needs attention = active staff with a missing required document, a document expired or due within 90 days, or a qualification review overdue or due within 90 days; each person counted once; optional details never count. "On file" never means a safety check is confirmed. Claude's calls: former staff show "Former staff" in Documents (no alerts); a qualification review shows under the qualification; the Room column says "No room" for relievers without one and Employment says Relief. |
| 21 Dec 2026 | First aid bookings | Built to Ethan's design (PDF). A booking is for one or two active staff; the same person can't be on two active first aid bookings on the same day. A booking never changes a certificate, expiry date or compliance status; the certificate is still uploaded as before. Each person gets their own email (reviewed, test-sent and confirmed before sending) with their own "Add to calendar" link: a signed-out .ics in Pacific/Auckland time with no names or notes, which stops working when the booking is cancelled or they're taken off it. The Calendar shows one read-only event per booking to managers and admins only. Claude's calls for Ethan to confirm: the "Send test" goes to the signed-in manager's own address; a cancelled booking is kept and shown as cancelled; when the booking changes after an email was sent, Prepare makes a fresh email for that version and the old one stays in history. |
| 21 Dec 2026 | Staff profiles (Claude's calls overnight, for Ethan to confirm) | Documents lists every staff document, qualification ones too (the same file is also under Qualifications). Safety checking is a second part of Documents, admin only. Earlier versions of a document are kept and shown on request. Pay parity and payroll details live under Employment › Pay & payroll. Pay rate, tax code, mobile and date of birth are hidden until shown. General notes edit in place. On a phone, contact details come first. |
| 20 Dec 2026 | Staff profiles | Redesign to Ethan's 15-page concept in six stages, each shown before the next. Sections: Overview, Schedule & availability, Documents, Qualifications, Employment, More (Professional growth, Notes). Every existing ?tab= link keeps working. No business rule changes; no upload dates shown. |
| 20 Dec 2026 | Documents | Documents can be renamed and moved between categories without re-uploading. The stored file, original name, ids and upload date never change; every change is in a permanent history; contracts admin only; moving a file never completes a safety check. Claude doesn't rename or recategorise live documents; ChatGPT does a separate organisation review. |
| 20 Dec 2026 | Safety checking | A completed safety check recorded in Earlydesk counts as "Safety Checking" on file, even with no PDF attached. In-progress, abandoned, "not suitable" and amended-away checks don't count. |
| 20 Dec 2026 | Coordination | Claude is the primary developer. ChatGPT (Codex) does independent review, testing, research, design and data organisation. Shared state lives in these root files in GitHub. |
| 19 Dec 2026 | Settling-in plans | Unticked "free" changes wording only. Settling visits are kept apart from bookings, attendance confirmations, fees and 20 Hours ECE. A changed visit after the welcome is flagged, with a "Prepare updated visit email" action (welcome-style design); never sent automatically. |
| 19 Dec 2026 | Documents | "Uploaded [date]" is hidden on document displays; real upload timestamps are kept in the database and audit history. |
| 23 Dec 2026 | First visit invitation (p206) | Ethan's brief: one designed email for families who are only looking around, separate from the post-enrolment welcome. Friendlier wording in the brief wins over the older mock-up. One recipient each; it never converts an enquiry or creates a family, child, booking, visit or task, and never promises a place. A personal reply replaces the whole opening. The enrolment form address is a saved centre setting (management only), never in code, a template or a migration; with no address saved the button can't be approved, but a visit-only email can. Session times and fees are a typed note the sender ticks as checked, never figures from Fees. The staff name is off unless switched on. |
| 23 Dec 2026 | First visit invitation refresh (p207) | Ethan's mockup: the visit is the main thing and enrolling is an optional, quieter last step. The template is updated in place, never duplicated. The new look is tied to `edition: 2` in the saved design, so edited templates, drafts and approvals made earlier keep their look and their approval. The visit times box edits the bold line in that email itself, so the box and the email can't differ. No pronouns are guessed: the wording uses the child's name or "your little one", and "they". |
| 23 Dec 2026 | Christmas & New Year email (p208) | Ethan's kit: exact wording and artwork, never rewritten. A built-in starting point, so each use begins from the original and nothing shared can be changed by accident. Dates are typed, never rolled forward or read from the calendar, and changing them never touches bookings, absences or fees; the editor says which year they're for. The hours are their own typed section because the text cleaner (rightly) removes tables. |
| 23 Dec 2026 | Internal evaluation in the navigation (p205) | At Ethan's request it is its own item under **Centre**, after Attendance, and in the phone More menu, because it is ongoing curriculum and professional practice. It is no longer listed under ERO & Compliance, which keeps ERO Checklist, Evidence Library and Audit Pack. The address, access rules, lead view and My day card are unchanged; the phone's bottom bar is unchanged. |
| 22 Dec 2026 | Internal evaluation (p204) | Curriculum evaluation (Regulation 43) is its own area, separate from operational self-review and the ERO Checklist. **Originals** (what kaiako write) are read only by their author and by the leads they were shared with, while those leads stay leads; management works from reviewed, de-identified excerpts, findings and summaries, never originals. A lead is chosen by management per evaluation, by login id, and must be an active login linked to current staff; a role title, name or hard-coded id never grants it; a new lead doesn't see earlier submissions. The audience is fixed when an example is shared, and sharing is refused if the leads changed since the author looked. Only management opens, changes the official stage, confirms findings, publishes team summaries, decides Keep / Adapt / Stop / Gather more, approves outputs and releases them; every change records who, when and why. Nothing is ever preselected or graded; a task being done never counts as impact. Possible regulatory connections are shown as unverified prompts and never linked (GMA6 is not treated as GMA104). Releases go only to the Evidence Library or Audit Pack, of the exact approved version, once per version and place; any edit needs fresh approval; withdrawal stops future access. Whānau updates stay drafts and are never sent from here. A migration never creates an evaluation. |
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


## One-off staff availability (p216, 2 Jan 2027)

- **Separate table, one row per person per date** (`staff_availability_exceptions`), never a change to `staff_availability`. Nothing has to be undone for the regular pattern to resume, and Week 1 / Week 2 can't be reset.
- **No centre id.** Earlydesk is one centre per database and has no centres table; no other staff table has one. Rows belong to a centre through their staff member.
- **A change that only repeats the usual hours isn't saved.** It would be a marker that means nothing.
- **Leave and closures can't be overridden.** Those days are locked in the panel with the reason, and refused by the server. Leave approved later still wins over a change already recorded.
- **Removing deletes the row; the log keeps it.** The log is append-only, and only the save function writes it.
- **Notes are private to managers and admins** by row-level security, and are not sent to the roster grid at all.
- **Only a new conflict flags an approved roster.** A change that settles a conflict doesn't.
- **Payroll and holiday pay keep reading the regular pattern.**
- **The page's own typeface is used** (Inter on the roster and staff pages, see I-11), not DM Sans on one panel.

## Policy reader (p214, 1 Jan 2027)

- **Every policy is shown as its own PDF, drawn on the page.** The brief allows reflowed pages only from verified content tied to the exact file, and the exact PDF otherwise. No verified source exists for the 66 live files and Claude cannot read them, so all of them use the exact PDF. Nothing is extracted, summarised or stored: the file is read in the browser each time, so a new upload can never inherit an older version's words or search results, and no migration or import is needed.
- **PDF.js is vendored in `public/vendor/pdfjs`, not added to `package.json`.** It keeps the no-new-dependencies rule, avoids Next 14's bundling problems with `pdfjs-dist`, and means only the policy page downloads it. Version 4.10.38 legacy, for older iPads.
- **Files go through Earlydesk's own route, not signed links.** `/policies/<id>/file/<version>` checks the login, the role and that the version belongs to the policy on every request. The storage path stays on the server. Exception: a file over 4 MB is redirected to a 5 minute signed link after the same checks (a Vercel function cannot return more than about 4.5 MB). All live files are under 200 KB.
- **Who sees drafts is unchanged.** Policies, versions and the bucket are readable by management logins only (admin and manager), as the database rules already say; both can read a draft, only an admin can approve, upload, review, edit or archive. "Authorised reviewer" in the brief therefore means any login that can open Policies today.
- **Contents come only from the file:** bookmarks, else tagged headings (the highest heading level that appears at least twice; the next level too when that gives fewer than three), else a list of pages. Nothing is guessed from font sizes.
- **Earlydesk's "Version n" and a label printed in the document are never merged.** The bar shows Earlydesk's version and status; "Draft 0.1", "For consultation only" and the like stay where the document prints them.
- **The tab is kept in the address without reloading** (`?tab=review|details`), the version as `?v=`, and the search words nowhere.
- **On a narrow column (under 560px) the page's empty margins are trimmed to start with** so the words are larger; the whole page is still there by sliding sideways, and Aa changes it.

## Children, profiles, bookings and fees (p213, 31 Dec 2026)

Rulings Claude made while building from Ethan's brief (he can change any of them). Not live until he releases it.

| Ruling | Why |
|---|---|
| Built in Claude's workspace and delivered to a holding folder, not to `main`. | Ethan asked for a branch and a preview before anything goes live; Claude can't create a branch, and `main` deploys on push. |
| Six profile sections: Overview, Bookings, Fees, Whānau, Health & permissions, More. Old tab names in saved links are kept as aliases. | The brief's table. Nothing that existed was removed, only moved (map in the holding folder README). |
| The week on show stays `feeWeek` in the address. A `back` address is only ever a path inside Earlydesk. No name or money is put in an address or a page title. | Old links keep working; nothing sensitive in history or logs. |
| Fee treatment of an absence is decided by an admin. A manager records time away with no decision; it is charged as booked until an admin decides, and the profile flags it. Older entries with no decision are never converted. | Preserves the existing permission and the existing meaning of old entries. |
| A draft is brought up to date from the absence step only when it is an ordinary draft (not held, approved, scheduled or changed by hand), by an admin, by exactly the amounts shown. Anything else is locked with the reason and a link. | "Never bypass a lock." Approved and issued invoices keep their own review routes. |
| Changing one day inside a longer absence keeps the original entry (cancelled, with who and when) and puts the rest back as it was. | An audit trail without a new table. |
| A booking change for a later Monday waits in its own table (0163) and is copied into the current booking the week it starts. Fees, the profile and the rolls for later weeks read it ahead. | The rolls and ratios read one current booking per child; this leaves the current week untouched. |
| "Save for later" for a new enrolment is not built. | It needs a new child status, and every screen that treats "not active" as "left" checked first. Proposed, with a plan. |
| DM Sans is used on the child profile only, through its own layout file. | The brief asks for it here; the rest of the app stays on Inter (I-11). |
| 20 Hours ECE: "also the earlier weeks" starts unticked, names any held draft it would change, and the server only goes back when it is ticked. | The brief: backdating is an explicit decision, enforced on the server. |
| WINZ: clearing the fields no longer removes a subsidy; Remove is separate and confirmed. Success is only shown after the saved row reads back. | The old form could delete by accident and reported success without checking. |
| Saving a child's details never moves them to another family account or creates one. The account is chosen from a list by ID, or created on purpose. | A spelling change could split a family. |
| The profile header keeps an "Edit profile" link on wider screens; on a phone it is under More. | Familiar, and one tap less than More on a desk. |

## Small-balance write-off (p212, 31 Dec 2026)

Status: Built on `main`; migration 0162 not applied.

- **A write-off is its own record, never a payment.** Voiding would cancel the whole charge and "Record payment" would say money arrived that didn't.
- **Limits (Ethan):** up to $20.00, only the whole of what is left on an issued invoice, admin login only, with a reason. The database enforces all of it.
- **Nothing else moves.** The invoice, its lines and its payments are untouched; no credit, refund or email. Undo makes it owed again and keeps the record, marked undone.
- Statements and the family history show it in the payments column, worded "Written off … (not a payment)".
- FamilyBoost statements report fees charged, so a written-off amount is still in the fees figure. Not changed.

## Fees workflow (p210, 31 Dec 2026)

Status: Built (holding folder for branch `claude/fees-workflow`). Not committed, not live.

- **Nothing in the repo until reviewed.** There is no way for Claude to make a branch on Ethan's computer, and `main` deploys. So p210 is delivered as a preview plus a holding folder outside the repo.
- **Reminders are held, never netted.** Any available family credit, a pending bank payment whose one clear suggestion is that family, or a check that fails holds the overdue reminder. The amount overdue is still shown in full beside the credit. The pending-payment check runs with the server's own access and returns only a count per family, so a manager gets the same hold without seeing bank lines.
- **Automatic posting only touches plain drafts.** A draft someone approved or scheduled, or one flagged for review, is left alone. The delivery claim itself now checks the schedule. The one exception is its own unfinished post: a draft the job approved itself (approved by nobody, marked as posted automatically) whose delivery failed is finished on a retry, once.
- **WINZ applied is never more than the fee.** The subsidy on file is saved on the draft line, so lowering a fee by hand lowers what is applied and raising it brings it back. The child's subsidy record is never changed by an edit.
- **A fixed weekly fee is not changed by a closed week.** It is flagged for a person to review and kept out of automatic posting. Whether it should be reduced is Ethan's policy decision. Proposed, not decided.
- **Existing rule kept: credit goes onto an invoice when it is issued** (0105, a database trigger). The brief says credit is never allocated silently, so the review screen now says, per family, that the credit will go onto the invoice. Changing the rule itself needs a migration and Ethan's decision. Proposed, not decided.
- **Issued invoices are never rewritten.** When the fee has changed since, Weekly fees shows a correction review (issued, revised, payment received) and stops when money is on the invoice. Correcting stays the existing manual step (void with a reason, then redraft). A stored link from a correction to its original would need a migration (0162); proposed only.
- **Recalculating an approved or scheduled draft returns it to a plain draft.** It needs approving again; nothing is sent on amounts nobody reviewed.
- **Words:** "Issued" is the stage; whether an email went is separate ("Emailed" / "No email sent"); "Unpaid invoices", "Available family credit" and "To pay now" replace "Outstanding" and "Account balance". URL values (`status=sent`) are unchanged.
- **Each fee setting keeps one home.** The Fee settings page is a map with links and the current centre defaults; it edits nothing.
- **Font:** the app stays on Inter (see I-11); the brief mentions DM Sans, which Earlydesk uses for emails and printouts only.

## Holiday fees (p209, 28 Dec 2026)

- **A pause is a true no-charge period, not a hidden draft run.** It covers whole billing weeks from its first Monday for every child, attending or not, fixed or hourly, including children who start during it. It has no end date: it stays on until someone chooses Resume fees and names the first Monday to charge again. The start and the exclusive resume date are kept for good, so those weeks can never be drafted later (no catch-up). Installing 0160 never starts a pause; reopening the centre never ends one.
- **No fees this week reuses full waivers.** One row per child and week in `child_fee_waivers`, with a family-facing reason kept apart from the older private reason and from the private note. It never duplicates a waiver, overwrites a part waiver, double-discounts a paused week or turns an unknown fee into a zero: those are flagged and left alone. A waiver comes off the fee before WINZ, uses no credit and refunds nothing. A fee waiver is separate from marking a child absent.
- **Drafts are cleared, never deleted.** Clearing voids the draft and records who, when and why; the number and lines stay. Clearing alone doesn't waive a fee, so drafts for weeks that aren't paused need their own tick. Approved, scheduled or failed invoices need a separate Return to draft step first; an invoice being sent, or one whose send didn't finish, is never touched and is reported individually.
- **Issued invoices are never changed automatically.** Sent, paid, part-paid and payment-linked invoices are listed with a proposed correction for a person to act on. Nothing is credited, refunded or reversed by this feature.
- **Guards on the server and again in the database.** Every way of creating, changing, approving, scheduling or issuing an invoice for a paused week is refused in the app and by triggers, so a stale tab, a script or an old schedule can't bill it. A send that had already started may finish. If pauses or waivers can't be read, billing is held and the error is shown; "the 0160 tables aren't there" is the one exception and means the feature isn't installed, so billing is as before.
- **What families see.** Only the family-facing reason (or "Fee waived" when none was recorded). A waived child's line shows the reason and the usual fee beside it; the reason and waived amount are saved with the invoice line. A week with no fees for a whole family makes no invoice, email, payment button or reminder: there is a printable summary instead, and the next invoice can mention the earlier no-fee weeks. Balances and credits are always shown apart from a $0 week.
- **Only an admin login** can pause, resume, waive, withdraw or clear. Managers can read the banner, previews and report.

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

