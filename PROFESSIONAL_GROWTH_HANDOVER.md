# Professional Growth Cycle — handover (p202, all five stages)

**Built:** 22 December 2026, by Claude, for branch `claude/professional-growth`.
**State:** built and tested on fictional data only. Migration 0156 was **applied to the live database on 22 December 2026** with Ethan's approval; the app code isn't deployed yet. No logins, assignments, emails or production records were created or changed.

No personal staff, child or family details are in this file. Ethan and Rochelle are named only because the setup steps are for them.

## 1. What each stage does

| # | Stage | Where | What people can do |
|---|---|---|---|
| 1 | Staff work | Staff → person → More → Professional growth (`?tab=growth` unchanged) | The newest open cycle with its agreed focus; the three most recent entries shared with the viewer; next check-in (or the review date); Goals, Reflections (management notes, unchanged), Professional learning, Qualifications and renewals, Annual review, Previous cycles. **Add work** (right-hand drawer, full screen on phones): Note / File / Link, editable suggested title, date of work (today in NZ, backdating allowed), type of work, optional contribution, optional goal and Te Whāriki strand, who can see it before saving. View all: search, cycle, type and date filters. Open, read, open the file, follow the link; history of corrections; archive and restore. |
| 2 | My growth | My day → My growth (`/my/growth`) | The signed-in staff member's own cycle, focus and next check-in; Add work with "What did you try?", "What did tamariki show you?" and optional "What will you try next?"; drafts save themselves and are private; **Share with [name]** shares just that version; follow-ups; issued statements; previous cycles. A login not linked to a staff member gets no private workspace. |
| 3 | Coaching | `/my/coaching` (Supporting kaiako), `/my/coaching/observe`, `/my/staff-work` | A coach sees only the kaiako assigned to them and only work shared with them, what's awaiting a reply, and upcoming check-ins; filter by room or person. Reply with feedback, add observations (private until shared), plan / move / complete / cancel check-ins with a next step, owner and date. Leads get **Add staff work** with only their assigned staff. No rankings or counts. |
| 4 | Annual review | Staff profile → Annual review (`/staff/[id]/review`), or `/my/review/[staffId]` for a reviewer with a kaiako login | The assigned reviewer selects work shared with them, records participation and a professional judgement (separate, both blank until chosen), te reo me ngā tikanga Māori progress and next steps, support and a review date for unresolved concerns, the human-confirmed certificate type, then **Review and issue** after confirming eligibility and no conflict. Issuing locks a versioned A4 PDF; the teacher gets it in My growth and acknowledges receipt (separately from agreeing) with an optional response. Corrections are new dated versions linked to the earlier one. |
| 5 | Connections | `/my/growth/link`, Add work, Calendar | Link existing work (your own or shared entries, check-ins, first aid bookings where your login can read them, learning stories only while that feature is switched on) with your own note; secure https references (e.g. Storypark); optional suggested strands and Standards, explained, unticked until chosen, rejected ones stay rejected. Calendar shows one review per **open** cycle (closing removes it, reopening restores it) and check-ins only to the two people in them, with no notes. |

## 2. Status (five rows)

| Stage | Verified (fictional data) | Blocked or not checked | Pending activation |
|---|---|---|---|
| 1 Staff work | Browser tests: add note / backdated PDF / https link, double submit saves once, unsafe and oversize files refused, unsaved-changes prompt, second lead offered deliberately, view all filters, corrections history, archive / restore, 360 / 390 px, full-screen drawer on phones | Real Supabase storage upload not exercised (harness stand-in; storage policies tested in Postgres) | Give Ethan work access |
| 2 My growth | Private draft autosave, reopen on another device, invisible to coach / admin / manager / other kaiako through lists and direct links, share one version, ask before sharing edits / withdrawing / adding a reviewer, unassigned staff keep drafting, unlinked login has no workspace | — | Kaiako logins linked to staff records |
| 3 Coaching | Scoped list, filters, feedback thread, follow-up, check-in planned from an entry, observation private until shared, Add staff work picker, revoking access hides work and direct links while replies stay | Notification previews: there are none (no push or email by design) | Rochelle's login and assignments |
| 4 Annual review | Self-review and non-reviewer refused, only shared items selectable, judgement / eligibility / unresolved-concern rules, stale page refused, issue locks a versioned A4 PDF with macrons, teacher acknowledgement and response, correction as version 2 | PDF opened in the harness as a data link, not a real signed Supabase URL | Ethan's reviewer assignment, after confirming eligibility outside Earlydesk |
| 5 Connections | Link existing work with a reference and own note, suggestions explained and remembered, Learning Stories paused source hidden (and shown when on — unit test), closed-cycle review removed from Calendar and restored on reopen, check-ins only for participants, protected deletes, migration-missing guidance | Learning Stories switched on was tested only as a unit test (the feature stays off in production) | Nothing beyond 0156 |

## 3. Database migration 0156 (for Ethan's approval)

`supabase/migrations/0156_professional_growth.sql`. Safe to run more than once. It only **adds**: eleven tables, the private `growth-files` bucket and its policies, functions, and `staff_growth_goals.is_focus`. Existing cycles, goals, reflections and documents are untouched and nothing is copied (no backfill from the reflections field or the Professional Growth Cycle document category).

One behaviour changes: deleting a growth cycle, or a staff member, that has any work, check-in or review is now refused instead of erasing it. The staff profile explains this and suggests closing the cycle.

Checked against the live database (read-only, 22 Dec 2026): no `growth_*` tables, functions, bucket or policies exist yet; there is 1 growth cycle, 0 goals and 0 professional growth documents; the cycle → staff link cascades and the new tables guard it.

**Applied 22 Dec 2026.** Checked afterwards: existing cycle, goals, staff, logins and documents unchanged (same fingerprint); 11 tables, all with row-level security; 21 functions; private bucket; no rights for signed-out access. To check again:

```sql
select count(*) from information_schema.tables where table_schema = 'public' and table_name like 'growth%';   -- 11
select public from storage.buckets where id = 'growth-files';                                                -- false
select count(*) from staff_growth_cycles;                                                                    -- unchanged
```

**Rollback:** `supabase/rollbacks/0156_professional_growth_down.sql` (not a migration). It refuses to run once any assignment, work, check-in, review or file exists, so it can never erase records; tested on a disposable database (apply → refuse → empty → roll back → apply again).

## 4. Access setup for Ethan and Rochelle

Nothing is worked out from a role, a title or a name: each person gets exactly the access an admin gives them, and it can be ended at any time.

**Ethan** (admin login, not linked to a staff record):
1. Settings → Users & access → Professional growth → Login: Ethan.
2. Tick **Add work** and, for the people you formally review, **Reviewer**. Choose those staff members. Confirm your eligibility and any conflicts outside Earlydesk first.
3. You'll add work from each person's profile; their annual review is under Annual review.
4. If you'd like your own My growth, link your login to your staff record. You can never be assigned to your own cycle (no self-review); an ECE professional leader's own cycle uses the separate network process outside Earlydesk.

**Rochelle** (has a staff record, no login yet):
1. Settings → Users & access → add a login for Rochelle as **Kaiako**, linked to her staff record (this keeps the full staff directory, pay, HR and safety checking closed to her).
2. Settings → Users & access → Professional growth → Login: Rochelle → tick **Coach** (and **Add work** if she files plans for others) → choose the kaiako she supports → Give access.
3. She signs in and finds My growth on My day, with Supporting kaiako and Add staff work underneath.

**Each kaiako** who uses My growth needs a Kaiako login linked to their own staff record. Assign each one a coach so they have someone to share with (unassigned staff can still draft).

## 5. Who can see what

- **Draft:** only its author, everywhere (lists, counts, search, direct links, files, exports).
- **Shared:** its author and the people it was shared with — named logins (who must still be assigned to that staff member) and/or "the staff member themselves" (whoever their linked login is). Others read the **shared version**, never the author's working copy.
- **Assigned** (work / coach / mentor / review) never shows anything that wasn't shared.
- **Replies:** one dated thread per entry; nobody can edit or delete anyone's words. Withdrawn people lose access; their replies stay for the others.
- **Reviews:** the assigned reviewer only, until issued; then also the staff member. Issued statements are locked.
- **Check-ins:** the two people in them.
- **Management** (admin / manager) keeps the cycles, goals and reflections as before, and sees work only when it's shared with them.
- Never: pay, HR, safety checking or ERO exports. Audit records actor, action and time only, never text.

## 6. Tests

- Postgres (`pg/sched/test_0156.sh`): **112/112** — assignments, private drafts, sharing and versions, thread, lead work, goal removal, protected deletes, archive, check-ins, reviews (self-review, eligibility, judgement, stale page, locking, correction), revoking, summaries without reflections, storage, signed-out access, audit, rollback.
- Browser (fictional data, fake storage): `pgc/pgc1.js` **80/80** (stages 1–2), `pgc/pgc2.js` **72/72** (stages 3–5 and boundaries).
- Unit (`pgc/unit.ts`): **30/30** — suggestions, link sources with Learning Stories on and off, https and file checks, statement PDF across pages with macrons.
- Regression, type check and production build: see HANDOVER.md.

## 7. Rulings and known gaps

- The staff profile's Next check-in shows the viewer's **own** check-ins, otherwise the review date — another pair's check-in is never shown (participants only).
- The 2026 Standards are listed by their short titles with a link to the Teaching Council's page; the full official wording isn't copied in (ISSUES I-14).
- No separate planning module exists, so a room plan is added as a note, file or secure link. Storypark is a secure reference only.
- Replies can carry an https link, not a file.
- First aid bookings appear as link sources only for logins that can already read them (management). A kaiako links training as professional learning instead.
- Tōmua: a Mentor assignment, mentoring check-ins and the mentor shown on the review; a fuller induction programme record is not built.
- Reminders are quiet, in-app only (My growth shows a check-in today or tomorrow). No email or push.
- Learning Stories stays switched off; its source is built and unit-tested.
