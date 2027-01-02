# Earlydesk known issues

Bugs, gaps and risks. Mark the source (Claude, ChatGPT or Ethan) and the date. Move fixed items to "Recently fixed" with the package or commit, and clear that list now and then.

No personal staff, child or family details here: describe the problem, not the person.

## Open

| # | Found | Severity | Issue | Owner |
|---|---|---|---|---|
| I-2 | Claude, 20 Dec 2026 | Low | Type check shows four "implicitly any" warnings in `src/lib/actions/email-compose.ts` and `src/lib/actions/fees.ts` (files not changed recently). The production build is the gate; to be confirmed and tidied. | Unassigned |
| I-3 | Claude, 20 Dec 2026 | Low | Most tests (browser, database, unit) live in Claude's workspace, not the repo. Only four small unit tests are in `tests/`. ChatGPT can't rerun the others. | Proposed: move a portable subset into the repo |
| I-4 | Claude, 20 Dec 2026 | Low | `README.md` is out of date (describes the first ERO-portal build and says it was never built). | Unassigned |
| I-5 | Claude, 20 Dec 2026 | Low | Some browser tests depend on today's date and fail on certain days (`combined.js`). | Claude |
| I-6 | Ethan, 18 Dec 2026 | Content | Live welcome template says "egg-free and nut-free"; Ethan wants nut-free only. A live data change, needs his yes. | Ethan |
| I-7 | Claude, 18 Dec 2026 | Content | Handbook wording missing before it can be published: opening hours, how families get fees information, complaints procedure and ERO contact. **21 Dec: written in the p196 draft from Ethan's details and official sources; waiting for his review.** Our approved complaints procedure (Parent Involvement and Information Procedure, Nov 2024) still gives the old Ministry of Education and ERO phone numbers and should be updated for the 1 September 2026 move to ERO. | Ethan |
| I-8 | Claude, 21 Dec 2026 | Low | A few older controls inside the staff profile are still under 44px tall on a phone: Safety checking panel's "Change" and "Record it", the Payroll details "Add", the Police vet results link in Documents and "Import from Smartly" on Leave. | Claude |
| I-10 | Claude, 21 Dec 2026 (corrected 22 Dec) | Low | Correction: `DESIGN_SYSTEM.md` is in the repo on Ethan's computer; the earlier note said it wasn't. The redesigns follow the staff profile and certificate-row styles, which match it. Nothing to do. | — |
| I-11 | Claude, 21 Dec 2026 | Low | The app font is Inter; DM Sans is used only in emails, PDFs and printouts. Designs are drawn in DM Sans. A single app-wide switch is possible later if wanted. | Ethan |
| I-9 | Claude, 21 Dec 2026 | Low | Browser test `feeagree` (6 of 23) fails in the weeks around 28 December: it uses today's date rather than a fixed one, so the Christmas closure changes the fees it expects. Test-only; the app isn't affected. Fix by giving the test a fixed date. The same applies to `ppstage4` (1 of 55): on 21 December a Home item it checks is collapsed below other date-driven items. Unit tests `fees` (8 of 52) and `ecesuggest` (2 of 26) are the same kind: all pass with the date set to 8 December. | Claude |
| I-23 | Claude, 2 Jan 2027 | Low | Anyone holding a staff member's private update link could sign as them (p223). Accepted by Ethan. Links expire, can be cancelled, and signatures say how they were made. Revisit when staff have logins or the app. | Ethan |
| I-24 | Claude, 2 Jan 2027 | Low | The shared pop-up (`components/ui/modal.tsx`) doesn't keep the keyboard inside it or return to the button that opened it. Fixed for the staff update only (`components/staff-update/dialog.tsx`); moving it into the shared one would fix every screen. | Claude |

## Recently fixed

| Fixed | Issue | Where |
|---|---|---|
| 18 Dec 2026 | Staff list counted a protected Police vet result as missing | p175 |


## I-25 FamilyBoost (p224)

- Not tried in real Gmail, Outlook or Apple Mail, on a real phone, or with a real send. Use Send a test first.
- There is no "Given to the family" record for PDF-only statements. They stay in Delivery as "Approved · PDF to give"; Home no longer asks for them to be sent.
- If a new version is approved before the first was ever emailed, the PDF and email still say which number it replaces.
- I-1 (`stage5d`) was the test reading hidden text, not a fault in Home. Fixed in the test.

## I-12 Email redesign gaps (p200)

- Inbox opens a conversation on its own page, not beside the list (the brief allowed this "when space allows"; left for later).
- Template version comparison: the personalised welcome already offers "Use updated wording"; quick and design drafts copy a template when started and never change after, but don't yet offer a side-by-side comparison when the shared template changes.
- A business draft keeps typed text only: attachments chosen while writing are added again before sending (the draft says so).
- Delivery: "Sent" means the sending service accepted the email; Earlydesk has no delivery or read confirmations.
- A scheduled welcome's "settling plan sent" note isn't written by the scheduler (it needs a signed-in manager); the email itself is unaffected.
- Uses Inter, not DM Sans (I-11 still open).

## I-13 Email → Templates (p201)

- Hidden from the Templates list and Compose's Start from, because they are the original stock starters and the live database shows none of them has ever been edited (checked 21 Dec 2026): absence check-in, birthday wishes (text), event reminder, FamilyBoost documents and info, farewell, missing paperwork, new enquiry, payment reminder, room transition, session changes, settling visits (text), starting soon, turning three, welcome (text), WINZ renewal. They stay in the database and still work for reminders, drafts and old links. A starter someone edits later shows in the list again automatically. To bring one back, edit it once, or remove its key from `src/lib/email/stock-templates.ts`.
- The weekly invoice, account statement, overdue reminder and sign-in code rows open the existing pages where those emails are prepared (Invoices, Family accounts, Sign-in codes); no new choosers were needed.
- Rows without their own banner use the lilac Beach Kids logo tile.
- Uses Inter, not DM Sans (I-11).

## I-14 Professional growth (p202)

- The 2026 Standards are listed by short title with a link to the Teaching Council. The full official wording should be added from the Teaching Council's published text once Ethan confirms the source.
- No planning module exists, so room plans are added as a note, file or secure link; Storypark is a secure reference only.
- Replies carry an https link, not a file.
- First aid bookings can be linked only by logins that can already read them (management); kaiako add training as professional learning.
- Tōmua induction: mentor assignment, mentoring check-ins and the mentor on the review. A fuller induction programme record (both voices across the whole programme) isn't built.
- Reminders are in-app only (My growth shows a check-in today or tomorrow).
- Learning Stories stays switched off; its link source is built and unit-tested, not browser-tested switched on.
- Rochelle has no login yet (live data, 22 Dec 2026); Ethan's login isn't linked to a staff record.

## I-15 Internal evaluation (p204)

- Single centre: the tables carry a centre slug for later, but Earlydesk has one centre today, so "another centre" can't be tested beyond the database's per-evaluation checks.
- Possible connections (C102, C105–C107, C110–C113, GMA102–GMA104, GMA110, Regulation 47, ELFI 1.2, 5.1, 7.2) are listed as prompts only. The live ERO checklist has no C102 or GMA104 rows (checked 22 Dec 2026); management should confirm the current official wording and ELFI guidance before any link is made.
- Photos aren't attached to examples; a secure https reference (Storypark, a room plan) is offered instead, so photo consent stays with the original record.
- The PGC copy needs an open growth cycle; without one nothing is added and the example is unaffected.
- Whānau invitations are recorded, not sent. The whānau update is a draft for separate approval; nothing reaches families from here.
- The Evidence Library has no "archived" state, so withdrawing a released summary removes that Evidence Library entry and its PDF (the release record is kept). A copy someone already downloaded can't be recalled.
- Reminders are in-app (My day card shows the next kōrero or follow-up).
- Uses DM Sans inside evaluation content and print only (the Inter shell is unchanged).

## I-16 Holiday fees (p209)

- The pause is centre-wide. There is one centre today; the tables carry no centre column.
- The printable no-fee summary is a page to print or save as PDF from the browser. It isn't emailed and isn't generated as a stored PDF.
- Statement emails don't list no-fee weeks; the statement shown and printed in Earlydesk does.
- The invoice drawer still offers Approve and Send for a draft in a paused week; the server refuses with a plain message. The buttons aren't hidden.
- A family's own automatic payment at their bank isn't stopped by a pause. If one arrives it is matched as family credit in the usual way.
- A full waiver added from the older "Waivers for a week" form on a child's fee settings has no family-facing reason, so families read "Fee waived". Use No fees this week when the reason should be shown.
- `feeagree`, `ecesuggest` and `timeaway` browser tests depend on the calendar week they run in (public holidays); `timeaway` also has three older expectations that no longer match Attendance and Ratios. Not caused by p209.

## I-22 Share roster (p218)

Found by Claude, 2 Jan 2027. p218 is committed and pushed.

- Saved roster names are built (p220); migration 0166 was applied live on 2 Jan 2027.
- The staff order (p221) is saved in one browser, so it doesn't follow someone to another device, and clearing browser data removes it. Sharing it across devices would need a small database change, to discuss with Ethan first.

## I-21 On call (p217)

Found by Claude, 2 Jan 2027. p217 is committed and pushed.

- 0165 was applied live on 2 Jan 2027. On call is live once Vercel has deployed.
- Any pay or allowance for being on call isn't recorded in Earlydesk.

## I-20 One-off staff availability (p216)

Found by Claude, 2 Jan 2027. p216 is committed and pushed.

- 0164 was applied live on 2 Jan 2027. The code is pushed.
- **Kaiako don't see it.** One-off changes are for managers and admins; nothing was added to `/my`.
- **A cover shift outside someone's usual days** opens Arrange cover, not the shift editor, so "Available this day only" isn't there. Use Change this week in Leave & availability.
- **Weekdays only,** like the rest of the roster.
- **Not checked on a real iPhone or iPad,** only Chromium at those sizes with touch. Saving has been tested against local Postgres and a mirror of it in the browser tests, not the live database.

## I-19 Policy reader (p214)

Found by Claude, 1 Jan 2027. p214 is in a holding folder, not on `main`.

- **Phone text is small.** A PDF page is a fixed A4 sheet: across a 390px phone its body text is about 7 to 8px until the reader enlarges it (Aa, or pinch). The design reference shows re-set 17px text; that needs a checked structured copy of each document, which does not exist yet. Proposed next stage: a "reading view" built from each file's own tags, shown only where an automatic word-for-word check against the PDF passes and Ethan has looked at it, with the exact PDF as the fallback. The 3.03 example is a tagged PDF, which makes this plausible; the other 65 files have not been seen.
- **Kaiako cannot open Policies.** The brief speaks of a kaiako reading a policy. Today `/policies`, the tables and the bucket are for admin and manager logins only, and no version is approved, so a kaiako would have nothing to read. Giving kaiako the approved copies is a permissions change (a migration and a page under `/my`) that Ethan has to ask for.
- **All 66 live versions are drafts; none is approved.** Every active policy therefore opens on "Draft awaiting approval". Approving is Ethan's action, one policy at a time.
- **Only 3.03 was checked against a real file.** The other live PDFs were not available to Claude. Files that are not tagged list their pages instead of headings; a scanned file cannot be searched and says so.
- **Not checked on real devices:** iPhone or iPad Safari, and the printer dialog. On a phone or tablet Print opens the original in a new tab to print from there, because those browsers cannot print a PDF held inside a page.
- **A printed label is not read out of the PDF.** "For consultation only" appears on the page itself, not in the sticky bar, which shows Earlydesk's own status.
- `getSignedUrlForPolicy` and the old unused components (`version-row-actions.tsx`, `policy-table.tsx`, `policy-details-form.tsx`, `add-version-*.tsx`, `version-history.tsx`, `policy-search-bar.tsx`) are left in place, unused by the new page.

## I-18 Children, profiles, bookings and fees (p213)

Found by Claude, 31 Dec 2026. p213 is in a holding folder, not on `main`.

- **Not built: "Save for later" for a new enrolment.** A new child is still created as enrolled. It needs a third child status (the database type has only `active` and `left`), and many screens treat "not active" as "left". Plan: add the status, check each reader, then add Save for later / Confirm start. Until then a future start date keeps a child off the roll and fees.
- **One live child has no start date** (counted as started, as before). The profile now flags it under Bookings in "Still to do". Not changed.
- **Add child still links or creates a family account from a typed name** (only at creation). Editing no longer does. Could move to the same pick-by-ID control.
- **Issued-invoice corrections** still use the existing manual route (open the invoice). The absence step links to it and stops; there is no "corrects invoice" link record yet.
- **Tab, week and title syncing in the real browser** relies on Next's router; the test harness can only check each address on load, so Back and Forward should be tried once on the Vercel preview.
- **Older browser suites `timeaway` and `timeaway_dated209`** drove the old Time away panel and are retired; the new absence suites replace them. `titles` has one older failure from p210 ("Payments" title).
- **0163 not applied.** Until it is, "Change regular days" from a later Monday previews but can't save.

## I-17 Fees workflow (p210)

- Tested on fictional data in Claude's workspace only (browser harness with a stand-in database and mocked email, Xero and Stripe). Not tested against the live database, real email delivery, or real phones.
- Only the final state of all four stages was type-checked, built and tested. Committing the stages separately gives a readable history, but the earlier commits on their own were not built.
- The reminder hold reads pending bank lines with the server key. If the key is missing in an environment, every overdue reminder is held (by design).
- The weekly list is a five-column table from 1280px wide with no breakdown open; narrower screens and the open breakdown use stacked rows.
- Family account sections moved behind tabs. Old links to a family account open Overview; billing settings are at `?tab=billing`, history at `?tab=transactions`.
- The preview artifact contains the whole test harness (fictional data for every area), with the date fixed at 19 Jan 2027. It is not the real app and saves only in the viewer's browser.
- `components/finances/fee-review-table.tsx` is unused after p210.
