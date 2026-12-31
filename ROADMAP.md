# Earlydesk roadmap

Short, current view. The long history of designs, reasoning and earlier stages is in `EARLYDESK_ROADMAP.md` (kept as an archive, not maintained day to day).

Status words, used in every shared file:

- **Proposed**: an idea or plan. Not approved.
- **Approved**: Ethan has said yes to building it.
- **Built**: code written and tested locally on fictional data. Not in GitHub yet.
- **Committed**: in GitHub `main` (Ethan has pushed it). Vercel deploys `main`, so committed app code is live, but its database migration may not be.
- **Live**: committed **and** any migration it needs is applied to the live database.
- **Switched off**: live code that does nothing until a setting or decision turns it on.

## Now

| Work | State | Next step |
|---|---|---|
| Settling-in plans, stages 1–3 | Live (0146–0148 applied) | — |
| p183: settling visits on My day, sign-in code email, handbook editor, statements due | Live (0144, 0149 applied) | Import sign-in codes; handbook wording, then publish |
| Safety check counts as "on file" without a PDF | Live (p185, 0150) | — |
| Shared AI coordination docs | Committed (p184) | ChatGPT reads them |
| Document management stage 1: staff profiles (menu, rename, change category, details, bulk move, history) | Live (p187, 0151) | ChatGPT's document organisation review |
| Staff directory redesign (p199) | Built for branch `claude/staff-directory-redesign`; no migration | Ethan reviews, then merge and deploy |
| Email redesign (p200): one Email item with Business Inbox inside, five views, protected schedules, scheduled family welcomes, saved business drafts | Built for branch `claude/email-workspace`; migrations 0153–0155 applied live 21 Dec | Ethan reviews previews, then merge and deploy |
| Email → Templates redesign (p201): one consistent, searchable list of the centre's own designed emails and workflows; old generic starters hidden | Built for branch `claude/email-templates`; no migration | Ethan reviews previews, then merge and deploy |
| Professional Growth Cycle (p202): staff work, My growth, coaching, annual review, connections | Built for branch `claude/professional-growth`; migration 0156 applied live 22 Dec | Ethan reviews, merges and deploys, sets up access |
| Internal evaluation (p204): all five stages, lead view, My day card, contribution form, kōrero, actions and impact, whānau voice, outputs and release | Built for branch `claude/internal-evaluation`; migration 0157 applied live 23 Dec | Ethan merges and deploys, then creates and opens the 2026 focus and chooses the lead |
| Fees workflow (p210): billing safeguards, Weekly fees as the starting screen, draft review and issuing, family accounts with To pay now, Week options, Fee settings map | Built for branch `claude/fees-workflow`; files in a holding folder outside the repo; no migration | Ethan reviews the preview and the open decisions, then the files go on the branch |
| Holiday fees (p209): pause weekly fees for the whole centre, No fees this week for chosen children, Clear drafts, waived fees shown on invoices, read-only report | Committed on Ethan's `main` (28 Dec); migration 0160 applied live 28 Dec. Nothing paused yet | Ethan pauses from 21 Dec and clears the drafts in Earlydesk; decide on follow-up 0161 (permissions only) |
| First aid bookings (p198): book one or two staff, personalised emails with Add to calendar, Calendar event | Committed; migration 0152 applied live 21 Dec | Deploy when ready |

## Next (approved or waiting for Ethan's choice)

| Work | State |
|---|---|
| Staff profile redesign stage 1: header, navigation (six sections, phone Sections menu), Overview | Live (p189) | — |
| Staff profile redesign stage 2: Employment details (Role & hours, contact, emergency contact, induction, family emails), Pay & payroll part | Committed (p190, 7bc7a6f) | Done |
| Staff profile redesign stage 3: Documents (search, filters, missing, earlier versions), Safety checking part, Qualifications layout | Committed (main f73e19b) | Done |
| Staff profile redesign stage 4: roster history, usual availability, leave | Committed (main f73e19b) | Done |
| Staff profile redesign stage 5: pay parity, pay (hidden until revealed), payroll, professional growth, notes | Committed (main f73e19b) | Done |
| Staff profile redesign stage 6: phone refinement (44px tap targets) and full regression | Committed (main f73e19b) | Done |
| Staff profile redesign stages 2–6: employment and contacts; qualifications, documents and safety checking; schedule and leave; pay parity, payroll, growth and notes; phone refinement and full regression | Approved in principle, one stage at a time |
| Document management stage 2: Evidence Library and Policies | Proposed |
| Document management stage 3: safety checking and registration file lists, finance receipts (name only; receipts can't be replaced or removed) | Proposed |
| Whānau handbook: email handbook section (welcome and any template), completed handbook draft, print / save as PDF, last updated, facts lists | Built (p196) | Ethan reviews; commit; then the draft is saved to the live handbook (needs his yes) and he publishes |
| Handbook acknowledgement on each child's enrolment (handbook version and date) | Proposed (next stage; see below) | Ethan decides |
| Home line for partly-sent welcome emails | Proposed |
| Statements: cancelled invoices listed, optional note when sending | Built (p195); Ethan to commit |
| Handbook editor: add, remove and reorder sections | Proposed |
| FamilyBoost quarter-end reminder test failure | To investigate (`ISSUES.md`) |
| Family access (whānau app) Stage C | Proposed; plan written, six decisions open |
| Fees from bookings, later steps | See `EARLYDESK_ROADMAP.md` |

### Proposed next stage: handbook acknowledgement

Not built. A record, against each child's enrolment, that a parent or guardian has read the handbook:

- What's kept: the child, the adult, the handbook version they were shown (the published version's id and date), when they acknowledged it, and how (welcome email link, foyer tablet or in person, recorded by a manager). Permanent; never edited, only added to.
- How it could be asked: an "I've read the handbook" button at the end of the public handbook reached from a family's own welcome email link (a one-time, unguessable token per adult; the public page itself stays login-free and keeps no record of who reads it), or a manager ticking it on the child's record after going through it in person.
- A new edition: earlier acknowledgements stay as they were; the child's record shows "acknowledged an earlier version" so management can choose whether to ask again. Nothing is re-sent automatically.
- Privacy: only management sees acknowledgements; nothing about who has read it is ever shown on the public page.
- Decisions for Ethan: whether acknowledgement is required at enrolment or optional; whether a new edition should prompt a new acknowledgement; whether the welcome email should carry the per-family link.

## Later (not to be built yet, by Ethan's instruction)

- The remaining onboarding emails after the welcome email.
- The foyer tablet sign-in system.
- Photo library stages (see `EARLYDESK_ROADMAP.md`, sections 5 and 8).
- Live Stripe card payments (test mode only until Ethan approves).
- Scheduled statements emailed to families.
