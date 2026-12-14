# Earlydesk roadmap and recommendations

Written 12 December 2026 for Ethan (Beach Kids Waihi). This is the reference for future sessions: read it first, update the **Status** and **Decisions** sections as things are agreed, and don't build a stage until Ethan has approved it. (Dates first written here as the 13th were a day out and have been corrected to the 12th.)

Nothing in the app, the database or the live centre records was changed to produce this. No services were upgraded.

**How to read the evidence.** "Live" means a read-only count from the BeachKidsERO database on 12 December 2026 (no names). "Code" means read in the project. "Research" means published pages, listed at the end. "My view" is judgement, and is marked.

---

## Status

| Stage | What | State |
|---|---|---|
| 0 | Safety net: backups, storage room, permission wording, photo device policy | Recommended. Waiting on Ethan |
| 1 | Home dashboard (management) | **1a built and delivered to the project folder 12 Dec 2026** (design `EARLYDESK_STAGE1_HOME_DESIGN.md`, approved by Ethan; steps `EARLYDESK_STAGE1_HOME_PLAN.md`). Tested on a test copy with made-up data. **Waiting on:** Ethan to commit and push; then a read-only check of the live Home; and Ethan to confirm the calls listed under "As built" in the design, in particular that staffing by time of day is checked across the whole centre |
| 1F | Fees by booking: no weekly confirming, record exceptions only, one approval step (D9) | Agreed in principle. Not designed |
| 1b | Home follow-up: staffing judged across the whole centre with floats, worded "on bookings"; over-two ratios corrected to the Schedule 2 table (one rule in `src/lib/ratios.ts` for Room Ratios, Coverage and Home); search for existing contacts when adding a contact to a child | **Delivered to the project folder 12 Dec 2026.** Regulation 44A first left off, then **turned on** the same evening: Beach Kids holds a mixed-age licence and children are together in one room at the start and end of the day (Ethan, 12 Dec). The switch is `CENTRE_RATIOS` in `src/lib/ratios.ts`. Home also names each short day's time and numbers. Waiting on: commit and push, then a read-only live check |
| AI | AI "Organise" for tasks; Stock and Resources sections; fill in a product from a link, screenshot or pasted page text (Gilmours first) | Proposed 12 Dec 2026 (`EARLYDESK_AI_TASKS_STOCK_PROPOSAL.md`). **Stage A (Tasks Organise + shared AI connection) built and delivered 12 Dec 2026**; waiting on Ethan to run database update 0097 and push. Stages B (Stock & Resources) and C (product from link/screenshot/text) not started; each needs approval |
| INV | Weekly invoicing: tick families on Fees to create drafts together; Invoices tabs (Drafts, Approved, Scheduled, Sent, Failed) with counts and tick boxes; approve, Approve & schedule, Send now, reschedule/cancel, return to draft, retry; test send of the exact email + PDF; PDF attached to every invoice email; scheduled sends work with nobody logged in | **Built and tested on the test copy 12 Dec 2026** (fictional families, fake email service). Needs Ethan to run `0098_invoice_workflow.sql`, then store CRON_SECRET in Supabase Vault and run `0099_invoice_send_scheduler.sql`, then push. Not yet checked live |
| START | Clean financial start in Earlydesk from Mon 23 Nov 2026: $0 opening balances; the weeks of 23 Nov and 30 Nov billed as **identical copies** of the week of 7 Dec; then manual Xero payment matching | **Built 13 Dec 2026** (Fees → Starting balances, `/finances/transition`, and the Fees page for those two weeks). Tested on the test copy only. **Nothing has been applied live.** Waiting on Ethan to: push, run `0100_finance_transition_runs.sql`, review the three-week comparison, decide the enrolment difference, confirm the fees still marked as estimates, then press Create himself |
| INVD | Invoice redesign (Ethan's kit, 13 Dec 2026): new invoice email that adapts to the family's payment state, new one-page PDF with what a FamilyBoost claim needs, a payment page on earlydesk.nz with Copy buttons for bank transfer, "Invoices & payments" in Settings, and card payments by Stripe | **Stage 1 built 13 Dec 2026** (email, PDF, payment page, settings, automatic-payment note). Tested on the test copy only; nothing sent to a family; not yet checked live. Ethan saw the previews and asked for the files on 13 Dec 2026; they are in the project folder. Next: Ethan pushes, runs `0101_billing_settings.sql`, then sends himself a test invoice from the live site before sending to any family. **Stage 2 (Stripe card payments) built and verified live in TEST MODE, 13 Dec 2026.** 0101 and 0102 run; Stripe sandbox connected; webhook working. A test payment on BK-INV-0034 was confirmed by Stripe and recorded as a test only (the invoice and family balance unchanged; confirmation email sent to Ethan). Live card payments stay off until Ethan approves (`STRIPE_LIVE_APPROVED`) |
| 2 | Finish staff logins: Health & Safety and Tasks for kaiako; leave balances | Paused by Ethan; logins themselves are live in the database |
| 3 | Photo Library core: upload, library, tagging, storage overview | Not started |
| 4 | Photos in child profiles, and "can this photo be used for…" checks | Not started |
| 5 | Photos on Home; kaiako home additions | Not started |
| 6 | One media library for email, marketing and learning stories; albums; second copy of files | Not started |
| Later | Portfolios, whānau feed, planning, video | Not started |

## Decisions

| # | Decision | Who | State |
|---|---|---|---|
| D1 | Move Supabase to Pro (backups, storage room) | Ethan | **Done 12 Dec 2026**, by Ethan. Not yet confirmed from the Supabase side: check Database → Backups lists a backup |
| D2 | Which Vercel plan is Earlydesk on? If Hobby, move to Pro | Ethan to check | Open |
| D3 | Photos of children: centre devices only, or personal phones too? | Ethan | **Decided 12 Dec 2026: personal phones are allowed for now.** Build the library so this can be tightened later (for example, centre devices only) |
| D4 | Confirm the wording of each permission against the enrolment form, and add the missing ones | Ethan | **Decided 12 Dec 2026: go ahead with the permissions as recorded; wording can be changed later if needed.** The missing purposes (sharing with other whānau, learning stories, Instagram) still need settling when Stage 4 is designed |
| D5 | Where do invoices come from (Earlydesk or Discover)? | Ethan | Probably Earlydesk: Ethan asked for the full weekly invoicing workflow to be built in Earlydesk (12 Dec 2026). To confirm with Ethan before money goes on Home |
| D6 | Is Earlydesk ever going to record who is actually in the building (a live roll)? | Ethan | Open. Decides whether Home can say "attendance" |
| D7 | Where do leave balances come from? | Ethan | Open from the staff login work |
| D8 | One Earlydesk per centre, or many centres in one? | Ethan | Open. Not needed until a second centre is real |
| D9 | Stop confirming every child's hours each week; bill from bookings | Ethan | **Agreed in principle 12 Dec 2026.** Beach Kids charges booked hours whether or not the child attends. **Charging rule confirmed by Ethan:** no charge for any day the centre is closed (statutory holiday, staff training, emergency closure, Christmas break); on a short day only the hours the centre is open are charged. This is what Earlydesk's fee rules already do (code), so no rule changes. Not yet designed or built |

---

## 1. Where things stand (facts)

- **One login, now three roles.** The database update for staff logins (0095 and 0096) is live. There is still one account, Ethan's (live). Kaiako pages exist at `/my`: today's children, the published roster, own leave.
- **Home today** (code): a Today strip (children booked, staff rostered, rooms operating, needs attention), a Needs attention list, Rooms today, Coming up (14 days: events, birthdays, starts, leavers, leave, public holidays), an emails card, four quick actions and Recent activity.
- **What Needs attention checks** (code): roster entered, room coverage, staff documents and qualifications, emergency drills, hazards, ERO checklist items, tasks, and leave requests (added this week). Thirteen checks; none looks at children's records, families, money or email.
- **Photos today** (live): 45 of 48 enrolled children have a profile photo. There is no photo library. Photos live in separate stores for child profiles, staff, tasks, email pictures, marketing and learning stories, and three of those have their own way of saying which children are in a picture (code).
- **Permissions** (live): eight purposes per child, five of them about images (Facebook, whānau newsletters, centre notices, programme planning, study or training). Every enrolled child shows Yes for all five. **None of the eight has its wording marked as confirmed.** The newsletter editor already blocks a photo of a child without newsletter permission (code).
- **Storage** (live): 0.88 GB of files are stored, almost all staff documents (0.55 GB) and ERO evidence (0.31 GB). The Supabase organisation is on the Free plan (seen in Ethan's screenshot), which allows 1 GB (research). The database itself is small: 23 MB of 500 MB.
- **Not in use** (live): enquiries (0 records), marketing (0 posts), daily hazard checks (none in 30 days), accident records (none in 30 days). The Business Inbox is connected.

---

## 2. Overall recommendations

**1. Do the safety net before anything else (Stage 0).** This is not about photos.

- The Free plan has **no automatic backups** of the database (research). Every child's record, the roster history, fees and ERO evidence index currently have no backup Earlydesk can restore from. Pro adds daily backups kept for 7 days.
- File storage is **88% full**. A few more scanned staff documents and uploads will start failing, with or without a photo library.
- Free projects are paused after a week without activity (research). Unlikely while it's used daily, but it shouldn't be possible for a centre's system.
- If Vercel is on the Hobby plan: Vercel's terms restrict Hobby to personal, non-commercial use (research). Worth checking which plan it is.

**2. Home first, as you asked, and I agree.** It needs no new services, no new tables for its first version, and it fixes the thing you see every day. See section 4.

**3. Home has one job: tell the truth about today.** Its value is that "Nothing needs you" can be trusted. That means fewer cards than your list, not more, and a strict rule for what earns a place (section 4).

**4. Build the Photo Library as the one place pictures live, not as a sixth store.** The email editor, marketing and learning stories should eventually pick from it and share one record of who is in each photo. Otherwise a permission withdrawn in one place won't be respected in another.

**5. The permission check is the product.** Other systems store photos. What Earlydesk can do that they don't make easy is answer "can this photo be used for this purpose?" for every child in it, at the moment of use, and say why not. Design the library around that question from day one, even though publishing features come later.

**6. Kaiako uploading depends on the staff login rollout.** Until staff are actually signing in, the library is a manager's upload tool. That's a fine way to start, but the tagging workload should not land on you alone. Plan Stage 2 before Stage 3 goes to the floor.

**7. Don't design for a second centre yet, but don't block it.** Earlydesk has no concept of more than one centre anywhere (code). Adding a "centre" label to photos alone would be a half-measure that protects nothing. Keep photo files under a per-centre folder so they can be moved later, and treat D8 as its own piece of work.

---

## 3. Where I'd push back on the brief

| Your suggestion | My view |
|---|---|
| **"Today's attendance" on Home** | Earlydesk knows who is *booked*, not who is here. Home should say "expected", as it does now. Showing attendance needs a sign-in roll (D6), which is a product decision, not a dashboard card. |
| **Fourteen things on Home** | Too many to read at 8am. Four areas: Today, Needs you, This week, and (later) Money. Most of your list fits inside those as lines, not cards. |
| **A personalised dashboard** | Don't build drag-and-drop or settings for Home. It's expensive, and most people never touch it. Personalise by role and by relevance instead: management and kaiako get different Homes, and things only appear when they matter. |
| **Recent centre activity** | With one login it's a list of your own actions (10 entries in 30 days, live), currently mislabelled as ERO changes. Remove it now. Bring it back as "Since you were last here" once staff are signing in, when it becomes the most useful thing on the page. |
| **Recently uploaded photos on Home** | Not a gallery: it slows the page and adds noise. One line that appears only when there's something to do ("14 photos need tagging"), plus the birthday shortcut. |
| **Outstanding fees and financial overview** | Only exceptions, and only after D5. Today no invoice has gone out from Earlydesk, so a financial overview would show figures nobody acts on. |
| **Upload directly from a phone** | Decide D3 first. Since 27 February 2026 Australian law has restricted centre staff to service-supplied devices for taking and storing images of children (research). I haven't found an equivalent New Zealand rule, and I'm not giving legal advice, but it shows where expectations are heading. Earlydesk can help either way: a photo taken *inside* Earlydesk's own camera screen needn't be kept on the phone at all (to be tested on real phones). |
| **A simplified Google Photos** | The parts that matter for a centre are: fast upload, who's in it, find by child and date. Albums, favourites and collections are nice and can wait. Start without them. |
| **Keep quality for printing** | Agreed, but don't keep phone originals. A copy 2,560 pixels on the long side prints sharply at A4 and is about a quarter of the size. Keeping originals multiplies storage by roughly four for no visible gain. |
| **Future video** | Park it. One minute of phone video is the size of about a hundred photos. When it comes, give it a length limit and its own budget. |
| **Filters by room and album inside a child's profile** | A timeline by month is enough to start. A child's photos are already a small set. |
| **Selecting photos for a birthday email** | Good use case, with a catch you may not have considered: a group photo emailed to one family shows *other* families' children. That's a different permission from "newsletter". See section 5. |

---

## 4. Home dashboard

*This is the direction only. The layout, wording and each item are for the next discussion, and nothing here is approved.*

**Mock-ups (made-up data, nothing approved):** https://claude.ai/artifact/WES7utxKAmwojv8pTbUEnr shows two management layouts, A "Working desk" (this week's jobs first) and B "Day briefing" (today's rooms first), and the kaiako Home on a phone. It is private to Ethan's Claude account.

**Chosen by Ethan, 12 Dec 2026: layout A, "Working desk".** He also wants upcoming things kept on Home, in particular birthdays for children and for staff, with the email draft for them one click away. Layout A now has a Coming up list for the next 14 days (this week, next week) carrying birthdays, first days, events and closures, with "Prepare birthday email" and "Continue email" beside the relevant lines. That reuses what Home's current Coming up and the email reminders already do (code). Photos join this list once the Photo Library exists (pick photos for a birthday email). Ethan accepted the proposed contents of Needs you without changes. The written design is in `EARLYDESK_STAGE1_HOME_DESIGN.md`.

### What Ethan uses Earlydesk for today (his words, 12 Dec 2026)

"For fees, roster and checking what's due or needed, tasks." He is still building it out and adding information, and staff aren't in it yet. So for now Home is a working desk for a weekly routine more than a morning briefing. That adds a fifth element to the sketch below, which I'd make the centre of the page: **This week's jobs**, showing where each weekly job is up to with one button to carry on (fees for the week, next week's roster, leave requests waiting), and his open tasks listed on Home itself.

### What I meant by "an audit list"

Home's list is built from thirteen checks. Nine are compliance or paperwork (documents expiring, drills due, hazards, ERO items, tasks) and the other four are about staffing (roster, cover, leave). On the live site it showed one item ("Emergency drill due") and "Nothing urgent", on a morning when other pages held seven accident records waiting on a parent signature, $436.02 of fees with no family account, a child starting in a fortnight with no bill payer, and two email drafts. Home was accurate about the audit and silent about the day.

### The rule for what goes on Home

1. **Always visible:** what is true about today. Who is expected in each room, who is working, where the gaps are.
2. **Visible only when it needs you:** a decision or a fix, with one button that takes you to the place to do it. If nothing needs you, Home says so in one line.
3. **Visible when it's coming:** the next seven days, most important first.
4. **Everything else stays on its own page.** No statistics for their own sake.

### Management Home, as a sketch

```
Mōrena, Ethan                                   [ Search children, whānau, staff ]
Monday 14 December

TODAY
  Tainui      9 expected   2 staff   fine all day        1 allergy   Mia's first day
  Pukewa     18 expected   2 staff   1 short 2.30–3pm    3 allergies
  Ohinemuri  16 expected   2 staff   fine all day        Ari turns 4 today
  Away: Sam (covered by Rewi) · Pia (no cover yet)
  Opens 8am, closes 4pm · Daily checks: Tainui done, Pukewa and Ohinemuri not yet

NEEDS YOU (3)
  Pukewa is one staff member short from 2.30 to 3pm today        [Arrange cover]
  2 leave requests are waiting for a decision                    [Review]
  Xaviier starts 28 Dec with no bill payer and allergies unconfirmed  [Open profile]
  Everything else is up to date: documents, drills, hazards, tasks.

THIS WEEK                                       UNREAD EMAIL (2)
  Tue  Roster for next week not approved yet      ...
  Wed  Aroha turns 3: 20 Hours ECE can start
  Thu  Staff hui 3.30pm
  Fri  Centre closes 3.30pm
```

### What I'd add that isn't on your list

- **Search at the top of Home**, for a child, a parent's name, a phone number or a staff member. It was the gap that stood out most in the product review, and Home is where the phone gets answered.
- **Age milestones.** Turning 2 changes which ratio a child counts in; turning 3 can start 20 Hours ECE; turning 5 usually means leaving. Four enrolled children reach one of these in the next 90 days (live). Nobody should have to remember that.
- **The tight moment, not just the total.** The roster already works out staffing at 8am, 8.30am, 2.30pm and 3pm (code). Home should say *when* a room is short, because that's what you act on.
- **"Since you were last here"**, once staff sign in: an accident recorded, a check signed off, a leave request, photos uploaded. This replaces Recent activity.
- **A reason to say nothing is wrong.** A short "everything else is up to date" line that names what was checked. It's what makes an empty list believable.
- **An end-of-day view** (later): the same page after 3pm shifts to what's unfinished today: checks not signed, accident forms not signed by a parent, tomorrow's gaps.
- **A morning email** (later): the same Today and Needs you, sent at 7am. My view: this would do more to make Earlydesk the first thing you look at than any dashboard design.

### What I'd remove or move

- Recent activity (as above).
- The "Rooms operating" figure: it is almost always 3 of 3.
- Quick actions down to the two or three you actually use, or dropped in favour of search.
- Upcoming visits: there is no visit date on an enquiry and no enquiries have been recorded (live). Add it when enquiries are in use.
- Room transitions: Earlydesk only stores a child's current room (code). A planned move needs a small new record. Worth doing, but it's a feature of its own, not a Home card.

### Kaiako Home

It already exists as "My day": their shift, today's children by room with allergy, restriction, diet and sunblock flags. I'd grow it in this order, as each piece becomes available to kaiako: today's daily check for their room, tasks assigned to them, birthdays in their room, and a camera button once the library exists. They should never see money, family accounts or other people's leave, and they don't.

### Things to fix while we're there

- Home only knows three rooms by name: "Tainui", "Ohinemuri" and "Pukewa" are written into the code. The rebuild should read rooms from the database.
- Home loads in stages so the page appears quickly (code). Keep that, and load anything about photos last.

---

## 5. Photo Library

*Direction only. To be designed in detail at Stage 3.*

### The shape

- **One photo, stored once**, with a list of the children in it. A child's profile shows the photos they're tagged in; removing a tag never deletes the photo.
- **Three sizes made on the device before upload**: a small one for grids, a screen-sized one, and the 2,560-pixel copy. Quick-task photos are already resized on the device this way, with a small copy for lists (code). It needs no extra service, and it removes the camera's location data as a side effect.
- **Private storage, short-lived links.** Nothing in the library is ever public. A photo only leaves it through a deliberate "use for…" step.
- **Duplicates caught by fingerprint** at upload, so the same photo sent twice is stored once.
- **Deleting moves to Recently deleted for 30 days.** This matters more than usual: a deleted file can't be recovered from Supabase's backups (section 6).

### Navigation, to start

Photos (all, newest first, grouped by day) · Needs tagging · By child · By room. Later: Albums, Favourites. Recently deleted lives under a menu, not in the main row.

### Uploading

Choose or take photos → pick the room and date once for the batch (date read from the photo when available) → upload runs in the background with progress and retry → "Tag now" or "Later". Tagging later is the default, because a kaiako with children around them has thirty seconds, not five minutes.

### Tagging

- Children shown as faces and names, the batch's room first, search for anyone else.
- Tag several photos at once.
- Each photo ends in one of three states, and this is the important part:
  - **Tagged, and that's everyone** (someone has confirmed it).
  - **No children can be identified** (a painting, hands, backs of heads).
  - **Not finished.** A photo in this state can be viewed in the library but can't be used for anything outside it.

### "Can this photo be used for…?"

One check, used everywhere a photo leaves the library:

- Every tagged child must have a current Yes for that purpose. "Not recorded" counts as No, as it does today.
- Not finished tagging: blocked.
- The answer names who is stopping it ("Mia: no permission for Facebook"), so a kaiako can choose a different photo or crop.
- Checked **at the moment of use**, not when tagging, so a withdrawal takes effect immediately.
- Each use is recorded against the photo ("in the 3 March newsletter"). When a permission is withdrawn, Earlydesk can then list where that child's photos have already been used, so anything still public can be taken down. Emails already sent can't be recalled, and the page should say so.

### What needs settling first (D4)

- The wording of all eight permissions is unconfirmed. Before Earlydesk enforces them on photos, each should be checked against the enrolment form.
- Every enrolled child currently shows Yes for all five image purposes. That may well be right, but a 100% Yes is worth a spot check against a few paper forms.
- Purposes that don't exist yet: learning stories and portfolios; Instagram (or confirm that "Facebook" covers it on the form); **sharing with other whānau** (the group photo in a birthday email or a future newsfeed); internal display on the wall.
- People who aren't enrolled children: staff, siblings, visitors. A simple "includes other people" flag is enough to start.
- Children who leave: how long their photos are kept, and what happens to group photos they're in. This is a policy for Beach Kids to set; Earlydesk should then apply it.

### In a child's profile

A Photos tab: timeline by month, full-screen view, and a "Use for…" action that runs the check above. A strip of the latest few on the overview. The birthday case then works as: open the profile → Photos → pick → "Use in birthday email" → the email editor opens with them placed, having checked every child in each one.

### Who can do what (my proposal)

Kaiako: upload, tag, view all rooms (matching what they can already see). Delete only their own uploads, and only for a short time. No bulk download. Management: everything, including Recently deleted and storage. Every download and "use for" is logged.

---

## 6. Storage and infrastructure

### Recommended approach

- Stay on Supabase for files: private bucket, the three sizes made in the browser, short-lived links fetched in batches for a grid.
- **Don't use Supabase's image resizing service.** It's charged per source image (research) and the browser can do the job for free.
- **Don't use Vercel's image optimiser for library photos** either; serve the stored sizes directly.
- Upgrade to Supabase Pro (D1) before the library holds anything you'd miss.
- **Second copy of the files.** Supabase's database backups do not include stored files, and a deleted file can't be restored from them (research). So: Recently deleted in the app (Stage 3), and a scheduled copy of new files to a second storage provider (Stage 6, a few dollars a month at these sizes).
- A **Storage** panel in Settings: used, remaining, by area (photos, staff documents, evidence), and how fast it's growing.

### How much storage

Assumptions: the centre is open 240 days a year (48 weeks). Each photo stores about **1.1 MB** in total: 0.9 MB for the 2,560-pixel copy, 0.18 MB for the screen size, 0.02 MB for the grid size. Real photos vary; busy outdoor scenes are larger.

| Photos a day | After 1 year | After 3 years | After 5 years |
|---|---|---|---|
| 20 | 4,800 photos · 5 GB | 14,400 · 16 GB | 24,000 · 26 GB |
| 50 | 12,000 · 13 GB | 36,000 · 39 GB | 60,000 · 65 GB |
| 100 | 24,000 · 26 GB | 72,000 · 77 GB | 120,000 · 129 GB |

If phone originals were kept as well (about 4.2 MB a photo), every figure is roughly four times larger: 100 a day reaches about 490 GB in five years.

### What it costs

Prices in US dollars, from Supabase's pricing page in December 2026; they can change.

- **Supabase Pro: $25 a month.** Includes 100 GB of files, 250 GB of downloads a month, daily database backups for 7 days, and no pausing.
- Files beyond 100 GB: about $0.021 per GB per month.
- Every row in the table above fits inside $25 a month except 100 a day at five years, which comes to about **$25.63**.
- Keeping originals instead: 100 a day at five years is about $33 a month.
- Downloads: browsing grids uses small files. My estimate is a few GB a month for a whole team, far inside the 250 GB allowance.
- **Vercel:** if it's on Hobby, Pro is $20 a month.
- Second copy of files: a few dollars a month at most at these sizes.

So the realistic running cost with the library is about **US$25 to $50 a month in total**, and the number of photos barely moves it. Video would.

---

## 7. Things that may have been overlooked

1. **There is no database backup today** (section 2). This is the most important line in this document.
2. **Three separate records of "who is in this picture"** already exist (email editor, marketing, learning stories). The library should replace them over time, not become a fourth.
3. **Group photos sent to one family** need their own permission.
4. **Withdrawing permission** needs a trail of where photos were used.
5. **Leavers' photos** need a retention rule.
6. **Location data in phone photos** should never be stored. The resize step removes it; this should be tested, not assumed.
7. **Search** is still missing everywhere.
8. **Age milestones** affect ratios and funding and aren't surfaced.
9. **Planned room moves** have nowhere to be recorded.
10. **The tagging workload.** At 50 photos a day, untagged photos pile up within a week unless tagging is quick and shared. The "Needs tagging" count on Home is there to keep it honest.
11. **Enquiries, marketing and daily checks aren't being used.** Home shouldn't give space to features nobody is using yet; it should earn its space from what happens daily.

---

## 8. Order of development

Each stage is discussed and approved before it's built. Each is tested with made-up children and staff before anything reaches the live centre.

**Stage 0. Safety net.** *Decisions and settings, no building.* D1 Supabase Pro. D2 check the Vercel plan. D3 photo device policy. D4 permission wording. None of these stops Home being designed.

**Stage 1. Home, management.** Uses information Earlydesk already holds; no database change expected for the first version.
- 1a. Today by room with the tight moment and who's away; Needs you rebuilt to look across children, families, email and health and safety as well as compliance; This week with milestones; search; remove Recent activity; rooms read from the database.
- 1b. "Since you were last here" and the end-of-day view, once staff are signing in.
- Later, if wanted: the morning email.

**Stage 1F. Fees by booking (D9).** A change to the weekly fees routine, not to Home, but Home's "This week's jobs" depends on it. Bookings are the bill by default (closures, start dates and booking changes already feed in); only exceptions are recorded; one "approve this week" step before anything is invoiced. Must not change any invoice already issued. Caution recorded with Ethan: this is separate from the attendance record the Ministry expects, and bookings have to be kept right.

**Stage 2. Finish staff logins.** Health & Safety and Tasks for kaiako, leave balances (D7), and the first real kaiako logins in use. Paused by Ethan; it needs to be in use before Stage 3 reaches the floor.

**Stage 3. Photo Library core.** Private storage, upload with the three sizes, the library grid, tagging with the three states, Needs tagging, Recently deleted, and the Storage panel in Settings. Needs D1 and D3.

**Stage 4. Photos in child profiles, and the permission check.** The Photos tab, "Use for…", the birthday email path through the existing email editor, and the record of where a photo was used. Needs D4.

**Stage 5. Photos on Home, and the kaiako Home additions.** The one-line "needs tagging", the birthday shortcut, the camera button on My day.

**Stage 6. One library for everything.** The email editor, marketing and learning stories pick from the library; albums and favourites; the scheduled second copy of files; the leavers' retention rule applied.

**Later, in the order I'd take them:** end-of-year and leaving portfolios (a child's photos gathered into something to hand over) → planning and curriculum → whānau newsfeed (parent logins: the biggest step, and a new privacy surface) → video. Learning Stories stay hidden until there is a way for whānau to see them.

**Running alongside, each a decision rather than a build:** D5 invoices, D6 a live roll, D8 more than one centre.

---

## 9. What was checked, and what wasn't

- Home, the photo stores, the permission check and the roster calculations were read in the code on 12 December 2026.
- Live figures are read-only counts from that day.
- Plan limits and prices were read from the published pages below, not from the Beach Kids billing pages. I could not see which Vercel plan is in use.
- I did not find a New Zealand rule on personal devices and photos of children. That is not the same as there being none. Beach Kids' own policy and the Ministry's current licensing criteria should be checked before D3 is decided.
- The storage figures are estimates built on the stated assumptions. They should be replaced with real averages after the first month of use.
- Nothing here is legal advice.

### Sources

- Supabase pricing: https://supabase.com/pricing
- Supabase billing and plan quotas: https://supabase.com/docs/guides/platform/billing-on-supabase
- Supabase backups (files are not included): https://supabase.com/docs/guides/platform/backups
- Vercel Hobby plan and fair use: https://vercel.com/docs/plans/hobby and https://vercel.com/docs/limits/fair-use-guidelines
- Vercel pricing: https://vercel.com/pricing
- ACECQA, safe use of devices in education and care services (Australia): https://www.acecqa.gov.au/national-model-code-images-ecec
- NZ Privacy Commissioner, photography and filming of children and young people: https://www.privacy.org.nz/resources-and-learning/a-z-topics/children-and-young-people-photography-and-filming-guidance/
- Storypark on group stories and permissions: https://www.storypark.com/cybersafety
- Earlier documents in this folder: `EARLYDESK_PRODUCT_REVIEW.md`, `EARLYDESK_OVERNIGHT_AUDIT.md`

## Weekly invoicing (built 12 Dec 2026)

How it works now:

- **Drafts** come from the weekly automatic run (unchanged) or from Fees: tick family accounts (or Tick all), check the summary (families, billing period, total, accounts needing attention), Create drafts. A family that already has an invoice for the week is skipped; the database also refuses a second one.
- **Approve** a draft (one or many). Drafts on hold (a fee to check) or with no email can't be approved. Editing an approved draft (due date, note, a child's fee) sends it back to Draft; the database enforces this too (0098).
- **Send now** or **Schedule** (NZ date and time) approved invoices; **Approve & schedule** does both for a batch. Scheduled invoices can be rescheduled, unscheduled (still approved) or returned to draft until they're sent.
- **Sending** claims each invoice first, so it's emailed once even with double clicks, two tabs or the scheduler running at the same time. Each email carries a key so the email service ignores a repeat. If the email service refuses it, the invoice goes to **Failed** with the reason and stays unowed; Retry sends it once.
- **Scheduled sends** are done by Supabase (pg_cron + pg_net, migration 0099) calling `/api/cron/send-scheduled-invoices` every 5 minutes when something is due, with CRON_SECRET read from Supabase Vault. Not Vercel Cron (Hobby runs once a day) and not Resend scheduling (it can't schedule emails with attachments).
- **Test send**: the exact email and PDF to an authorised test address (your Earlydesk email first, plus EMAIL_TEST_ADDRESSES); subject starts "[Test]". Nothing about the invoice, balances, statements or history changes. The old test send, which marked the invoice sent, is gone.
- **Money owed**: only sent invoices count (unchanged). Draft, approved, scheduled and failed invoices never appear on statements or balances. Payment status (Unpaid, Overdue, Paid) is shown separately from delivery.
- **PDF**: written by Earlydesk itself (no new package), Helvetica with te reo Māori macrons. Preview email / Preview PDF on each invoice.

Files: `src/lib/invoices/` (workflow rules, PDF, delivery), `src/lib/actions/invoice-workflow.ts`, `src/lib/cron/send-scheduled-invoices.ts`, `src/lib/nz-time.ts`, `src/components/finances/invoice-workflow-ui.tsx`; migrations 0098 and 0099.

Possible next steps (not started): show the scheduler's last run in Settings; a reminder when a week's drafts haven't been approved by a set time; send statements on a schedule the same way.

## Starting balances: a clean financial start from 23 November 2026

Asked for by Ethan, 13 Dec 2026. Earlydesk becomes the childcare management system; its first financial day is **Monday 23 November 2026**. This is an Earlydesk change only: nothing in Xero is changed.

### What the live database held on 13 Dec 2026 (read-only check)

- Invoices: 3 void (week of 5 Oct) and 1 draft (week of 7 Dec). **No invoice has ever been sent**, so no family owes anything in Earlydesk today and there is nothing historical to remove.
- Payments: none approved, none matched, no family credits. 189 incoming bank lines from Xero are loaded (11 Sep to 9 Dec), all waiting; 2 marked "not fees".
- Fee arrangements were recorded 10 to 12 Dec, almost all taking effect from 7 Dec. That is why the two earlier weeks are charged from the week of 7 Dec's arrangements and not from what was on file for those weeks.
- The week of 7 Dec has confirmed hours for every child; for 4 children they differ from the booking.
- One closure in the period: Friday 4 Dec, closed from 12pm (Children's Christmas Party).

### Step 1: the preview (built)

`/finances/transition` (Fees → Starting balances), management logins only. Worked out live each time it's opened, by the same fee calculation as Fees and invoices. For each family and the whole centre: owing now, historical amounts to remove, opening balance ($0), the charge for each of the two weeks, payments and credits already recorded, the proposed balance, and the week of 7 Dec (not yet owed). "Needs your attention" lists every exception. Opening the page writes nothing; the only thing on it that changes anything is the approve-and-create step at the bottom (step 2).

It shows the three weeks side by side (family accounts, families pay, WINZ, total fees, and whether they're identical), then each family's three weeks with every child's breakdown.

Files: `src/lib/finance-transition.ts` (rules), `src/lib/data/finance-transition.ts` (read-only loader), `src/app/(portal)/finances/transition/page.tsx`.

### The rule (Ethan, 13 Dec 2026, second instruction — replaces his earlier answers 1 to 5)

The Fees page for the week of 7 Dec 2026 is the **master reference**. The weeks of 23–27 Nov and 30 Nov–4 Dec are **identical copies** of it: booked days and hours, confirmed 20 Hours ECE allocations (days and hours), rates and session fees, WINZ, discounts and special arrangements, free sessions, total fees and what each family pays. Going back through the three weeks on Fees shows the same figures and breakdowns; only the billing dates differ.

How it's done: `src/lib/fee-week-copies.ts` names the two weeks and the reference week. When Fees (or an invoice) asks for one of the two weeks, the fee calculation is run for the reference week. **Nothing is stored to do this**: no attendance record, fee arrangement, booking or 20 Hours ECE attestation is written or backdated, no funding claim is touched, and every other week (all current and future ones) is worked out as before. Each copied week on Fees carries a note saying so.

Still in force from the earlier answers: fees marked "estimate" are **confirmed first** (no historical invoice until then); historical invoices are **issued the day they're created, due 7 days later, not emailed**.

What was actually different in those weeks is **listed for review, not applied** (Starting balances → "For your review"):

- **Enrolment** (a child who hadn't started in a copied week) and **20 Hours ECE eligibility** (a child who turned 3 during the period): shown as a copy, but that family's week is **not invoiced until Ethan decides**. On 13 Dec: one child started on Tue 1 Dec, so their week of 23 Nov waits; no child turned 3 in the period.
- **Closures**: Fri 4 Dec closed from 12pm. As a copy the afternoon is charged; the page says what leaving it out would come to. (Earlier answer 1 was not to charge it; the identical-copy instruction is the later one. Ethan to confirm.)
- Bookings or a dated fee arrangement on file that differ; the reference week's confirmed hours where they differ from the booking (4 children); a child who started part-way through a week.

### Why the Fees totals didn't add up (found 13 Dec 2026)

Fees showed Families pay $1,542.03 + WINZ $1,464.77 = $3,006.80, but Total fees $2,580.86: $425.94 apart. Cause: the WINZ figure was the full weekly subsidy on each child's record, even where the subsidy is bigger than the child's fee, while "families pay" stops at $0. Sixteen children have WINZ; for some the subsidy on file is more than the fee (at least three on fixed weekly fees, $241.02 between them). No family was over- or under-charged by this; only the WINZ total was overstated.

Fixed: WINZ counted against a fee is never more than the fee (`winzApplied` in `src/lib/data/fees.ts`), so **Total fees = Families pay + WINZ subsidies** on Fees, invoices and Starting balances. The extra on file is shown separately ("$X on file — more than the fee") for Ethan to check: either the fee or the subsidy amount on those children's records is likely out of date. What families pay did not change.

### Step 2: applying it (built 13 Dec 2026; only Ethan runs it, from the page)

- **Needs migration 0100** (`finance_transition_runs` table and `invoices.transition_run_id`). Until it's run the page is a preview only.
- **Approval is on the page:** tick "I've reviewed the figures", press Create, confirm. The page's figures carry a fingerprint; the server works everything out again and refuses if anything differs from what was shown.
- **Backup first.** Each run is recorded before anything changes: who, when, every invoice it will create (family, week, amount), and a full copy of any invoice it sets aside. Also confirm a Supabase backup exists for the day (Database → Backups).
- **Set aside history.** An unpaid or draft invoice from a week before 23 Nov is voided (kept in the list, no longer owed), never deleted. One with payments matched to it is left alone and listed. Credits are never changed. (On 13 Dec there were none of either.)
- **Create the two weeks.** One invoice per family per week, all in one step (all or none), issued and owed but **not emailed** (`sent_to_email` empty; shown as "Issued, not emailed"). A family already invoiced for a week is skipped and the database refuses a second invoice anyway. Families with no fee to pay get no invoice. Children with no family account aren't invoiced.
- **Several runs are fine.** Each run creates whatever is ready and not yet invoiced, so a family week waiting on a confirmed fee or on Ethan's decision is picked up by a later run.
- **Undo.** "Undo" on a run voids the invoices it created and restores what it set aside. It's refused while a payment is matched to one of them (reverse the match first). Nothing is hard-deleted.
- **No emails, no Xero.** Nothing here sends an invoice or statement or writes to Xero. A family's first emailed invoice still gets the full first-invoice wording, because invoices that were never emailed don't count as a previous invoice.

### Step 3: Xero payments from 23 Nov (after step 2)

Manual only, in Fees → Match payments: Ethan approves each match; nothing is matched or approved automatically. Earlydesk's own record of each bank line (its Xero id and a fingerprint) stops a payment being approved twice. **Match payments now lists only bank lines dated 23 Nov 2026 or later** (built 13 Dec); earlier lines stay stored but aren't offered. Load newer lines from Xero first (the last load covers up to 9 Dec).

**WINZ payments (built 13 Dec 2026).** Work and Income pays the childcare subsidy into the same bank account (38 lines, about $17,900, in the data loaded on 13 Dec; 8 of them since 23 Nov). In Match payments each waiting line now has a **WINZ payment** button, ticked lines can be recorded together, and a hint offers to tick the lines that read like Work and Income (it never marks them itself). A WINZ payment is stored against WINZ, not a family: it leaves the queue, appears under the **WINZ payments** view with the total received beside the WINZ taken off invoices issued so far, and never changes a family's balance (each invoice already takes the subsidy off what the family pays). It can be restored to the queue. No database change was needed: it's saved through the existing "not fees" record with the reason "WINZ subsidy payment" (`WINZ_REASON` in `src/lib/fees/matching.ts`). Not built: splitting a WINZ payment across the children it covers.

### Step 4: the week of 7 Dec

Already supported: Fees → tick families → Create drafts → review → Send test → Approve & schedule. The preview shows which families already have a draft for that week so nothing is duplicated. Scheduled sending needs migration 0099 (not run yet as of 13 Dec).

## Invoice redesign and card payments (13 Dec 2026)

Ethan's brief: redesign the weekly invoice email and PDF from his kit (`Earlydesk-Invoice-Kit.zip` and `Beach-Kids-Invoice-Design.pdf`), add card payments with Stripe, a bank-transfer page with Copy buttons, emails that fit what the family has already paid, and a PDF with what FamilyBoost needs. His limits: keep every financial record, fee calculation, balance and the invoicing schedule as they are; recalculate nothing historical; send nothing to parents, switch on no live card payments and deploy nothing until he has reviewed it.

### Stage 1: built (test copy only)

- **Email** (`src/lib/email/weekly-invoice-email.ts`): the kit's design (colour bar, logo, serif heading, sand panel with the coast illustration, Earlydesk mark), built for phones and desktop. One renderer for preview, test send, single, bulk and scheduled sends, so they can't differ. Subject: `Beach Kids Waihi | Weekly invoice | <billing week>`. It picks one of seven versions from the family's account at the moment it is sent: amount due, part paid (shows what's been applied and what's left), overdue, automatic payment, payment pending (used by card payments later), account in credit, paid in full. Paid, credit and pending versions don't ask for money or show bank details.
- **PDF** (`src/lib/invoices/pdf.ts`, images in `pdf-assets.ts`): the kit's one-page layout, still written by Earlydesk itself with no new package. For FamilyBoost it carries what Inland Revenue lists for provider invoices: centre name, service address, ECE licence number, GST number (if registered), the caregiver's full name, each child's full name, date issued, the start and end of the period, an invoice number, and "Total net fees for this period" after WINZ and discounts. It also shows payments and credits applied and what's left.
- **Fee breakdown per child** (new invoices only): hours booked, free 20 Hours ECE hours, charged hours and rate, sibling and other discounts, printed under the child's name. Saved with the invoice line when the invoice is made (`invoice_line_items.fee_detail`, 0101). Invoices made before 0101 have none and print as they always did: nothing old is recalculated. If a fee is changed by hand the breakdown is dropped from the PDF, so it can't disagree with the amount.
- **Payment page** (`/pay/<link>`, `src/app/pay/[token]/page.tsx`): opened from "Copy details online" in the email, no login. Shows the invoice number, billing week, what's left to pay right now and four Copy buttons (account name, account number, reference, amount), each confirming "Copied". No child or family names. The link is signed and can't be guessed or changed to another invoice; it stops working after 120 days, and all links can be cancelled by setting a new `PAY_LINK_SECRET` in Vercel. Paid, cancelled and not-yet-issued invoices show a plain message and no bank details. Opening the page changes nothing.
- **Settings → Invoices & payments** (`billing_settings`, 0101): centre name, service address, ECE licence number, GST, contact email and phone, bank account name and number, and a card payments switch that does nothing yet. Managers can see them; only an admin login can change them (checked by the page, the server and the database), because they include the bank account families pay into. Until 0101 is run the invoices use the existing bank details and leave out licence and GST numbers.
- **"Pays by automatic payment"** on a family's account: a note only. Their invoice email says "if your automatic payment covers this, you're all sorted". It never marks anything paid.
- Replies to invoice emails go to the contact email in Settings (info@beachkids.co.nz until changed).

Not changed: fee calculations, invoice totals, balances, statements, the weekly schedule, Xero, payment matching, who can approve or send.

### For Ethan to check or decide

1. **ECE licence number and GST number: answered 13 Dec 2026.** Licence 47270, GST 117-557-081 (Ethan). They are now the defaults in `src/lib/invoices/billing-settings.ts`, so invoices carry them straight away, and Settings starts with them filled in.
2. **Bank account: confirmed by Ethan 13 Dec 2026** (the account already in Earlydesk, name "Beach Kids Waihi"). Unchanged.
3. **The caregiver's name** on the PDF is the family account name. Ethan confirmed accounts should carry the caregiver's full name. Read-only check of the live database, 13 Dec 2026: all 38 family accounts with an active child have a first and last name; none is a single word or a shared "family" name. Whether each matches the parent's myIR name can't be checked from here.
4. **Quarters**: Inland Revenue says an invoice should sit inside one FamilyBoost quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec). A Monday-to-Friday week can cross a quarter end (the week of 28 Dec 2026 does, if the centre is open then). The schedule hasn't been changed; decide whether those weeks need splitting or a quarterly statement instead. **Open.**
5. A **quarterly FamilyBoost statement** per family is not built. It would save parents uploading up to 13 weekly invoices. **Open.**

### Stage 2: card payments with Stripe (built 13 Dec 2026, test mode)

What was found first: Earlydesk only reads the Xero bank feed (nothing is written to Xero) and issues its own invoices. So card payments run from Earlydesk through Stripe's own hosted payment page, not Xero's "pay now" button, which would need every invoice created a second time in Xero.

Ethan's decision (13 Dec 2026): **the card fee is paid by the parent.** Bank transfer stays free.

How it works:
- **Pay by card** is a button on the family's payment page (`/pay/<link>`). Pressing it checks what's still owed, then opens Stripe's page for that amount plus the card fee. Card details never touch Earlydesk. Visa, Mastercard, Apple Pay and Google Pay come with Stripe's page. Opening the page or the email starts nothing.
- **The card fee** is shown as its own line before paying: `total = (invoice + $0.30) / (1 − 2.65%)`, rounded down so a family is never charged more than the payment costs (on $75.00: $2.34, total $77.34). The rate is in Settings. It is not a childcare fee: it never enters invoice totals, family balances or FamilyBoost figures, and is recorded beside the payment (`card_payments.surcharge`), with Stripe's actual fee (`stripe_fee`) once Stripe reports it. Overseas cards cost the centre more than the fee collected.
- **Only Stripe's signed message records a payment** (`/api/stripe/webhook`): the signature is checked against the exact bytes received, messages over five minutes old are refused, and each message and each payment is acted on once. The browser's "thank you" return never marks anything paid; the family sees "we're confirming your payment" until Stripe confirms.
- **In the ledger** a card payment is one `fee_payment_approvals` row (kind `card`) with its `fee_payment_allocations`, exactly like a matched bank payment, so balances, statements, the payment page and invoice emails all see it. Written only by `record_card_payment()`, which only the server can run.
- **One payment page per invoice at a time.** Pressing twice gives the same page. If the balance changes (a bank payment is matched meanwhile) the old page is closed at Stripe and a new one opened for what's left. If a card payment lands on an invoice that was paid another way in the meantime, the money is kept as family credit and flagged in Settings.
- **Confirmation email** ("Payment received") to the family once, with the invoice amount, the card fee and the total.
- **Refunds are made in Stripe.** A full refund takes the payment back off the invoice (owed again; history kept). A part refund or a dispute is flagged for a person; Earlydesk doesn't guess the balance. A card payment can't be "reversed" from Match payments.
- **Family account and invoice history** label these as card payments.

Three safety switches:
1. **Test mode** (a key starting `sk_test_`): only a signed-in **admin** sees the card option, on a payment page. Families never do, and no invoice email shows a card button. A test payment is recorded in `card_payments` only: it never touches an invoice or a balance, and its confirmation email goes only to the admin who ran it, marked [Test].
2. **A live key is ignored** unless `STRIPE_LIVE_APPROVED=yes` is also set in Vercel.
3. **The switch in Settings** ("Offer credit and debit card payments on invoices") must be on before families are offered it, even with live keys.

Files: `src/lib/card-payments.ts` (starting a payment, acting on Stripe's messages, the confirmation email), `src/lib/stripe/` (connection rules, the Stripe calls, signature check; no package added), `src/lib/invoices/card-fee.ts`, `src/app/pay/[token]/card/route.ts`, `src/app/api/stripe/webhook/route.ts`, `src/lib/email/card-receipt-email.ts`, `src/lib/data/card-payments.ts`, `src/components/settings/card-payments-list.tsx`, migration `0102_card_payments.sql`.

**What Ethan does to try it (test mode, no real money):**
1. Push the code. Run `0102_card_payments.sql` in Supabase (after 0101).
2. In Stripe (test mode / sandbox): Developers → API keys → copy the secret key (`sk_test_…`). In Vercel add it as `STRIPE_SECRET_KEY`.
3. In Stripe: Developers → Webhooks → add an endpoint `https://www.earlydesk.nz/api/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.succeeded`, `charge.updated`, `charge.refunded`, `charge.dispute.created`. Copy its signing secret (`whsec_…`) into Vercel as `STRIPE_WEBHOOK_SECRET`. Redeploy.
4. Settings → Invoices & payments should say "Connected to Stripe in TEST MODE".
5. Signed in as admin, open a sent invoice's payment link (send yourself a test invoice and use "Copy details online"), press Pay by card, and pay with Stripe's test card 4242 4242 4242 4242, any future expiry, any CVC. Expect: back on the page "Test payment received", a [Test] confirmation email to you, and the payment listed under Settings with Stripe's fee. The invoice and the family's balance must be unchanged.

**Verified live in test mode (13 Dec 2026).** First attempt failed: Stripe's 2026-09-30.endive API removed `payment_method_types` from Checkout, so Stripe refused the page (nothing charged). Fixed by using `allowed_payment_method_types: ["card"]` and pinning `Stripe-Version: 2026-11-18.endive` on every call (`src/lib/stripe/api.ts`); the test harness's pretend Stripe now refuses the old parameter. Then a test payment on BK-INV-0034 ($45.00 + $1.53 card fee = $46.53, Stripe's test Visa 4242) went through end to end: Stripe's three messages arrived and were checked (`charge.succeeded` arrived first and was safely ignored, `checkout.session.completed` recorded the test, `charge.updated` added Stripe's fee and the card); no ledger entry was made, BK-INV-0034 stayed unpaid, and the family's balance was unchanged ($90.00); the [Test] confirmation email reached Ethan.

Stripe kept **$1.93** on that test, not $1.53: Stripe's test card 4242 is a US card, charged at the overseas rate (3.5% + $0.30). An NZ card is charged 2.65% + $0.30, which is what parents pay on top. Overseas cards cost the centre the difference (about 40c on $46).

**Before going live (not done, each needs Ethan's approval):**
- Stripe verifies the business; live keys and a live webhook replace the test ones; `STRIPE_LIVE_APPROVED=yes`; the Settings switch.
- **Stripe payouts in Match payments**: Stripe pays the centre in lump sums (less its fees) into the bank account, and those deposits will appear from Xero in Match payments. They are not family payments. Until a "Stripe payout" option is added (like WINZ), mark them Not fees. Not built yet because test mode has no payouts.
- Tell the bookkeeper how Stripe deposits should be coded in Xero (several families' fees, less Stripe's fee, plus the card fees collected).
- Check the card fee rate against Stripe's current NZ price, and the rules on passing card fees on.
- A card payment pays the invoice's own balance; it does not net off family credit held on the account.

### Checked on the test copy (fictional families, fake email service)

Card payments: the real database functions tested on a local Postgres 16 with the actual 0088, 0098, 0101 and 0102 files (49 checks: once-only recording, wrong amounts, test mode never touching a balance, refunds, who can run what); unit tests 42 (fee maths, connection rules, signature checking, what Stripe is asked for, the receipt email); browser tests 71 with a pretend Stripe (not connected, half connected, test mode, live, double presses, changed balances, Stripe down, refunds, disputes). The full regression (38 browser suites, 32 unit suites) passed apart from the one known Xero check. Not checked: real Stripe, real Apple Pay or Google Pay, the live site, Vercel's build.

Unit tests: invoice design 48, invoicing 67, and the other 29 suites still pass. Browser tests: payment page and settings 39, invoicing 57; the full regression (37 suites) passed apart from the one known Xero check (7 of 8). Proof PDFs open cleanly on one page (one child, siblings, part paid, paid, nothing to pay, an older invoice without a breakdown). Not checked: real email apps (Gmail, Outlook, Apple Mail) with a real send; the live site; Vercel's build.

Sources: Inland Revenue, FamilyBoost guidance for ECE providers (https://www.ird.govt.nz/familyboost/guidance-for-ece-and-kohanga-reo-providers); Stripe NZ pricing (https://stripe.com/nz/payments/pricing).

## Earlydesk visual redesign of family communications (13 Dec 2026)

Ethan's brief: restyle the invoice emails, PDF and payment page to his new Earlydesk design (`Earlydesk-Invoice-Design.pdf` and `Earlydesk-Font-Preview.html`), which supersedes the Beach Kids kit design. Visual only: no change to calculations, Stripe, card fees, GST, Xero, migrations, WINZ, ECE hours, allocations or balances. Nothing deployed or sent until he approves. (The brief mentioned a ZIP with a CLAUDE.md; none was attached with this request, so the PDF and HTML were used.)

Design tokens: DM Sans 400/700; charcoal `#292735`; lilac `#A393CB` (focus rings, button borders); light lilac `#EEE9F5` (panels); lilac text `#62527E` (labels and links on white, readable at small sizes); background `#FAF9F6`; secondary text `#625F6D`; dividers `#E8E5EB`; table header `#F6F4F9`; "No fee" green `#E9F3EC` / `#365A45`.

What was built (test copy only, nothing deployed):
- **Shared email components** (`src/lib/email/brand.ts`): document shell with logo header and "Sent with Earlydesk" footer, greeting, lilac amount panel with the coastline, bank details with the green "No fee" pill and "Copy bank details" link, rounded charcoal button, key/value rows, data table, notice, friendly close. New emails (overdue reminders, FamilyBoost quarterly statements, credit notes) should be built from these.
- **Restyled with them:** the weekly invoice email (all seven versions: due, part paid, overdue, automatic payment, payment pending, in credit, paid), the card "Payment received" email, and both statement emails. Wording follows the design: "Your invoice for … is attached", "Family reference", "Copy bank details", "Need a hand? Just reply or text us". Card fee disclosure under the card button: "A $2.34 card fee applies. You’ll see it and the total before you pay." (the design's line plus the amount).
- **PDF** (`src/lib/invoices/pdf.ts`): the design's page 2, measured in points. DM Sans is embedded (subset with macrons, about 22 KB, `pdf-fonts.ts`); the lilac coastline is in `pdf-assets.ts`. Spacing tightens smoothly only as much as an invoice needs to stay on one page. Kept: the fee breakdown under each child, estimates, notes, void, part-paid and paid states, continuation pages, and the FamilyBoost provider details (licence, GST).
- **Payment page** (`/pay/…`): same look, lilac Copy buttons ("Account number copied without hyphens."), the card section with fee and total before paying, charcoal rounded button.
- **Fonts**: `public/email/dm-sans-400.woff` and `dm-sans-700.woff` (SIL Open Font License, `public/email/DM-Sans-OFL.txt`), loaded by emails and the payment page. `src/middleware.ts` now serves `.woff`/`.woff2` without a login, like images.
- **Email clients:** Apple Mail and iOS load DM Sans. Gmail ignores web fonts and shows the system sans-serif with the same layout. Outlook for Windows is told to use Arial and never sees the web font. Not yet checked in real Gmail, Outlook or Apple Mail with a real send.

Old pictures (`waihi.png`) stay in `public/email` so emails already sent still show them.

## Account balances on invoices, child's-name references and family billing settings (14 Dec 2026)

Ethan's request (14 Dec 2026): billing preferences, running balances, automatic payments, FamilyBoost. Agreed stages: 1 statuses and billing settings, 2 running balances, 3 posting without email and automatic payments, 4 family account filters and bulk statements, 5 FamilyBoost. Ethan approved stage 1 and asked for the balance on invoices and the child's-name reference with it.

### Why the balance wasn't on invoices

It had never been built. Invoices, previews and test sends all come from one builder (`src/lib/invoices/document.ts`), and it only ever had the invoice's own amount and a credit note. The ledger behind the Family account page and Statements (`src/lib/finance-ledger.ts`) wasn't used there.

### Built (tested on a test copy only, not live)

- **Account summary** (`src/lib/invoices/account-summary.ts`), on the PDF, email, preview and test sends:
  - Previous outstanding balance, payments received, balance brought forward.
  - This week's fees, WINZ subsidy and current invoice total.
  - Total outstanding balance, which is also the big figure.
  - It uses the same ledger as the Family account page and Statements, so it matches them exactly.
  - Drafts never count. Earlier invoices only reach a new invoice through the balance brought forward, so they are never charged twice. The invoice's own total is unchanged, which keeps it right for accounting and FamilyBoost.
  - Credit shows as "Credit brought forward" and "Account in credit".
  - It is worked out at the moment of sending (scheduled sends too) and saved on the invoice (`invoices.account_summary`), so a later PDF shows what was sent. The database refuses changes once the invoice is sent.
  - Invoices sent before this keep their old layout.
- **Child's-name bank reference** (`src/lib/billing/bank-reference.ts`), e.g. "Oliver":
  - At most 12 characters, with macrons removed.
  - A surname initial is added when another family has a child with the same first name.
  - It comes from the youngest current child. In Billing & payment settings Ethan can choose a sibling or type one.
  - Saved once, so it stays the same. Used on invoices, emails, statements, previews, test sends and the pay page, labelled "Reference".
  - BK numbers and replaced references are still recognised in Match payments, never approved automatically.
- **Billing & payment settings** on the family account page, replacing "Paying":
  - Payment method, expected amount, frequency and day.
  - Invoice emails (every invoice or off), statements (weekly, fortnightly, monthly, manual or off), FamilyBoost statements and overdue reminders.
  - "Off" for invoice emails works now: sending issues the invoice without emailing it.
  - "Off" for statements blocks sending one.
  - The other frequencies are kept for when Earlydesk sends them automatically, which it doesn't yet.
- **Finance overview** no longer calls approved or scheduled invoices "draft invoices not sent". Drafts to approve, approved, scheduled (with the first send time) and failed are listed separately.
- **Family account page and list** show the account balance net of credit, the same figure as Statements and the invoice summary.

### Migration 0103 (Ethan runs it after reviewing)

`supabase/migrations/0103_family_billing_settings.sql` adds:

- `family_billing_preferences` and `bill_payer_reference_history`.
- `bill_payers.bank_reference` (plus the chosen child and whether it was typed), unique across families.
- `invoices.account_summary`, with a lock once the invoice is sent.

It fills in references for the 38 families with a current child; a read-only check on 14 Dec showed all 38 would get one. It changes no invoice, amount, payment or BK reference and sends nothing. Until it is run, the code behaves as before: BK reference and no summary.

### Checked

- Unit tests:
  - balref 75/75: summary maths, wording, the PDF (one page with three children), the email, references and matching.
  - delivery103 30/30: real send path against the in-memory database, sends emails off, scheduled send with a payment before delivery, settings, references, before 0103.
- Postgres 16 copy: test_0103 33/33.
- Browser:
  - billing103 20/20.
  - invoicing, feepayments, transition, winz, paypage, cardpay, testemail, bulkdrafts and design all pass.
- No new type errors.
- Not checked: the live site, real mail apps, Vercel's build.

### Paying the whole balance by card (Ethan, 14 Dec 2026: "I want them to be able to pay in full by card as well")

Built on the test copy:

- **Payment page:** when a family owes more than the invoice, the page leads with the total outstanding (this invoice and earlier invoices). It offers "Pay full balance" (primary) or "Pay this invoice only", each showing its own card fee and total. The bank transfer amount is the whole balance.
- **What "full balance" means:** worked out when they press the button, from all sent invoices less credit held, the same figure as the Family Account page.
- **Only one card page open per family at a time,** so the same fees can't be paid twice on two pages.
- **Stripe's page** says "Account balance".
- **Recording the payment:** pays the unpaid sent invoices oldest first, each up to what's owed. If the balance dropped in the meantime, the rest is kept as credit and flagged.
- **Refunds:** a full refund in Stripe puts every invoice it paid back to owed.
- **Receipt email:** says "Account balance".
- **Invoice email:** offers both ways to pay by card.
- **Migration 0104** (`supabase/migrations/0104_card_full_balance.sql`) adds `card_payments.scope` and the new `record_card_payment`. Existing card payments are invoice payments. Until it is run, the page shows the total but only the invoice can be paid by card.
- **Checked:**
  - Postgres: 0104 test 19/19, and the original card tests 50/50 with 0104 applied.
  - Browser: cardfull 23/23, plus cardpay, paypage, billing103, invoicing, feepayments, testemail, design, bulkdrafts, transition and winz.
  - Unit: balref 81/81.

### Still to decide (later stages)

- Whether invoice emails need fortnightly or monthly options (stage 3).
- FamilyBoost for October–December needs the 1 Oct–22 Nov totals from the old system (stage 5).

## Stage 2: running balances, credit carried forward, family account overview (14 Dec 2026)

Built on the test copy, not live:

- **Credit carried onto invoices** (migration 0105, `supabase/migrations/0105_apply_family_credit.sql`).
  - When:
    - automatically, the moment an invoice is issued (Send now, scheduled send, or issued without email);
    - when an admin presses "Apply credit" on the family's account.
  - How it's applied:
    - Credit the family holds goes on their unpaid sent invoices, oldest first.
    - The credit entry is marked used, and new entries for the same approved payment and payment date are added against the invoices, each saying which credit it came from.
    - Anything left over stays as credit.
    - The balance never changes, only which invoices the money is on.
  - Limits:
    - Drafts are never paid, no bank line is matched or approved, and Xero is untouched.
    - Reversing the original payment, or a Stripe refund, still takes all of it back.
- **Family account overview:**
  - Account balance (or in credit), overdue, upcoming, credit held, weekly fees, expected payment, next expected payment and last payment.
  - "Upcoming" means approved or scheduled invoices, which aren't owed until sent.
  - "Weekly fees" is the latest invoice. "Expected payment" comes from Billing & payment settings.
  - The next expected payment is worked out from their settings; fortnightly counts on from the last payment. It is never assumed paid.
- **Transaction history** (`src/lib/finance-history.ts`):
  - Every charge, and each payment once with the invoices it paid and any credit kept, with the running balance.
  - It ends on exactly the same balance as the ledger, Statements, the invoice summary and the Family Account figure (tested).
- **Invoices and payments panels:**
  - The Invoices panel lists the payments on each invoice. Unsent invoices show Draft, Approved, Scheduled or Failed and "Not owed until sent".
  - The Payments panel lists each payment with where it went.
- **Checked:**
  - Postgres: test_0105 22/22, including two invoices issued at the same moment, reversal, manager issuing, and void blocked.
  - Unit: stage2 18/18, balref 81/81, delivery103 30/30.
  - Browser: stage2 18/18, plus billing103, feepayments, cardfull, invoicing and paypage.
  - The live database had no credit on 14 Dec 2026, so running 0105 changes nothing until credit exists.

### Invoice email: total amount owing, simplified (Ethan, 14 Dec 2026)

Ethan saw invoice emails showing only that week's fees.

- **Where the amount came from:** before the 14 Dec update, the email's big figure came from that invoice alone (its total less payments on it, in `invoiceEmailFacts`). The account summary replaced that, but it was switched off until migration 0103 had been run. Once 0103 was run, a live preview for a family with two unpaid weeks showed the full balance correctly.
- **The summary no longer depends on 0103:** every draft's email, PDF, preview, test send, Send now and scheduled send works out the family's balance when it is built. 0103 is only needed to save it with the invoice.
- **Simpler summary**, as Ethan asked:
  - Previous outstanding fees (or "Credit on your account")
  - This week's fees
  - Total amount owing (the big figure; "Account in credit" when negative)
- **Nothing owing before:** no table, and the amount owing is just this week's fees.
- **Rules unchanged:** only unpaid amounts on sent invoices, net of confirmed payments and credit. Nothing is charged twice, and the invoice's own total is unchanged.
- **Test copy example:** $180.00 previous + $90.00 this week = $270.00.

## Stage 3: issuing without email, automatic weekly posting, payment flags (14 Dec 2026)

Built on the test copy, not live. Needs migration 0106 for automatic posting; everything else works without it.

- **Issue without emailing** (Invoices: bulk bar and invoice detail):
  - Only for approved invoices. It asks first, then issues the invoice: owed from now, on the family's account and statements, no email.
  - Same path as Send now otherwise: the account summary is saved, credit the family holds is applied (0105), and a second press does nothing.
  - The invoice's history says it was issued without an email.
- **Automatic weekly posting** (migration 0106, `supabase/migrations/0106_automatic_payment_posting.sql`):
  - Off for every family. Turned on per family in Billing & payment settings ("Post their weekly charge automatically"), and only for automatic-payment families. Who turned it on, and when, is kept.
  - After the Tuesday job drafts the week, a ticked family's draft for that week is approved and issued only if it isn't flagged, there's something to charge, and the total is exactly the same as their last issued invoice. Emailed only if their invoice emails are on and they have an address.
  - Anything else waits as a draft for you, with the reason (fees changed, a held fee, no earlier invoice). Older drafts are never posted. The job's result lists what was posted and what is waiting.
  - Issued invoices are marked "Approved and posted automatically". No payment is ever assumed: it's owed until a payment is matched and approved.
- **Needs checking** (family list, family page): worked out each time from approved payments only. Nothing is changed or sent because of them.
  - Automatic payment not received: due (2 days' grace), nothing approved since.
  - Less than expected since it was due.
  - Fees and automatic payment don't match (weekly equivalent of fortnightly or monthly).
  - Credit building up: more than a week's fees ahead.
  - Not flagged before the family's first issued invoice, or for a payment due before the payment details were set (0106 keeps that date; before it, the last time settings were saved).
- **AP indicators:** an AP badge on Family accounts and on Fees; Family accounts filters "Automatic payment" and "Needs checking".
- **Fix:** a family's "Weekly fees" figure no longer shows a starting balance as their weekly fees.
- **Checked (test copy, fictional families, test email stub):**
  - Postgres: test_0106 10/10 (runs twice, every family off, invoices and settings untouched, foreign key and not-null). test_0103 still 33/33.
  - Unit: stage3 55/55: the rule, issuing, posting (posted with and without email, credit applied, fee changed, held, first invoice, not ticked, bank transfer, older draft, earlier invoices untouched, nothing twice, before 0106), settings, and flags.
  - Browser: stage3 22/22: settings, bulk and single issue, AP badge and filters, flags, Fees badge, phone.
- **Older issued invoices (Ethan, 14 Dec 2026):** an invoice issued before summaries were saved with invoices (everything issued up to 14 Dec) now shows the family's balance today when it is previewed, test-sent or re-sent: what's still unpaid on it, the rest as "Previous outstanding fees", and the total amount owing. These are the same figures as the payment page. If nothing else is owed or in credit, it shows as before (overdue, part paid or paid). Invoices issued with a saved summary still show exactly that. Nothing is saved and no amount changes. Checked: stage3 unit 61/61 (including a part-paid and a void invoice), paypage 40/40, billing103, testemail, design, stage2, stage3, invoicing, cardfull.

## Stage 4: Family accounts filters, bulk statements and overdue reminders (14 Dec 2026)

Built on the test copy, not live. No migration needed.

- **Filters on Family accounts:** With enrolled children, Up to date, Outstanding, Overdue, In credit, Automatic payment, Missed payment, Underpaid, Needs checking, No email, All. Balances are the same figures as everywhere else (unpaid sent invoices less credit; drafts never count).
- **Tick families** (one at a time, or "tick all shown" for the current filter), then:
  - **Send statements…** for a period (the same periods as Statements; last month by default).
  - **Send overdue reminders…** (new email, below).
- **Before anything is sent** it lists who will be emailed (address and amount) and who is left out and why:
  - statements: statements off in their settings, or no email;
  - reminders: nothing overdue, reminders off in their settings, no email, or already reminded in the last 7 days.
  You can send yourself a test of the first family's email (to your own or another authorised test address, marked [Test], never logged against the family).
- **Sending:** one family at a time. Each email is checked again just before it goes (address, amount, settings) and logged in Email history against the family. Failures are listed with a Retry. A reminder can't go to the same family twice in 7 days; a bulk statement for the same period can't go twice within an hour. Nothing is sent automatically, and no invoice, payment or balance changes.
- **The overdue reminder email** (same design as the invoice email): "Payment reminder", the overdue amount, each overdue invoice with what's still owed, the total amount owing if more isn't due yet, bank details with their reference, the card button when card payments are live (the payment page lets them pay the whole balance), and a friendly close: ignore it if you've just paid, get in touch if you need more time. Automatic-payment families are asked to check their automatic payment.
- **Checked (test copy, fictional families, fake email service):** unit stage4 26/26 (rules, email, who's left out, test send not logged, send, no repeat, amount changed, reminders off, email service failure and retry, bulk statements, before 0103, kaiako refused); browser stage4 18/18; finance suites unchanged (stage2, stage3, billing103, feepayments, testemail, invoicing, cardpay, paypage).
- **Holiday dates (Ethan, 14 Dec 2026):** closed 28 Dec; 8:30–2:30 on 29–30 Dec; closed 31 Dec and 1 Jan. Already in the Calendar exactly like this (plus 4 Jan closed and 5–8 Jan 8:30–2:30), so expected fees already use them.

## Stage 5: FamilyBoost quarterly statements (from 14 Dec 2026)

Ethan's brief (14 Dec 2026): one complete FamilyBoost statement per family for October–December 2026 from Earlydesk, although Discover was used until 22 November; then every quarter after that.

**What Inland Revenue asks for** (guidance for ECE providers, and their example statement IR1078):
- The title "FamilyBoost Quarterly Statement".
- The service's name, address and licence number, and GST number if registered.
- The caregiver's full name and each child's full name.
- The issue date, a statement number, and the period (the quarter).
- For each child: their fees, "Childcare Subsidies/Donation/Discounts" and a sub-total.
- "Total net fee payable for period".

It's based on fees charged after WINZ and discounts, not payments received. Optional charges for care (food, nappies) count; donations don't. Quarters: Jul–Sep, Oct–Dec, Jan–Mar, Apr–Jun.

**Decisions (Ethan, 14 Dec 2026):**
- 1 Oct – 22 Nov: Discover's books weren't reliable. Use each current child's current arrangements, applied back from 1 October. Only current children: no one who has left needs a statement. The Discover fees report isn't needed.
- From 23 Nov: Earlydesk's own invoices (including the copied weeks of 23 and 30 Nov).
- Ethan confirms the historical weeks before they can go on a statement. A family whose days, rate or WINZ changed in Oct–Nov will need correcting by hand.

**Stage 5a: fees before Earlydesk (built on the test copy, not live)**
- **Migration 0107** (`0107_familyboost_historical_fees.sql`) adds `familyboost_historical_fees`: one row per child per week, before 23 Nov only.
  - Amounts must add up; nothing negative.
  - A confirmed week can't be changed or deleted until it's reopened.
  - Admin and manager logins only.
  - No link to invoices, payments or Xero.
- **Fees → FamilyBoost** (new tab between Statements and Match payments), "Fees before Earlydesk":
  - "Work out estimates" works out each current child's weeks from 1 Oct to 22 Nov. It uses their current fee arrangement and booked times (the earliest on file, applied back, with nothing saved to them), their start date, closures and public holidays (Labour Day), sibling and agreed discounts, and WINZ.
  - The week of 28 Sep counts only Thu 1 – Fri 2 Oct.
  - Running it again adds new weeks and updates untouched estimates. Confirmed, excluded and hand-corrected weeks are never changed.
- **Review table:** family, child, weekly fees, fees for the period, WINZ, discounts, net fees for the period, and status (Estimate, Part confirmed, Confirmed).
  - Open a child to see each week and how it was worked out. You can "Correct" a week (with a note), mark "No fee this week", or reopen it.
  - Tick children and "Confirm as charged" in bulk.
- **Checked (test copy, fictional children):** Postgres test_0107 21/21; unit stage5a 34/34; browser stage5a 14/14; related finance suites unchanged. Also fixed: the sidebar now highlights Fees (not Finance) on FamilyBoost and Starting balances.

**Stage 5b: the statements (built on the test copy, not live; no migration)**
- **What a statement counts** (`src/lib/familyboost/statement.ts`):
  - Issued Earlydesk invoices (sent or paid), line by line per child: fees before discounts and WINZ, the discounts and WINZ taken off, and what the family was charged.
  - Confirmed weeks before Earlydesk.
  - Never payments, earlier balances, credit, card fees or donations. Drafts and estimates never count.
  - A week crossing a quarter end counts only the days the centre was open in the quarter. The week of 28 Dec 2026 counts in full, because the centre is closed on 1 Jan.
  - Families with FamilyBoost statements turned off in their settings are left out, and counted.
- **Checks** ("To sort out" blocks sending; "Check" is worth a look):
  - To sort out: invoices for the quarter not issued yet; weeks before Earlydesk not confirmed; a child charged twice for a week; charges before a child's start date or after they left; an invoice whose lines don't add up; WINZ more than the fee; missing caregiver name; missing centre address, licence or GST number.
  - Check: no email address; WINZ on file but missing for some weeks; a week split across quarters.
- **The PDF** (`src/lib/familyboost/pdf.ts`) is in the invoice design and follows IR1078:
  - "FamilyBoost Quarterly Statement"; the caregiver and the service (address, licence, GST); statement number, issue date, period and family reference.
  - The total in the lilac panel.
  - Per child: Childcare fees, Childcare subsidies and discounts (WINZ and discounts shown separately when both apply), and Sub-total.
  - "Total net fee payable for period".
  - It stays a draft ("Given when approved") until stage 5c gives it a number.
  - The invoice PDF code is shared, and invoice PDFs are byte-for-byte unchanged.
- **The email** (`src/lib/email/familyboost-email.ts`): Ethan's subject and wording, the eligible fees, a "Visit myIR" button, and the PDF attached.
- **Fees → FamilyBoost dashboard:**
  - Quarter selector, and cards for eligible families, total eligible fees, ready to send, needs review and statements sent.
  - Table of families: children, total fees, subsidies and discounts, net fees and status, with what to sort out.
  - Search, filters and ticks; "Preview PDF" and "Download" per family; "Send test email to myself" for the ticked families (to an authorised test address only, marked [Test], never recorded against the family).
  - "Fees before Earlydesk" sits underneath for October–December 2026.
- **Checked (test copy, fictional families):** unit stage5b 32/32, covering:
  - two children with WINZ and a sibling discount; automatic payment paid in full; money owing; in credit; unconfirmed weeks; a draft not issued; no email; before start date and charged twice; fully funded; statements turned off;
  - centre details missing; sums that don't add up;
  - the PDF and email contents; the test send; before 0107.

  Browser stage5b 13/13; stage5a 14/14; invoice suites unchanged.

**Stage 5c: approve, send, keep (built on the test copy, not live; needs migration 0108)**
- **Migration 0108** (`0108_familyboost_statements.sql`) adds `familyboost_statements`. It only runs on the live database once Ethan runs it.
  - Each approved statement has its number (FB-2026Q4-0001), issue date (always after the quarter ends), amounts and an exact copy of what it says.
  - What it says can never change, and statements are never deleted. There's one current statement per family per quarter.
  - A correction is a new version (FB-2026Q4-0001-2) made by `familyboost_issue_correction` in one step; the old one is kept and marked replaced.
  - Admin and manager logins only.
  - It also updates the every-5-minutes scheduler from 0099 so it calls Earlydesk for scheduled statements as well as invoices.
- **Approve** (ticked families; only once the quarter has ended; only statements with nothing to sort out):
  - Numbers each statement and keeps it exactly as it is.
  - Approving a family whose figures have changed since (approved or sent) issues a corrected version that replaces it. Its PDF and email say which statement it replaces.
- **Send** asks first, listing each family, address, number and amount; families without an email are left out (download theirs).
  - Each send is claimed first and keyed with the email service, so it can't go twice.
  - It's recorded on the statement (when, to whom) and in Email history against the family. Refusals are kept with the reason, for a retry.
- **Schedule** (and unschedule): the 5-minute job sends at the chosen time.
- **Download ZIP** of the ticked families' statements (approved ones as approved, the rest as drafts). The ZIP is written by Earlydesk itself, with no new package.
- **Dashboard statuses:** Ready, Needs review, Approved, Scheduled, Failed, Changed since approved, Sent, and Sent · changed since. Earlier versions are linked. The Statements sent card counts sent ones.
- **Family page:** "FamilyBoost statements" lists every version with its status, when and where it was sent, and a link to the PDF.
- **Checked (test copy, fictional families):**
  - Postgres test_0108 27/27 (plus the scheduler update run against a stand-in for pg_cron).
  - Unit stage5c 27/27, with the clock at 11 Jan 2027: numbering, approve rules, PDF number and issue date, send with no duplicate, no email, refusal and retry, scheduling, correction after sending with the original kept, before the quarter ends, before 0108, kaiako refused.
  - Browser stage5c 16/16.
  - Earlier stages unchanged.

**Stage 5d: each quarter, by itself (built on the test copy, not live; no migration)**
- Statements are always worked out from issued invoices, so there's nothing to build in advance. What Earlydesk does by itself is notice the quarter ending, check what's in the way, and tell Ethan. Nothing is approved or emailed without him.
- **Home → Needs you** (`src/lib/familyboost/season.ts`, `src/lib/data/familyboost-season.ts`): from the day after a quarter ends, one line saying the next step, until every family's statement is sent:
  1. invoices for weeks in the quarter still drafts ("issue the last invoices first", linked to Invoices);
  2. October–December 2026 only: fees before Earlydesk not worked out or still at Estimate;
  3. "ready to check and approve" (how many families of how many);
  4. approved statements not sent yet.
  - Medium, then urgent once the quarter ended over a month ago. The next quarter's end takes over.
  - In the last 14 days of October–December 2026, a quiet heads-up if the fees before Earlydesk aren't confirmed.
  - "FamilyBoost statements" is only listed as checked around a quarter's end. A few small counts, so Home stays quick.
- **Fees → FamilyBoost:** "October–December 2026 statements: step by step" above the table, ticking off each step.
- **Checked (test copy, fictional families):** unit stage5d 29/29 (dates, steps, the line on Home); browser stage5d 15/15 with the clock at 20 Nov, 20 Dec and 6 Jan; home 87/87; stage5a–5c, invoicing and fee payments unchanged.

**Birthday design email (live, with migration 0109)**
- Earlydesk look for new design emails; Banner (artwork per template, live text) and Three photos sections; Age turning field (age at that birthday; left out if unknown); "Happy birthday (design)" template; Use for birthday reminders; Edit design for templates; preview and test as a recipient. Templates keep no photos of children.
