# Earlydesk product review (12 December 2026)

This is a review only. Nothing in the app or the live centre records was changed.

**Updated after looking at the live site.** Later on 12 December I went through the main pages of the live site in your Chrome, signed in as you, looking only. Where the live site differs from my test copy, the text below has been corrected and says "seen live". It was a Saturday, so I couldn't see Home's weekday numbers.

**How to read the evidence.** Each claim below comes from one of four places, and I say which:

- **Seen in the app**: pages I opened in my test copy of Earlydesk with made-up children and staff, on a desktop and an iPhone-sized screen.
- **Seen live**: pages I opened on earlydesk.nz on Saturday 12 December: Home, Children, one child's profile, Roster, Attendance, Fees, Invoices, Family accounts, Tasks, Email, Health & Safety, Daily checks, Marketing, Stock Orders and Settings. I didn't open Business Inbox or Match payments.
- **Read in the code**: how something is built, where I didn't or couldn't see it on screen.
- **Live counts**: read-only row counts from the BeachKidsERO database. They are approximate and contain no names.
- **My inference**: what I know about NZ early learning generally. Check these before acting on them.

## My strongest recommendation

Improve what you already have before adding anything. Earlydesk has more working features than most centres would use, but the live counts say one person is using it: there is **1 login for 17 current staff**. The floor-facing features (daily hazard checks, accident records, pickup check) are built and work well on a phone, yet Daily checks shows 38 weeks on record with the **latest being the week of 14 September** (seen live), and no accident record has been added in the last 60 days. The 153 accident records and the daily check history look like paper records typed in afterwards. Settings confirms it: one account, and "Accounts can't be added, removed or changed from here" (seen live).

What you do use every week is real and working (seen live): the roster, confirming every child's hours on Attendance (47 of 47 this week), the weekly fee calculation, and Tasks for maintenance jobs.

The biggest gain is getting kaiako into it safely, not building another module.

---

## 1. What is Earlydesk today?

In plain English, for another centre owner:

> Earlydesk is the centre manager's desk in one place. It holds each child's enrolment record and who can collect them, the roster and staff records, your ERO self-review and health and safety paperwork, and family emails and fees. It knows your closures and bookings, so the roster can tell you when a room is short.

It is **not** yet the system that records who is in the building or claims Ministry funding. Home says so itself: "Children numbers are bookings — sign-in and sign-out aren't recorded in Earlydesk" (seen in the app). Beach Kids still uses Discover alongside it: a child's notes say they were added "from his Discover profile" (seen live). My inference is that Discover does the sign-in records and funding returns, and that Earlydesk sits beside it.

**Strongest parts**

- **The roster knows the children.** It shows booked children per room, the staff needed at the busiest time, availability, leave, cover, openers and closers, and closures. Home's first item on Monday was "Tainui needs 1 more staff member today" (seen in the app). Live, this is clearly in use: about 600 shifts across 15 weeks, rostered through 23 December.
- **The enrolment record.** Allergy status, who can collect, restrictions, and eight separate permissions each with a history. Live, it's well filled in: of 48 enrolled children, only 2 have unconfirmed allergies and 1 has nobody cleared to collect.
- **ERO and compliance.** A checklist against 111 licensing criteria, an evidence library (about 200 documents live), policies, an audit pack and a hazard register. This is where Earlydesk started, and it's specifically New Zealand.
- **One set of dates.** A closure entered once changes room counts, fees, Attendance and Sunblock.

**What's unusually good and undersold**

- **Consent that is enforced, not just recorded.** The email editor blocks a newsletter photo of a child without newsletter permission (seen in the app). I'd lead with this for other centres.
- **Caution with money and messages.** Fees are labelled "Estimate" until 20 Hours ECE is confirmed, invoices are drafted but never sent automatically, and tests only go to staff addresses. Earlydesk tells you what it doesn't know. That builds trust and is rare.

## 2. Does it feel like one product?

Partly. It feels like three products sharing one design: a compliance portal, a centre office (children, roster, fees), and a communications suite (Email, Business Inbox, Marketing). The design is consistent; the information doesn't always flow between them.

**Home at 8am.** In my test copy it answered "is the centre staffed and compliant today?" well, and its list was mostly compliance items. Live, the list is short: 1 item ("Emergency drill due") and "Nothing urgent". The problem live is the opposite one: Home says nothing is urgent while other pages hold things that need you (all seen live on the same morning):

- **Health & Safety** lists 7 follow-ups (accident records with no parent signature) and no daily checks recorded all week. None of that is on Home.
- **Fees** shows 33 family accounts "Ready to invoice" and $436.02 of this week's fees sitting with no family account, so nobody would be billed for it. Not on Home.
- **Email** has 2 drafts waiting, including a welcome email. Not on Home.
- **A child starting on 28 December** has no bill payer and allergies not confirmed. Not on Home.
- "Recent activity" is captioned "Latest changes to your ERO self-review" but lists maintenance tasks such as a new padlock and a loose chair leg.
- On weekdays the headline strip counts daily hazard checks signed off. With no checks recorded since September, it will read "0 of 3" every day. A warning that is always on gets ignored.

**A parent rings (seen in the app).** The child profile is the best page in Earlydesk: allergies, who can collect and permissions sit at the top. But:

- **There is no search across Earlydesk.** You go to Children, then search there. A parent's name or phone number won't find the child from Home.
- **"What do I owe?" isn't on the child's page.** The Invoices tab shows fee settings and the weekly calculation. The balance is under Finance → Family accounts, and the bill payer's name on the child's page isn't a link. The family account links to the children, but not the other way.
- **The family has four names:** "whānau and contacts", "bill payer", "family account" and, in the web address, "clients".
- **A stale line:** the Health card says "Allergies & medical: No place to record these in Earlydesk yet", directly below the Allergies card (seen live too).

**Naming and navigation (seen in the app)**

- On a phone, the bottom bar is Dashboard, ERO, H&S, Tasks, More. The desktop says "Home", and the phone gives ERO a prime spot over Children and Roster. A kaiako needs the opposite.
- "Attendance" is where you confirm hours for billing. It isn't a roll.
- Fees and Finance are separate menu items for one job.
- Settings tells the user to change things "in Vercel". That's your hosting service, not something a centre manager should see.

## 3. Five suggestions that would make the biggest difference

**1. Staff logins with roles, and a phone home screen for kaiako.**
*Situation:* a kaiako opens Tainui at 7:45 and should do the daily check, see who's booked and who has allergies, and later record a bumped head. Today there are only two kinds of login, "admin" and "manager". A manager can see family accounts and fees and change centre and fee settings; only a few things (pay rates, contracts, NSNs, the Business Inbox) are kept to admins (read in the code, and Settings says "Anyone signed in can change the centre details and fee settings"). That's too much to hand to every kaiako.
*Change:* a kaiako role that opens on "My room today": children booked, allergies and restrictions, pickup check, today's daily check, record an accident, quick task. No fees, pay or staff files.
*Already exists?* Every piece exists and works on a phone. What's missing is the role and the front door.

**2. A daily roll: who is actually here.**
*Situation:* a fire drill, a ratio check, or a parent saying "she wasn't there Tuesday".
*Change:* a tap-in, tap-out roll per room on the tablet you already have for the PIN-locked contacts page. It would feed Attendance hours, so fees stop relying on hours typed in weekly, and Home could show real numbers.
*Decision behind it:* this is the point where you choose whether Earlydesk replaces your student management system or stays beside it. If beside, import the attendance instead. Either way, stop typing it twice.

**3. One family view, and search everywhere.**
*Situation:* the phone rings and it's a dad asking about his balance and whether nana can collect on Friday.
*Change:* a search box on every page that finds children, parents, phone numbers and staff. On the child's page, show the balance, link the bill payer, and show the last email. Pick one word for the family.
*Already exists?* All the information exists. It's spread across Children, Finance and Email.

**4. Rebalance Home around the day, not the audit.**
*Situation:* Monday 8am.
*Change:* keep the staffing card. Add who's away today, children starting or leaving this week, enrolment records with gaps, accident records missing a parent signature, fees with no family account, invoices to send, overdue accounts and email drafts waiting. Fix the "Recent activity" caption.
*Already exists?* Yes. Every one of these is already shown on another page (seen live).

**5. Finish the last step of fees: the invoice.**
*Situation:* Tuesday invoicing. You already do the hard part every week (seen live): all 47 children's hours are confirmed and Fees shows 33 family accounts "Ready to invoice", with $1,572.52 for families to pay this week. Then it stops. There are 3 invoices in total and all 3 are void, about 900 bank lines are synced with none approved, and Settings shows no successful run of the weekly drafts.
*Change:* nothing new. Decide whether families are invoiced from Earlydesk or from your other system. If Earlydesk, invoice one room's families for four weeks and fix what breaks: the overnight audit found a child charged before their start date in the first journey I tried. If not, say so on the Fees page and stop building invoices, statements and payment matching.

## 4. What would a second centre struggle with?

**Ready for them (mostly data, not code):** the ERO checklist, evidence library, policies, audit pack, calendar and closures, the enrolment record and permissions, daily check templates, email templates and opening hours.

**Where they'd need you personally (read in the code):**

- **There is no second centre.** Earlydesk has no concept of more than one centre in its data. A second centre needs its own copy of the app and database, set up by you. This is the biggest single piece of work before selling it.
- **Beach Kids is written into the app.** "Beach Kids" appears in about 100 files outside the public homepage. The room names Tainui, Ohinemuri and Pukewa are written into 16 files: Home, the booked roll and Sunblock only know those three rooms, even though rooms are otherwise editable.
- **Setup happens outside Earlydesk.** The logo, the name on emails, the sending address, the tablet PIN and the invoice job are all set in your hosting service.
- **Roster rules are fixed.** Ratios of 1:5 and 1:10, checked at 8:00, 8:30, 2:30 and 3:00; a minimum of 2 openers and 2 closers; Monday to Friday only.
- **Fee rules are Beach Kids' rules.** An hourly rate or a set weekly amount, a sibling discount, 20 Hours ECE and WINZ, invoiced weekly. A centre charging by the day or session, or with optional charges, wouldn't fit.
- **Public holidays** use Auckland Anniversary Day only.
- **Roles.** There's no kaiako-level login: every login can see family accounts and change fee settings.

The public homepage with pricing is ahead of the product. I wouldn't show it to another centre yet.

## 5. Where should the bigger vision go?

| Idea | My view |
|---|---|
| **Photo storage** | **Do first, storage only.** Earlydesk already keeps photos in five separate places (child photos, tasks, emails, marketing, learning stories) and already records photo permission by purpose for every child. One shared, permission-aware photo library makes the most of what's built and is the foundation for newsletters, learning stories and a newsfeed. |
| **Staff PD / PGC** | **Second, after staff logins.** A "Professional growth" tab with cycles and goals already exists on each staff profile, next to qualifications and documents. Live, it has never been used (0 cycles). It only becomes valuable when kaiako can sign in and own their goals. |
| **Planning and curriculum** | **Later.** It links naturally to the curriculum section of the ERO checklist and the evidence library, but it's a new habit for the whole team. |
| **Learning stories** | **Keep parked.** It's built (6 stories live). Without a way for whānau to see them it's a filing cabinet, and my inference is that this is the most crowded part of the market. |
| **Whānau newsfeed** | **Leave until last.** Nothing in Earlydesk is parent-facing today. It means parent accounts, a new audience and a privacy surface of its own. It's the biggest build and the furthest from what exists. |
| **Photo editing** | **Don't build.** Cropping is enough, and the email editor already has it. |

## The next three things I'd do, in order

1. **Staff logins with roles and a kaiako phone home.** Then run daily checks and accident records live in Earlydesk for a term. This turns a manager's tool into the centre's tool, and everything else on your list depends on it.
2. **Decide where invoices come from, then finish that step.** Hours and fees are already done in Earlydesk every week; no real invoice has ever gone out from it. Either invoice one room's families from Earlydesk for a month and fix what breaks, or stop building the invoicing side. This is also where you decide whether Earlydesk replaces or sits beside your student management system.
3. **Search, one family view, and a rebalanced Home.** These are joins between things that already exist, and they're what makes it feel like one product.

## One thing I'd stop for now

**Marketing.** Live, Facebook and Instagram aren't connected and nothing has been published (seen live), and it's the area furthest from running the centre. Leave it as it is and spend that time on the three things above.
