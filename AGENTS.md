# Rules for AI assistants working on Earlydesk

Two assistants work on this repo: **Claude** (primary developer) and **ChatGPT / Codex** (independent review, testing, research, design and data organisation). Ethan owns the project and makes every decision. These rules apply to both.

## Before you start

1. Read `PROJECT.md`, `HANDOVER.md`, `DECISIONS.md` and `ISSUES.md`. Pull the latest `main` first.
2. Check `HANDOVER.md` → Work in progress. If the other assistant owns a task or files there, don't change those files. Review them, comment, or ask Ethan.
3. Add your task to Work in progress (owner, state, files) before you start changing code.

## While you work

4. **Use a separate branch** for anything that changes code: `claude/<topic>` or `codex/<topic>`. Don't push to `main` directly. Ethan merges.
5. **Preserve the other assistant's changes.** Don't revert, reformat or "tidy" code you weren't asked to touch. If you think something of theirs is wrong, record it in `ISSUES.md` or a review comment.
6. Follow every standing rule in `DECISIONS.md`. In short: production is read-only, no emails, no live migrations, nothing in Xero, without Ethan's explicit yes. Test with fictional people.
7. Database changes go in a new numbered file in `supabase/migrations/`. Check the highest number on `main` **and** in `HANDOVER.md` first, so two branches don't use the same number. Never apply a migration yourself unless Ethan has said yes to that migration.
8. No new npm dependencies without approval.

## When you finish

9. Update `HANDOVER.md` (state, files, tests run, migrations, last updated in NZ time), and `ISSUES.md` / `DECISIONS.md` / `ROADMAP.md` if they changed. Keep entries short.
10. Use the status words from `ROADMAP.md` exactly: **Proposed, Approved, Built, Committed, Live, Switched off**. Say what was tested and how. Never call something live or tested when it isn't.
11. For reviews (ChatGPT's main role): write findings to `ISSUES.md` (or the pull request), each with file, what goes wrong and how you checked. Mark them as **proposed** fixes; the owner of the code makes the change unless Ethan says otherwise.

## Never put in these files, commits or logs

Names or details of real staff, children or families; passwords, API keys, tokens, sign-in codes; bank account numbers; payroll, employment agreements, Police vet material or other confidential records; real children's photos. Describe a problem without identifying the person.

## Useful commands

- `npm run type-check`, `npm run build`, `npm run lint`.
- Unit tests in `tests/*.test.cjs`: `node tests/<name>.test.cjs`.
