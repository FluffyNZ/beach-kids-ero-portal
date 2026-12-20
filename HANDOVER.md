# Earlydesk handover

**Last updated:** Sunday 20 December 2026, 1:15 am NZDT, by Claude.

Update this file at the end of every piece of work. Keep it to the current state; history belongs in git and `EARLYDESK_ROADMAP.md`. No personal staff, child or family details, passwords or confidential records here.

## Where `main` is

- GitHub `main` = commit `5062222` (package p182, settling-in Stage 3). Vercel has deployed it.
- Live database: migrations up to **0148** applied, except **0144**.
- Built in Ethan's local folder, **not yet committed**: p183 (47 files). p184 (these docs) and p185 (safety check on file) are being added now.
- Next Claude package number: **p186**.

## Work in progress

| Task | Owner | State | Areas and files |
|---|---|---|---|
| p183 overnight package | Claude | Built, tested, waiting for Ethan to push | Settling visits on My day (`src/lib/data/my.ts`, My day card); sign-in code email (`src/lib/sign-in-codes/code-email.ts`, `src/lib/actions/sign-in-code-email.ts`, `/children/contacts/sign-in-codes/email`); welcome "code on file" (`src/lib/onboarding/welcome.ts`); handbook editor (`src/lib/handbook/*`, `src/lib/actions/handbook.ts`, `/settings/handbook`, `public/handbook-assets/`); statements due (`src/lib/finance/statements-due.ts`, `/finances/statements/due`, `src/lib/data/home-desk.ts`); email labels (`src/lib/email-design/presets.ts`, `src/lib/data/email*.ts`); migrations 0144, 0149 |
| p185 safety check counts as on file | Claude | Built, tested, waiting for Ethan to push | `src/lib/staff-required-documents.ts`, `src/lib/data/safety-checks.ts`, `src/lib/data/staff.ts`, `src/lib/data/staff-directory.ts`, `src/app/(portal)/staff/[id]/page.tsx`, `src/components/staff/required-documents-panel.tsx`, migration 0150 |
| p184 shared coordination docs | Claude | Built, waiting for Ethan to push | Root `*.md` files only |

ChatGPT: no task in progress. Until p183 and p185 are pushed, treat the files listed above as **Claude's, actively changing**; review them only after they appear on `main`.

## Database migrations not yet applied live

| Migration | What it does | Needs |
|---|---|---|
| `0144_public_handbook.sql` | Public handbook tables and the signed-out-only `handbook_public()` reader | Ethan's yes. Nothing is public until a handbook is published |
| `0149_settling_visits_today.sql` | Lets teachers see today's settling visits on My day (read-only, today only) | Ethan's yes |
| `0150_safety_check_on_file.sql` | Tells management which staff have a completed safety check (ids only) | Ethan's yes |

Apply order: push the code first, then the migration. Each page works (falls back) without its migration.

## Recently completed

| Package | What | State |
|---|---|---|
| p182 | Settling visits on Attendance, staffing ratios, booked roll; 0148 | Live |
| p181 | "Uploaded [date]" hidden on document displays | Live |
| p179–p180 | Settling visits on Home and Calendar; updated visit email; 0147 | Live |
| p178 | Settling-in plans; 0146 | Live |
| p177 | Sign-in codes storage and import review; 0145 | Committed, migration applied. **No codes imported yet** |

## Testing done (on fictional data in Claude's workspace)

- p185: new database test 0150 9/9; new browser test `safetyonfile` 19/19; staff documents 21/21, Police vets 32/32, safety 34/34, upload dates 27/27.
- p183: database tests for 0144 (74), 0149 (8); unit tests for settling, welcome, sign-in codes, statements due and middleware; browser suites for settling, welcome, sign-in codes, code email, handbook editor, statements due and the main regression suites; type check and production build clean; signed-out crawl of a real build 119/119 (every private page goes to sign-in).
- Known failures: see `ISSUES.md` (I-1, I-5).
- Not tested: anything on the live site after a push. A read-only live check follows each push.

## Built but switched off or unused

- Morning email: no recipients turned on.
- Statements due: no family set to regular statements.
- Whānau app (Stage B): switched off.
- Stripe: test mode only.
- Public handbook: not published (needs 0144 and the wording in I-7).

## Waiting on Ethan

1. Push p183, p184, p185.
2. Yes or no to applying 0144, 0149 and 0150.
3. Import the sign-in codes on the Sign-in codes page.
4. Welcome template allergy wording (I-6).
5. Handbook wording (I-7).
6. Six decisions in the Family access Stage C plan.

## Next for Claude (once Ethan chooses)

Handbook link in the welcome email; investigate I-1.
