-- 0142_welcome_email_redesign.sql
--
-- "Welcome to Beach Kids" email, redesign (stage 1): the new wording and
-- banner, a personal line and a few saved choices on each draft, and who
-- families see for each room.
--
--   1. family_onboarding_emails gains
--        personal_note  one optional line typed by a manager (300 characters)
--        options        small saved choices: the layout the draft was saved
--                       against, the bottles/nappies line, and a first day a
--                       manager confirmed when the start date isn't a booked day
--      Settling visits stay in the existing "settling" column, now as dated
--      entries. A personal sign-in code has NO column anywhere: it is never
--      stored.
--   2. family_onboarding_save gets a second form that also takes the personal
--      line and options. It calls the existing function (all its checks are
--      unchanged) and then saves the two new values. The existing form stays.
--   3. family_email_room_staff: the staff chosen for each room in family
--      emails, in order, by staff id. Read by management logins; written only
--      through family_email_room_staff_set, which accepts only staff who are
--      active, in that room and already ticked "show in family emails". It
--      never changes a room, a tick or a photo.
--   4. family_email_settings: one row holding up to two phone numbers that
--      welcome emails show (for example a person to ring and the centre
--      line), each with a short label. Typed in by a manager on the prepare
--      screen; written only through family_email_phones_set. The invoice
--      contact phone in Settings is not touched.
--   5. The stored "Welcome to Beach Kids (design)" template is brought up to
--      the new wording ONLY if it is still exactly the one 0141 saved (nobody
--      has edited it). An edited template is left alone; the prepare screen
--      then offers "Preview updated welcome" / "Use updated wording".
--
-- Nothing is deleted. No family, child, staff, fee or email record is changed,
-- and nothing is sent. Safe to run twice.

alter table public.family_onboarding_emails add column if not exists personal_note text;
alter table public.family_onboarding_emails add column if not exists options jsonb not null default '{}'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'family_onboarding_emails_note_len') then
    alter table public.family_onboarding_emails add constraint family_onboarding_emails_note_len check (personal_note is null or length(personal_note) <= 300);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'family_onboarding_emails_options_obj') then
    alter table public.family_onboarding_emails add constraint family_onboarding_emails_options_obj check (jsonb_typeof(options) = 'object');
  end if;
end $$;

create or replace function public.family_onboarding_save(
  p_id uuid, p_bill_payer_id uuid, p_step text, p_child_ids uuid[], p_recipients jsonb, p_sections_off jsonb, p_settling jsonb,
  p_include_fees boolean, p_expected_version integer, p_personal_note text, p_options jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_note text := nullif(btrim(regexp_replace(coalesce(p_personal_note, ''), '\s+', ' ', 'g')), '');
  v_options jsonb := coalesce(p_options, '{}'::jsonb);
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if v_note is not null and length(v_note) > 300 then raise exception 'onboarding_note_too_long'; end if;
  if jsonb_typeof(v_options) <> 'object' or length(v_options::text) > 4000 then raise exception 'onboarding_bad_options'; end if;
  -- A sign-in code is never stored: refuse anything that looks like one being slipped in.
  if v_options ?| array['pin', 'code', 'pin_code', 'sign_in_code'] then raise exception 'onboarding_bad_options'; end if;
  -- Every existing check (management login, family, children, recipients, restrictions, duplicates, version) runs here.
  v_id := public.family_onboarding_save(p_id, p_bill_payer_id, p_step, p_child_ids, p_recipients, p_sections_off, p_settling, p_include_fees, p_expected_version);
  update public.family_onboarding_emails set personal_note = v_note, options = v_options where id = v_id;
  return v_id;
end $$;
revoke all on function public.family_onboarding_save(uuid, uuid, text, uuid[], jsonb, jsonb, jsonb, boolean, integer, text, jsonb) from public, anon;
grant execute on function public.family_onboarding_save(uuid, uuid, text, uuid[], jsonb, jsonb, jsonb, boolean, integer, text, jsonb) to authenticated;

create table if not exists public.family_email_room_staff (
  room_id uuid not null references public.roster_rooms(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  position integer not null check (position between 1 and 9),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (room_id, staff_id),
  unique (room_id, position)
);
alter table public.family_email_room_staff enable row level security;
revoke all on public.family_email_room_staff from anon, authenticated;
grant select on public.family_email_room_staff to authenticated;
drop policy if exists family_email_room_staff_read on public.family_email_room_staff;
create policy family_email_room_staff_read on public.family_email_room_staff for select to authenticated using ((select public.is_management()));

create or replace function public.family_email_room_staff_set(p_room_id uuid, p_staff_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[] := coalesce(p_staff_ids, '{}'::uuid[]);
  i integer;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.roster_rooms where id = p_room_id) then raise exception 'onboarding_no_room'; end if;
  if cardinality(v_ids) > 9 then raise exception 'onboarding_team_too_many'; end if;
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then raise exception 'onboarding_team_not_eligible'; end if;
  -- Only people who are active, in this room and already ticked to appear. Nothing about them is changed here.
  if exists (
    select 1 from unnest(v_ids) x(id)
     where not exists (select 1 from public.staff s where s.id = x.id and s.status = 'active' and s.room_id = p_room_id and s.show_in_family_emails)
  ) then raise exception 'onboarding_team_not_eligible'; end if;
  delete from public.family_email_room_staff where room_id = p_room_id;
  for i in 1 .. cardinality(v_ids) loop
    insert into public.family_email_room_staff (room_id, staff_id, position, updated_by) values (p_room_id, v_ids[i], i, auth.uid());
  end loop;
end $$;
revoke all on function public.family_email_room_staff_set(uuid, uuid[]) from public, anon;
grant execute on function public.family_email_room_staff_set(uuid, uuid[]) to authenticated;

create table if not exists public.family_email_settings (
  id boolean primary key default true check (id),
  phones jsonb not null default '[]'::jsonb check (jsonb_typeof(phones) = 'array' and jsonb_array_length(phones) <= 2),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.family_email_settings enable row level security;
revoke all on public.family_email_settings from anon, authenticated;
grant select on public.family_email_settings to authenticated;
drop policy if exists family_email_settings_read on public.family_email_settings;
create policy family_email_settings_read on public.family_email_settings for select to authenticated using ((select public.is_management()));

create or replace function public.family_email_phones_set(p_phones jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce(p_phones, '[]'::jsonb);
  r jsonb;
  v_out jsonb := '[]'::jsonb;
  v_label text;
  v_number text;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 2 then raise exception 'onboarding_bad_phones'; end if;
  for r in select * from jsonb_array_elements(v) loop
    v_label := left(btrim(regexp_replace(coalesce(r->>'label', ''), '\s+', ' ', 'g')), 30);
    v_number := btrim(regexp_replace(coalesce(r->>'number', ''), '\s+', ' ', 'g'));
    if v_number !~ '^[0-9+() -]{6,20}$' or length(regexp_replace(v_number, '\D', '', 'g')) < 6 then raise exception 'onboarding_bad_phones'; end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', v_label, 'number', v_number));
  end loop;
  insert into public.family_email_settings (id, phones, updated_at, updated_by) values (true, v_out, now(), auth.uid())
  on conflict (id) do update set phones = excluded.phones, updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.family_email_phones_set(jsonb) from public, anon;
grant execute on function public.family_email_phones_set(jsonb) to authenticated;

-- The template: only if it is still exactly what 0141 saved.
update public.email_templates
   set subject = 'Welcome to Beach Kids, {{welcome_names}}!',
       preview_text = 'Your first days, a few familiar faces and what to pop in the bag.',
       body = 'WELCOME TO OUR WHĀNAU,
{{welcome_names}}!

KIA ORA {{greeting_names}},

It was so lovely to meet you all. Thanks for popping in for a visit! We’re really looking forward to having {{welcome_names}} with us at {{centre_name}}.

Before you come back, we’d love to know the little things. Is there a favourite song at sleep time, a special name for a cuddly, or something that makes saying goodbye a bit easier? Hit reply and let us know.

{{personal_note}}

YOUR FIRST FEW DAYS

Olivia (Ohinemuri)
Next settling visit: Thu 7 January 2027, 9:30am to 11am
First day: Tue 12 January 2027, 9am to 3pm
Usual days:
Tuesday: 9am to 3pm
Thursday: 9am to 3pm

Archie (Ohinemuri)
Next settling visit: Thu 14 January 2027, 9:30am to 11am
First day: Tue 19 January 2027, 9am to 1pm
Usual days:
Tuesday: 9am to 1pm
Thursday: 9am to 1pm

Come back for a play. Our settling visits are free. You’re welcome to stay, have a cuppa and get to know the team. If you’d like another visit before the first day, just let us know.

MEET THE {{team_room}} TEAM

Here are a few friendly faces to look out for when you come in. We’ll show you where the bags go and help {{welcome_names}} find something fun to get stuck into.

Aroha, Mere, Tama

WHAT TO POP IN THE BAG

We’re a lunchbox centre. Here’s what to bring each day:

- A drink bottle and a lunchbox with morning tea, lunch and a snack if you’re staying for the afternoon.
- A sunhat, a couple of changes of clothes and a bag for wet things. We do get a bit messy!
- A favourite cuddly or comforter, if that helps at rest time.

If you can pop a name on everything, it makes getting it all home again much easier.

Please keep lunchboxes egg-free and nut-free. We have children with serious allergies. If you’re unsure about something, give us a call before packing it.

WHEN YOU ARRIVE

On the tablet in the foyer, tap Sign in, enter your code, choose who you’re dropping off and confirm. At pick-up, do the same using Sign out. We’ll show you the first time.

{{pin_name}}, your personal sign-in code is

{{pin_code}}

Please keep this code to yourself. If someone else will be doing drop-offs or pick-ups, talk to us so we can arrange their own code.

----------

HOW’S THE DAY GOING?

It’s completely fine to ring us after drop-off, even if you’ve only just made it to the car. We know those first few goodbyes can be hard.

We use Storypark to share photos and stories about what the children are learning. If you haven’t had your invite, let us know. Our teachers also record sleeps, nappy changes and other care as needed. At pick-up, ask us how the day went.

IF YOU’LL BE AWAY

If {{names_or}} will be away or coming in late, please give us a call in the morning. Planning a holiday? Send us the dates when you know them and we’ll talk you through how that affects your fees.

BEFORE THE FIRST DAY

Could you check the emergency contacts and pick-up list on your enrolment form? If they’re still right, a quick reply saying “All correct” is perfect.

If anything needs updating, or there’s anything we should know about allergies, medication or permissions, give us a ring so we can go through it together.

We’re happy to go through our handbook and policies with you when you’re next in.

----------

YOUR WEEKLY FEES

Here’s how your usual weekly amount changes as each child starts.

Olivia: $45.00
12 hours booked · 6 covered by 20 Hours ECE · 6 charged

Archie: $54.00
8 hours booked and charged · $6.00 sibling discount included

From 12 January: $45.00 a week
From 19 January: $99.00 a week

We’ll email your invoice each week. If you’re paying by bank transfer, please use {{payment_reference}} as your reference. If a figure doesn’t look right, just reply and we’ll check it with you.

You can check whether the Work and Income Childcare Subsidy (https://www.workandincome.govt.nz/products/a-z-benefits/childcare-subsidy.html) or FamilyBoost (https://www.ird.govt.nz/familyboost) could help with fees. If you need a statement or a form filled in, we’re happy to help.

NEED A HAND?

Give us a ring, reply here or grab us for a chat when you’re in.

{{phone_1}} (tel:{{phone_1_link}})  ·  {{phone_2}} (tel:{{phone_2_link}})  ·  {{centre_email}} (mailto:{{centre_email}})

{{centre_name}} · {{centre_address}}

See you on {{next_visit_day}} for {{next_visit_names}} visit, {{greeting_names}}. We’re so glad you’re joining our Beach Kids whānau!

Ngā mihi nui,
Amy, Ethan and the Beach Kids team',
       design = '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"wel-logo","type":"logo","width":96,"align":"center"},{"id":"wel-banner","type":"banner","art":{"builtin":"welcome"},"tint":"#fde8c2","kicker":"Welcome to our whānau,","title":"{{welcome_names}}!"},{"id":"wel-greeting","type":"heading","html":"Kia ora {{greeting_names}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-intro","type":"text","html":"<p>It was so lovely to meet you all. Thanks for popping in for a visit! We’re really looking forward to having {{welcome_names}} with us at {{centre_name}}.</p><p>Before you come back, we’d love to know the little things. Is there a favourite song at sleep time, a special name for a cuddly, or something that makes saying goodbye a bit easier? Hit reply and let us know.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-note","type":"text","html":"<p>{{personal_note}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-enrolment","type":"heading","html":"Your first few days","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-cards","type":"welcome","part":"cards"},{"id":"wel-settling","type":"text","html":"<p><strong>Come back for a play.</strong> Our settling visits are free. You’re welcome to stay, have a cuppa and get to know the team. If you’d like another visit before the first day, just let us know.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"apricot","when":"visit"},{"id":"wel-settling-none","type":"text","html":"<p><strong>Come back for a play.</strong> Our settling visits are free. You’re welcome to stay, have a cuppa and get to know the team. Just reply with a day that suits and we’ll find a time together.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"apricot","when":"no_visit"},{"id":"wel-s-teachers","type":"heading","html":"Meet the {{team_room}} team","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"one_room"},{"id":"wel-s-teachers-many","type":"heading","html":"Meet your teachers","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"many_rooms"},{"id":"wel-teachers-intro","type":"text","html":"<p>Here are a few friendly faces to look out for when you come in. We’ll show you where the bags go and help {{welcome_names}} find something fun to get stuck into.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-teachers","type":"welcome","part":"teachers"},{"id":"wel-s-pack","type":"heading","html":"What to pop in the bag","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-pack","type":"text","html":"<p>We’re a lunchbox centre. Here’s what to bring each day:</p><ul><li>A drink bottle and a lunchbox with morning tea, lunch and a snack if you’re staying for the afternoon.</li><li>A sunhat, a couple of changes of clothes and a bag for wet things. We do get a bit messy!</li><li>A favourite cuddly or comforter, if that helps at rest time.</li></ul><p>If you can pop a name on everything, it makes getting it all home again much easier.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"list":"ticks"},{"id":"wel-bottles","type":"text","html":"<p>If you’re bringing bottles, milk or nappies, have a chat with us about what works at home so we can follow your routine here.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"bottles"},{"id":"wel-eggnut","type":"text","html":"<p><strong>Please keep lunchboxes egg-free and nut-free.</strong> We have children with serious allergies. If you’re unsure about something, give us a call before packing it.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"allergy"},{"id":"wel-s-signin","type":"heading","html":"When you arrive","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-signin","type":"text","html":"<p>On the tablet in the foyer, tap <strong>Sign in</strong>, enter your code, choose who you’re dropping off and confirm. At pick-up, do the same using <strong>Sign out</strong>. We’ll show you the first time.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-pin","type":"text","html":"<p><strong>{{pin_name}}, your personal sign-in code is</strong></p><p>{{pin_code}}</p><p>Please keep this code to yourself. If someone else will be doing drop-offs or pick-ups, talk to us so we can arrange their own code.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"pin","when":"pin"},{"id":"wel-nopin","type":"text","html":"<p>If you don’t have your own code yet, come and see us in the foyer and we’ll help you get set up.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"no_pin"},{"id":"wel-rule-1","type":"divider","color":"#e8e5eb","keep":true},{"id":"wel-s-storypark","type":"heading","html":"How’s the day going?","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-storypark","type":"text","html":"<p>It’s completely fine to ring us after drop-off, even if you’ve only just made it to the car. We know those first few goodbyes can be hard.</p><p>We use <strong>Storypark</strong> to share photos and stories about what the children are learning. If you haven’t had your invite, let us know. Our teachers also record sleeps, nappy changes and other care as needed. At pick-up, ask us how the day went.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-absences","type":"heading","html":"If you’ll be away","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-absences","type":"text","html":"<p>If {{names_or}} will be away or coming in late, please give us a call in the morning. Planning a holiday? Send us the dates when you know them and we’ll talk you through how that affects your fees.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-contacts","type":"heading","html":"Before the first day","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-contacts","type":"text","html":"<p>Could you check the emergency contacts and pick-up list on your enrolment form? If they’re still right, a quick reply saying “All correct” is perfect.</p><p>If anything needs updating, or there’s anything we should know about allergies, medication or permissions, give us a ring so we can go through it together.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-policies","type":"text","html":"<p>We’re happy to go through our handbook and policies with you when you’re next in.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-rule-2","type":"divider","color":"#e8e5eb","keep":true},{"id":"wel-s-fees","type":"heading","html":"Your weekly fees","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-fees-intro","type":"text","html":"<p>Here’s how your usual week works out.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fees_one"},{"id":"wel-fees-intro-steps","type":"text","html":"<p>Here’s how your usual weekly amount changes as each child starts.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fees_steps"},{"id":"wel-fees","type":"welcome","part":"fees"},{"id":"wel-invoicing","type":"text","html":"<p>We’ll email your invoice each week. If you’re paying by bank transfer, please use <strong>{{payment_reference}}</strong> as your reference. If a figure doesn’t look right, just reply and we’ll check it with you.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"bill_invoices"},{"id":"wel-invoicing-auto","type":"text","html":"<p>You’ve chosen to pay by automatic payment. Please use <strong>{{payment_reference}}</strong> as your reference. If you’d like a copy of an invoice or a statement, just let us know.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"bill_auto"},{"id":"wel-invoicing-other","type":"text","html":"<p>You’re set up to pay {{payment_arrangement}}. Please use <strong>{{payment_reference}}</strong> as your reference. If a figure doesn’t look right, just reply and we’ll check it with you.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"bill_other"},{"id":"wel-winz","type":"text","html":"<p>You can check whether the <a href=\"https://www.workandincome.govt.nz/products/a-z-benefits/childcare-subsidy.html\">Work and Income Childcare Subsidy</a> or <a href=\"https://www.ird.govt.nz/familyboost\">FamilyBoost</a> could help with fees. If you need a statement or a form filled in, we’re happy to help.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-contact","type":"heading","html":"Need a hand?","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"wel-contact","type":"text","html":"<p>Give us a ring, reply here or grab us for a chat when you’re in.</p><p><a href=\"tel:{{phone_1_link}}\">{{phone_1}}</a> &nbsp;·&nbsp; <a href=\"tel:{{phone_2_link}}\">{{phone_2}}</a> &nbsp;·&nbsp; <a href=\"mailto:{{centre_email}}\">{{centre_email}}</a></p><p>{{centre_name}} · {{centre_address}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"soft"},{"id":"wel-closing-visit","type":"text","html":"<p>See you on {{next_visit_day}} for {{next_visit_names}} visit, {{greeting_names}}. We’re so glad you’re joining our Beach Kids whānau!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"visit","keep":true},{"id":"wel-closing","type":"text","html":"<p>We can’t wait to see you all again. We’re so glad you’re joining our Beach Kids whānau!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"no_visit","keep":true},{"id":"wel-signoff","type":"text","html":"<p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"keep":true}]}'::jsonb,
       updated_at = now()
 where key = 'welcome_design'
   and md5(design::text) = '37103776127ed366d304948d90137559';
