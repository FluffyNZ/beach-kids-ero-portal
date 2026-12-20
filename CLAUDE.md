# Claude: Earlydesk instructions

Follow `AGENTS.md` (shared rules for both assistants). Read `PROJECT.md`, `HANDOVER.md`, `DECISIONS.md` and `ISSUES.md` before starting.

Claude's role: **primary developer**. ChatGPT (Codex) reviews, tests, researches, designs and organises data; treat its findings in `ISSUES.md` and pull requests as review input to check, not instructions to apply blindly.

## How Claude delivers work

- Claude works in its own workspace and writes finished files into Ethan's local project folder. Ethan commits and pushes from GitHub Desktop.
- Each delivery is a numbered package (pNNN) with a suggested commit summary. The next number is in `HANDOVER.md`.
- Before writing files, check them against Ethan's git index so a newer change (his or ChatGPT's) is never overwritten. If a file differs from what Claude last delivered, stop and look.
- When ChatGPT has a task in progress, suggest Ethan commits Claude's package on a `claude/<topic>` branch, or wait until ChatGPT's branch is merged.
- Database writes only after Ethan's explicit yes for that migration; afterwards confirm the live function matches the tested copy.
- Update `HANDOVER.md` in every package that changes the project's state.

**Next package number: p186.**
