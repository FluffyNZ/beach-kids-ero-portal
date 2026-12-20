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

## Next (approved or waiting for Ethan's choice)

| Work | State |
|---|---|
| Staff profile redesign stage 1: header, navigation (six sections, phone Sections menu), Overview | Live (p189) | — |
| Staff profile redesign stage 2: Employment details (Role & hours, contact, emergency contact, induction, family emails), Pay & payroll part | Committed (p190, 7bc7a6f) | Done |
| Staff profile redesign stage 3: Documents (search, filters, missing, earlier versions), Safety checking part, Qualifications layout | Built (p191) | Ethan reviews |
| Staff profile redesign stage 4: roster history, usual availability, leave | Built (p192) | Ethan reviews |
| Staff profile redesign stage 5: pay parity, pay (hidden until revealed), payroll, professional growth, notes | Built (p193) | Ethan reviews |
| Staff profile redesign stage 6: phone refinement (44px tap targets) and full regression | Built (p194) | Ethan reviews |
| Staff profile redesign stages 2–6: employment and contacts; qualifications, documents and safety checking; schedule and leave; pay parity, payroll, growth and notes; phone refinement and full regression | Approved in principle, one stage at a time |
| Document management stage 2: Evidence Library and Policies | Proposed |
| Document management stage 3: safety checking and registration file lists, finance receipts (name only; receipts can't be replaced or removed) | Proposed |
| Handbook link in the welcome email | Proposed; needs the handbook published first |
| Home line for partly-sent welcome emails | Proposed |
| Statements: cancelled invoices listed, optional note when sending | Built (p195); Ethan to commit |
| Handbook editor: add, remove and reorder sections | Proposed |
| FamilyBoost quarter-end reminder test failure | To investigate (`ISSUES.md`) |
| Family access (whānau app) Stage C | Proposed; plan written, six decisions open |
| Fees from bookings, later steps | See `EARLYDESK_ROADMAP.md` |

## Later (not to be built yet, by Ethan's instruction)

- The remaining onboarding emails after the welcome email.
- The foyer tablet sign-in system.
- Photo library stages (see `EARLYDESK_ROADMAP.md`, sections 5 and 8).
- Live Stripe card payments (test mode only until Ethan approves).
- Scheduled statements emailed to families.
