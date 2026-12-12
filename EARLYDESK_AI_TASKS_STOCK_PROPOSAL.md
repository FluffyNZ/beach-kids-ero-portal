# AI help for Tasks, Stock & Resources, and filling in products from a link

Written 12 December 2026 for Ethan. **Status: proposal; nothing built yet.** Companion to `EARLYDESK_ROADMAP.md`.

**Decided by Ethan, 12 December 2026:**

- Build Stage A (Tasks Organise and the shared AI connection) first.
- Gilmours details come from a screenshot or pasted page text from his own logged-in browser; Earlydesk never stores a supplier login.
- Art supplies (paint, crayons, pencils) go under Stock; the dump truck and basketball hoop net under Resources.
- The task category list in section 2 is approved as written.
- `ANTHROPIC_API_KEY` is already set in Vercel (Production and Preview, since 15 September). Whether the Anthropic account has credit wasn't checked from here.

**Stage A built 12 December 2026** — see "Stage A as built" at the end.

"Live" means a read-only look at the BeachKidsERO database on 12 December 2026 (counts and stock item names only). "Code" means read in the project.

## What Ethan asked for

1. **Tasks:** type a task in your own words and get a suggested title, short description, category, room, location and priority; several tasks typed at once are split up; you check, edit and confirm. Quick Capture stays.
2. **Stock Orders:** two sections, Stock (consumables) and Resources (toys, books, puzzles, educational resources, furniture, equipment), sharing one Order List and the same suppliers. Stocktake is mainly for Stock.
3. **Fill in a product from a link:** name, image, description, supplier, price and GST, product code, unit and pack size, Stock or Resource, and a suggested category; then review and "Confirm & save". Gilmours first, other suppliers possible, and blank rather than guessed when something can't be read.
4. One AI connection for both, reusable elsewhere later.

## What's already there

- **Earlydesk already uses Anthropic's Claude API in five places** (code): staff document photos, accident form photos, hazard checklist photos, marketing captions and Learning Stories. They all read one setting, `ANTHROPIC_API_KEY`, but each has its own copy of the calling code. I can't see from here whether that key is set in Vercel.
- **"Fill in from a link" already exists for stock** (code). It reads only the product data a page publishes for shops and search engines (name, code, photo, price, pack options), says when a page needs a login, never guesses, and matches the supplier by website. All 15 live stock items were filled in this way, from Qizzle, Discount Office, Rebel Sports and The Warehouse (live). It doesn't read a description, and it can't suggest a category or Stock/Resource.
- **Gilmours shows nothing without a login.** Its online shop (online.gilmours.co.nz, Salesforce) shows a login screen to anyone not signed in: no name, price, code or photo. The product code is in the link itself (for example `…ProductDetails?sku=5002669`). Gilmours has no stock items in Earlydesk yet, and its supplier record has no website saved (live).
- **Tasks** already have room, location ("area") and priority (low, medium, high, critical). There is **no category field**. The title is the first line of the task text and anything after it is the description (code). 12 of the 13 tasks so far came through Quick Capture (live).
- **Stock** has categories, but none of the 15 items has one yet, and there's **no Stock/Resource field and no description field** (live). No stocktake has been done yet.

## Recommendation in short

Add one small shared "ask Claude" piece to Earlydesk and use it for both features. Keep what already works: Quick Capture saves instantly as now, and the existing link reader runs first because it's free and exact. AI only fills what that leaves blank, plus wording, category and Stock/Resource. For Gilmours and any supplier that needs a login, don't give Earlydesk the supplier password. Instead you paste a screenshot or the page text from your own logged-in browser into the same box, and Earlydesk reads that. Build it in three small stages, each approved separately.

## 1. One shared AI connection

- One file, `src/lib/ai/claude.ts`, does everything the five existing copies do: checks the key is set, sends the request, handles errors and timeouts in plain words, and returns checked results. It uses Claude's tool use to get an exact structure back rather than free text.
- Two settings rather than one model everywhere. **Quick** is for short jobs like organising tasks, using Claude Haiku 5.5: fast (typically a second or two) and very cheap. **Careful** is for reading product pages and screenshots, where numbers matter, using Claude Sonnet 5.5. Either can be changed later in one place.
- Management logins only, like the existing AI features. If the key isn't set, every screen still works by hand and says AI help isn't switched on.
- The five existing AI features can move onto it later, one at a time, when each is next touched. They're not changed in this work.

## 2. Tasks: Organise with AI

**How it works**

- The Quick Capture box keeps its **Save** button, which saves to the Inbox exactly as now. Beside it goes a new **Organise** button.
- Organise sends the text and shows one suggestion card per task found. "Fix the gate latch and order more gloves, Pukewa's tap is dripping" becomes three cards.
- Each card has Title, Description, Category, Room, Location and Priority, all editable in place, plus a remove button.
- **Confirm all** saves them as organised tasks (not to the Inbox). **Save as I typed it** puts the original text in the Inbox instead.
- The Inbox also gets **Organise** on tasks captured earlier, so a quick note from a phone can be tidied later at a desk.

**Rules for the AI**

- It may only use Beach Kids' own rooms and categories. If the text doesn't make the room, location or priority clear, the field is left blank (priority then defaults to medium).
- It doesn't invent details, dates or people.
- A due date and "who" could be suggested later, but they aren't in this stage.

**If AI isn't available:** the typed text is never lost; Save still works.

**Proposed categories (please edit):** Maintenance & repairs; Cleaning; Health & safety; Ordering & stock; Admin & paperwork; Families; Staff; Programme & resources; Compliance (ERO).

**Database:** one new optional "category" field on tasks.

## 3. Stock and Resources

- Every category and item gets a **section**, either Stock or Resources. Stock Orders gets two tabs at the top, **Stock** and **Resources**, each with its own categories.
- **Suppliers are shared**, and there is still **one Order List**. Resource lines carry a small "Resource" label so you can tell them apart.
- **Stocktake covers Stock only.** Resources are left out (an equipment check for resources could come later).
- **New Resources categories:** Toys & games; Books; Puzzles; Educational resources; Furniture; Equipment (including outdoor and sports).
- **The 15 existing items, as I'd place them.** The paints, crayons, pencils and face paint are art consumables, so Stock. The CAT dump truck and the basketball hoop net go to Resources. The existing "Art & learning resources" category would become **"Art supplies"** under Stock, with learning resources moving to Resources. You choose; nothing is moved without your OK.

**Database:** a section field on categories and items (every existing one starts as Stock), and the six new Resources categories added as rows.

## 4. Fill in a product from a link (Gilmours first)

**One box, three ways in.** "Add stock or resource" gets one box that takes any of three things:

1. **A link.** This works for public shop pages (Qizzle, The Warehouse, Rebel Sport, Discount Office and most suppliers).
2. **A screenshot** of the product page, for suppliers that need a login, like Gilmours. Take it in your own browser while signed in, then paste or drop it in. This also works from a phone.
3. **The page's text.** Select all on the product page, copy and paste. This is the most accurate option for prices and codes when a login is needed.

**What happens, in order**

- **The supplier is worked out** from the link's website, or from what the page or screenshot says. Gilmours is recognised from its web address even though its record has no website yet. You can set it on the Suppliers page.
- **The existing reader runs first** on public pages (free, exact). It fills name, code, photo, price and pack options where the page publishes them.
- **Claude then reads the page text or the screenshot** to fill what's still blank: description, unit and pack size, price and whether it includes GST, product code, Stock or Resource, and a category from your own list.
- **For a Gilmours link, the product code comes from the link itself** (`sku=…`), with no login needed.
- **You review every field on one screen** (labelled "Read from the page", "Read from your screenshot" or "Suggested"), change anything, then press **Confirm & save**. Nothing is saved before that.

**How "blank rather than guess" is enforced**

- For a link or pasted text, Claude must return the exact words each value came from. Earlydesk checks those words are really on the page; if not, the field is left blank.
- Prices are only filled when a price is shown, and GST is marked "not stated" unless the page or screenshot says incl or excl.
- Category and Stock/Resource are always shown as **suggestions**.

**What this does not do**

- It never stores or uses your Gilmours (or any supplier) password.
- It never logs in, adds to a cart or places an order. With a screenshot or pasted text, Earlydesk doesn't contact the supplier at all.
- It doesn't keep prices up to date automatically. "Refresh from supplier" on public pages stays as it is now.

**Why not let Earlydesk log in to Gilmours for you?** It would mean keeping Beach Kids' Gilmours login on the server. That login can place orders, and you set the rule that adding to Earlydesk must never order from Gilmours. Their shop terms may not allow automated access, and it would break whenever they change the site. The screenshot or paste route gives the same result with none of that.

**Other suppliers later:** each supplier can have a small rules file (web address, whether it needs a login, where its code sits in the link). Adding one is a small job; Gilmours is the first.

**Database:** one new optional "description" field on stock items. The photo, price, GST, code, unit and pack fields already exist.

## What you need to set up, and what it costs

**One service: Anthropic's Claude API.** It's pay-as-you-go in US dollars and billed separately from any Claude subscription. No other service or new software package is needed.

1. **Check Vercel first.** Go to Project → Settings → Environment Variables and look for `ANTHROPIC_API_KEY`. If it's there, the five existing AI features already use it, and there's nothing to set up.
2. **If it isn't there:** sign up at Anthropic's developer console (console.anthropic.com) with the business email, add a card and some prepaid credit (US$10 would last months at the figures below), and set a monthly spending limit if one is offered.
3. **Create an API key** called "Earlydesk" and paste it into Vercel as `ANTHROPIC_API_KEY` for Production yourself, then redeploy. **Don't paste the key into this chat.**

**Approximate cost per use** (Anthropic's listed prices: Haiku 5.5 from US$0.10 in / US$0.50 out per million tokens; Sonnet 5.5 US$2 / US$10):

| Use | Model | Per use (approx.) |
|---|---|---|
| Organise one typed note into tasks | Haiku 5.5 | US$0.0005 (2,000 notes ≈ US$1) |
| Read a product page from a link | Sonnet 5.5 | US$0.02–0.03 |
| Read a screenshot or pasted page text | Sonnet 5.5 | US$0.01–0.02 |

**Example month:** 150 typed notes plus 40 new products comes to about **US$1–2**. Even with Sonnet for everything it would be under US$5. These are estimates; the console shows actual spend.

**Vercel:** no extra cost from this. The open question about which Vercel plan Earlydesk is on (roadmap D2) still stands.

## Privacy

- Text you type into Organise, and product pages or screenshots, are sent to Anthropic to be read.
- Anthropic says API data isn't used to train its models by default, and is kept for 30 days as standard.
- Task text may sometimes mention a child. That's the same as the existing photo-reading features, but worth knowing. Earlydesk won't add anything to what you typed.
- Screenshots should be of product pages only. The review screen shows exactly what was read.

## Order of work (each stage approved before it starts)

| Stage | What | Database change |
|---|---|---|
| A | The shared AI connection + Tasks "Organise" | Task category field |
| B | Stock and Resources sections, Stocktake for Stock only | Section on categories and items; six Resources categories |
| C | Link, screenshot or text → product, Gilmours first | Description field on stock items |

Each stage will be tested on the test copy with made-up data, with the AI replies simulated so tests never send anything to Anthropic or contact a supplier. Any database change will be shown to you as SQL to run yourself.

## Decisions needed from Ethan

1. Is `ANTHROPIC_API_KEY` already set in Vercel? If not, are you happy to set up the Anthropic account as above?
2. Gilmours: screenshot or pasted text from your own logged-in browser (recommended), rather than Earlydesk logging in?
3. The task category list above: keep, or change?
4. Art supplies (paint, crayons) under Stock, and the dump truck and hoop net under Resources?
5. Which stage first? I'd start with A: smallest, and it proves the shared AI connection.

## Sources

- Anthropic models and prices: https://platform.claude.com/docs/en/models/overview
- Anthropic, commercial data not used for training by default: https://privacy.anthropic.com/en/articles/7996868-i-want-to-opt-out-of-my-prompts-and-results-being-used-for-training-models
- Anthropic, 30-day standard API retention: https://support.claude.com/en/articles/15707726-using-claude-for-legal-work-privilege-confidentiality-and-how-to-think-about-configuration
- Gilmours online shop (login page when signed out): https://online.gilmours.co.nz/ccrz__ProductDetails?sku=5002669
- Gilmours online shop sign-up: https://www.gilmours.co.nz/contact-us/webshop-registration/

## Stage A as built (12 December 2026)

**Files**

- New:
  - `src/lib/ai/claude.ts`: the shared AI connection.
  - `src/lib/tasks/organise.ts`: categories, what the AI is asked, and the checks on its answer.
  - `src/lib/actions/task-organise.ts`: Organise, and saving confirmed cards.
  - `src/components/tasks/organise-review.tsx`: the suggestion cards.
  - `supabase/migrations/0097_task_category.sql`.
- Changed: Quick Capture, the Inbox task panel (Organise button, plus Category and Priority fields), the task list (category tag), the Home quick-task sheet wording, and a 60-second limit on the Tasks and Home pages so an AI answer isn't cut short.

**How it behaves**

- **Save is unchanged.** It saves to the Inbox as typed.
- **Organise** shows one card per job found. Each card has the task, description, category, room or area, and priority, all editable, and any card can be removed.
- **Confirm all** saves the cards as organised tasks (not in the Inbox). **Save as I typed it** saves the note to the Inbox instead. **Cancel** saves nothing.
- **Organise on an Inbox task:** the first card becomes that task, keeping its photos, assignee and due date. The rest are added as new tasks.
- **Only the note and the room names are sent** to Anthropic. The model is Claude Haiku 5.5, changeable in Vercel with `ANTHROPIC_QUICK_MODEL`.
- **A category, room or priority that isn't on Beach Kids' lists is left blank**, and priority falls back to medium. The same lists are checked again on the server when saving.
- **Confirming twice never saves twice**, because each card has its own key.
- **Plain messages, and Save still works,** when there's no key, no credit, a slow answer, or Anthropic isn't answering.
- **Management logins only.**
- **Before database update 0097 is run:** organised tasks still save, without the category, and the screen says why.

**Calls made while building (for Ethan to overrule)**

| Call | Why | Cost if wrong |
|---|---|---|
| A task has a room *or* another area, not both | That's how the Tasks page already works. A spot inside a room (e.g. "Pukewa bathroom") stays in the wording | Room and spot aren't separate fields |
| The AI's description goes into the task's Notes; its title is the task name | That's where the Tasks page already keeps them | None |
| Organise is turned off while a photo is attached in Quick Capture | It only reads text. Photo tasks can be organised later from the Inbox | One extra step for photo tasks |
| Priority can now be changed by hand on any task, not only through Organise | The panel had no priority field, so a suggested priority couldn't be corrected later | None |

**Checks run** (test copy, made-up people; the AI is a stand-in, so nothing was sent to Anthropic):

- Unit tests: 27 of 27 for the rules and the AI connection, each seen failing before its code existed.
- Browser checks: 42 of 42 covering three jobs into three cards; editing and removing cards; saving; retry without duplicates; Save as I typed it; Cancel; off-list suggestions; no key, no credit and service down; organising an Inbox task (photo, assignee and due date kept); category and priority by hand; before update 0097; Home's quick-task sheet on a phone; photo attached; kaiako refused.
- Every other suite was re-run, and the type check is unchanged.
- **Not verified:** a real call to Anthropic, which happens once the files are pushed.

