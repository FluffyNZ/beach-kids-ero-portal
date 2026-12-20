# Earlydesk handover

**Last updated:** Sunday 20 December 2026, evening NZDT, by Claude (p187: staff document details, stage 1).

Update this file at the end of every piece of work. Keep it to the current state; history belongs in git and `EARLYDESK_ROADMAP.md`. No personal staff, child or family details, passwords or confidential records here.

## Where `main` is

- GitHub `main` = commit `b379f63` (p183, p184, p185). Vercel deploys `main`.
- Live database: migrations up to **0150** all applied (0144, 0149, 0150 applied 20 Dec 2026; live functions match the tested copies).
- Built locally, **not yet committed**: p186 (handover update) and p187 (staff document details).
- Next Claude package number: **p188**.

## Work in progress

| Task | Owner | State | Areas and files |
|---|---|---|---|
| Document management, stage 1 (staff profiles): menu, rename, change category, edit details, bulk category change, history | Claude | Built and tested (p187). Waiting for Ethan to push, then approve 0151 | `supabase/migrations/0151_staff_document_details.sql`, `src/lib/documents/*`, `src/lib/actions/staff-document-details.ts`, `src/components/staff/{document-menu,edit-document-modal,required-documents-panel}.tsx`, `src/lib/actions/staff.ts` (download name), `src/lib/data/staff.ts`, `src/lib/types.ts`, `src/lib/supabase/database.types.ts`, `src/app/(portal)/staff/[id]/page.tsx` |
| Document organisation review of live documents | ChatGPT | Not started. Waits until stage 1 is live. Claude must not rename or recategorise live documents | Live data only, through the new screens |

ChatGPT: p183–p185 are on `main` and ready for independent review. Don't change the p187 files until they're on `main`.

## Database migrations not yet applied live

| Migration | What it does | Needs |
|---|---|---|
| `0151_staff_document_details.sql` | Staff documents: a display name and version, a permanent change history, a guard that keeps the stored file and upload date fixed and contracts admin only, all-or-nothing category moves, and which documents other records link to | Ethan's yes. Changes no existing document |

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
