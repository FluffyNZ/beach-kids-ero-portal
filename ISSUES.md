# Earlydesk known issues

Bugs, gaps and risks. Mark the source (Claude, ChatGPT or Ethan) and the date. Move fixed items to "Recently fixed" with the package or commit, and clear that list now and then.

No personal staff, child or family details here: describe the problem, not the person.

## Open

| # | Found | Severity | Issue | Owner |
|---|---|---|---|---|
| I-1 | Claude, 20 Dec 2026 | Medium | Browser test `stage5d` (FamilyBoost quarter-end reminder on Home) fails 1 of 15 in Claude's test harness. Not yet confirmed whether it was already failing before 19 Dec. | Claude |
| I-2 | Claude, 20 Dec 2026 | Low | Type check shows four "implicitly any" warnings in `src/lib/actions/email-compose.ts` and `src/lib/actions/fees.ts` (files not changed recently). The production build is the gate; to be confirmed and tidied. | Unassigned |
| I-3 | Claude, 20 Dec 2026 | Low | Most tests (browser, database, unit) live in Claude's workspace, not the repo. Only four small unit tests are in `tests/`. ChatGPT can't rerun the others. | Proposed: move a portable subset into the repo |
| I-4 | Claude, 20 Dec 2026 | Low | `README.md` is out of date (describes the first ERO-portal build and says it was never built). | Unassigned |
| I-5 | Claude, 20 Dec 2026 | Low | Some browser tests depend on today's date and fail on certain days (`combined.js`). | Claude |
| I-6 | Ethan, 18 Dec 2026 | Content | Live welcome template says "egg-free and nut-free"; Ethan wants nut-free only. A live data change, needs his yes. | Ethan |
| I-7 | Claude, 18 Dec 2026 | Content | Handbook wording missing before it can be published: opening hours, how families get fees information, complaints procedure and ERO contact. **21 Dec: written in the p196 draft from Ethan's details and official sources; waiting for his review.** Our approved complaints procedure (Parent Involvement and Information Procedure, Nov 2024) still gives the old Ministry of Education and ERO phone numbers and should be updated for the 1 September 2026 move to ERO. | Ethan |
| I-8 | Claude, 21 Dec 2026 | Low | A few older controls inside the staff profile are still under 44px tall on a phone: Safety checking panel's "Change" and "Record it", the Payroll details "Add", the Police vet results link in Documents and "Import from Smartly" on Leave. | Claude |
| I-10 | Claude, 21 Dec 2026 | Low | `DESIGN_SYSTEM.md` is referred to in briefs but isn't in the repo. The staff profile redesign's styles were used as the reference for p199. | Ethan / ChatGPT |
| I-11 | Claude, 21 Dec 2026 | Low | The app font is Inter; DM Sans is used only in emails, PDFs and printouts. Designs are drawn in DM Sans. A single app-wide switch is possible later if wanted. | Ethan |
| I-9 | Claude, 21 Dec 2026 | Low | Browser test `feeagree` (6 of 23) fails in the weeks around 28 December: it uses today's date rather than a fixed one, so the Christmas closure changes the fees it expects. Test-only; the app isn't affected. Fix by giving the test a fixed date. The same applies to `ppstage4` (1 of 55): on 21 December a Home item it checks is collapsed below other date-driven items. Unit tests `fees` (8 of 52) and `ecesuggest` (2 of 26) are the same kind: all pass with the date set to 8 December. | Claude |

## Recently fixed

| Fixed | Issue | Where |
|---|---|---|
| 18 Dec 2026 | Staff list counted a protected Police vet result as missing | p175 |


## I-12 Email redesign gaps (p200)

- Inbox opens a conversation on its own page, not beside the list (the brief allowed this "when space allows"; left for later).
- Template version comparison: the personalised welcome already offers "Use updated wording"; quick and design drafts copy a template when started and never change after, but don't yet offer a side-by-side comparison when the shared template changes.
- A business draft keeps typed text only: attachments chosen while writing are added again before sending (the draft says so).
- Delivery: "Sent" means the sending service accepted the email; Earlydesk has no delivery or read confirmations.
- A scheduled welcome's "settling plan sent" note isn't written by the scheduler (it needs a signed-in manager); the email itself is unaffected.
- Uses Inter, not DM Sans (I-11 still open).
