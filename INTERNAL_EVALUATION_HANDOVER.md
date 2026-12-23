# Internal evaluation: handover (p204)

**Package:** p204 · **Branch:** `claude/internal-evaluation` · **Migration:** 0157 (applied live 23 December 2026 NZ time, with Ethan's approval) · 22 December 2026, by Claude.

All five stages are built together: Our question, Notice, Make sense, Try a change and Check impact. Tested only with fictional people in the test setup. No live data, accounts, messages or settings were changed. Migration 0157 was applied afterwards with Ethan's approval: live matches the tested version exactly, and no existing table, function or policy changed.

## Where things are

| Who | Where | What they see |
|---|---|---|
| Management (admin, manager) | Centre → **Internal evaluation** (`/internal-evaluation`); on a phone, More → Internal evaluation (p205) | The list of evaluations; each one has Overview, Examples, Team kōrero, Actions & impact, Outputs, **Set up** and **History**. They see reviewed excerpts, findings and summaries, never originals. |
| An evaluation lead (e.g. Rochelle, once chosen) | My day → Our evaluation → **Manage evaluation** (`/my/evaluation/lead`) | The same workspace without Set up and History, plus the originals shared with them while they're a lead. |
| Every kaiako and reliever | My day card **Our evaluation**, and **View progress** (`/my/evaluation`) | The open question, published team decisions, guides shared with them, trials for their room, decisions, and their own examples. |
| Whānau logins, staffroom PIN, signed out, unlinked or inactive logins | — | Nothing. |

## How it works

1. **Our question.** Management creates an evaluation (Use Beach Kids 2026 plan fills an editable starter), sets an optional start date (a six-week rhythm is then suggested), chooses leads by login in Set up, can preview the staff view, and **opens** it. Saving never opens; one focus is open at a time. A new focus under the same theme keeps the earlier one.
2. **Notice.** "Add an example" opens a right-hand drawer (desktop) or the whole screen (phone). Date (today in NZ), room and source default and can be changed. A private draft can be saved and continued on any device; unsaved words never carry over to another login on a shared iPad. "Share with Rochelle" (the real names of the current leads) shares only with the people shown; if the leads change in between, it asks the author to look again. With no lead, examples stay private drafts. Authors can correct (dated, versions kept), add a follow-up, or withdraw. Someone can record a colleague's verbal contribution after reading it back (both are recorded). Whānau conversations have their own fields. Optionally, a separate private draft can be started in My growth.
3. **Make sense.** Leads turn originals into short, de-identified **excerpts**. Prepare kōrero: choose up to two contrasting excerpts, one open question, date, time and length (15 minutes by default), and optionally share the guide (0–4, 4–9 and 9–15 minute prompts). Absent kaiako read it and respond privately. Hui notes, findings with disagreements kept, then management confirms the analysis and publishes a separate team summary.
4. **Try a change.** A trial (or a reasoned decision to keep good practice) with reason, baseline, what to look for, instructions, a verified owner, rooms, dates and a revisit date. Owners and leads add dated notes; owner and date changes are kept as history. Management can **Add to Tasks** (one task per trial, however many times it's pressed or retried).
5. **Check impact.** Earlier and later excerpts side by side; "did we try it" and "what difference, for whom" kept apart; nothing preselected. Management decides **Keep / Adapt / Stop / Gather more evidence** with a reason and an explicit confirmation. Adapt starts a linked trial; Gather more returns to Notice and keeps everything.

**Outputs:** a printable A4 discussion sheet (no names, includes the whakataukī), an editable whānau update (always a draft; nothing is sent), and the ERO summary built from reviewed material: preview A4, approve the exact version, then release to the Evidence Library (an A4 PDF) and/or the Audit Pack. Any edit after approval needs approving again; withdrawing stops future access.

**Calendar:** management sees "Team kōrero: internal evaluation", "Trial review: …" and "Impact review: …" with generic titles; moving a date moves the same item.

## Files

- `supabase/migrations/0157_internal_evaluation.sql`, `supabase/rollbacks/0157_internal_evaluation_down.sql`
- `src/lib/evaluation/{constants,types,outputs,summary-pdf}.ts`, `src/lib/data/evaluation.ts`, `src/lib/actions/evaluation.ts`
- `src/components/evaluation/{parts,ui,contribute,contribution-form,from-rooms,examples,korero,actions-impact,outputs,setup,workspace,print,print-button,my-card}.tsx`
- `src/app/(portal)/internal-evaluation/{page.tsx,[id]/page.tsx,[id]/sheet/page.tsx,[id]/summary/page.tsx}`
- `src/app/(kaiako)/my/evaluation/{page.tsx,lead/page.tsx,lead/sheet/page.tsx,lead/summary/page.tsx}`
- Changed: `src/app/(kaiako)/my/page.tsx` (card), `src/app/(portal)/audit-pack/page.tsx` (section), `src/lib/data/calendar.ts`, `src/lib/constants.ts` (nav), `src/app/globals.css` (scoped DM Sans, A4 print)
- Docs: `HANDOVER.md`, `DECISIONS.md`, `ISSUES.md` (I-15), `ROADMAP.md`, this file

## Migration 0157 and rollback

- Additive only: 16 new `ie_*` tables, row-level security on, **no direct grants**; everything goes through `ie_*` functions that check who is asking on every call. Creates no evaluation, lead or access. Re-runnable.
- Rollback: `supabase/rollbacks/0157_internal_evaluation_down.sql` drops only what 0157 added, and **refuses to run once any evaluation exists**, so nothing anyone wrote is lost by a rollback.
- Before 0157 is applied, the pages say "needs a database update (0157)" and My day shows no card.

## Tests run

- Postgres (`pg/sched/test_0157.sh`): **129/129** — closed tables, draft privacy, audience snapshot and change check, lead revoke and re-grant, new lead inherits nothing, unlinked / inactive / former / whānau logins refused, verbal credit, corrections and versions, excerpts withdrawn with their source, guide visibility, private responses, confirm-then-publish, owner checks, Tasks key, calendar (management only, generic), Adapt / Gather more, approve, release once, edit blocks release, withdraw, complete / archive, rollback refusal and re-apply.
- Browser walkthrough (`tests/ie/walk.js`, fictional data): **179/179** — the full acceptance walkthrough including isolation checks for staff, reliever, lead, admin, unassigned manager, unlinked, inactive and whānau logins; lead revoked mid-session; failed loads; the missing-schema state; widths 320, 390, 768 and 1440 and iPad; keyboard close and focus return; labels; A4 PDFs.
- Type check (only the known `fees.ts` noise), lint (clean on all changed areas; the one existing error in `src/lib/signatures/compose.ts` is unrelated), production build (exit 0), signed-out real-build test and regression suites: see the package message.

## Limitations

See `ISSUES.md` I-15.

## Pending approvals

1. Merge `claude/internal-evaluation` and deploy.
2. Create and open the 2026 focus, choose the lead by login, confirm dates (Ethan, in Earlydesk).
