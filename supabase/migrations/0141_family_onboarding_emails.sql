-- 0141: Family onboarding emails: "Welcome to Beach Kids".
-- Run after 0140.
--
-- One welcome email per family account (bill payer), covering the children
-- chosen, prepared and approved by a manager and never sent automatically
-- (decided 17 Dec 2026):
--   * family_onboarding_emails: the family, which onboarding step (only the
--     welcome, "enrolment_confirmed", is built so far), the recipients chosen,
--     sections switched off, settling visits typed in, whether fees are
--     included, and its status. Kept, never deleted; a draft can be cancelled.
--   * family_onboarding_email_children: the children it covers. A child is in
--     only one active (not cancelled) email per step, so duplicates can't be
--     made, and every child must belong to the same family account.
--   * email_messages.onboarding_email_id: each recipient's copy links back to it
--     (stage 2), so the email shows on the family and every child's history once.
--   * staff.show_in_family_emails: a staff member appears (with their photo) in
--     "Meet your teachers" only when this is ticked. Off for everyone to start.
--   * The "Welcome to Beach Kids (design)" template, in the Earlydesk look, with
--     placeholder wording.
-- Management logins only; changes go through the functions below.
-- Nothing existing is changed. Safe to run more than once.

alter table public.staff add column if not exists show_in_family_emails boolean not null default false;

create table if not exists public.family_onboarding_emails (
  id uuid primary key default gen_random_uuid(),
  bill_payer_id uuid not null references public.bill_payers(id) on delete restrict,
  step text not null check (step in ('after_first_visit', 'enrolment_confirmed', 'two_days_before', 'end_first_week', 'four_week_review')),
  status text not null default 'draft' check (status in ('draft', 'approved', 'scheduled', 'sent', 'cancelled')),
  recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array'),
  sections_off jsonb not null default '[]'::jsonb check (jsonb_typeof(sections_off) = 'array'),
  settling jsonb not null default '{}'::jsonb check (jsonb_typeof(settling) = 'object'),
  include_fees boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 300),
  constraint family_onboarding_emails_cancelled check ((status = 'cancelled') = (cancelled_at is not null))
);
create index if not exists family_onboarding_emails_family on public.family_onboarding_emails (bill_payer_id, created_at desc);

create table if not exists public.family_onboarding_email_children (
  onboarding_email_id uuid not null references public.family_onboarding_emails(id) on delete restrict,
  child_id uuid not null references public.children(id) on delete restrict,
  step text not null,
  active boolean not null default true,
  primary key (onboarding_email_id, child_id)
);
create unique index if not exists family_onboarding_one_per_child on public.family_onboarding_email_children (child_id, step) where active;

alter table public.email_messages add column if not exists onboarding_email_id uuid references public.family_onboarding_emails(id) on delete set null;
create index if not exists email_messages_onboarding on public.email_messages (onboarding_email_id) where onboarding_email_id is not null;

-- Kept: never deleted; a sent or cancelled email doesn't change.
create or replace function public.family_onboarding_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'onboarding_email_is_kept'; end if;
  if old.status in ('sent', 'cancelled') then raise exception 'onboarding_email_is_kept'; end if;
  if new.bill_payer_id <> old.bill_payer_id or new.step <> old.step then raise exception 'onboarding_email_is_kept'; end if;
  return new;
end $$;
drop trigger if exists family_onboarding_emails_keep on public.family_onboarding_emails;
create trigger family_onboarding_emails_keep before update or delete on public.family_onboarding_emails for each row execute function public.family_onboarding_guard();

alter table public.family_onboarding_emails enable row level security;
alter table public.family_onboarding_email_children enable row level security;
revoke all on public.family_onboarding_emails, public.family_onboarding_email_children from anon, authenticated;
grant select on public.family_onboarding_emails, public.family_onboarding_email_children to authenticated;
drop policy if exists family_onboarding_emails_read on public.family_onboarding_emails;
create policy family_onboarding_emails_read on public.family_onboarding_emails for select to authenticated using ((select public.is_management()));
drop policy if exists family_onboarding_email_children_read on public.family_onboarding_email_children;
create policy family_onboarding_email_children_read on public.family_onboarding_email_children for select to authenticated using ((select public.is_management()));

-- Save a draft (p_id null to start one). Every child must be on this family
-- account and not already in another active email for this step. Each
-- recipient must be the bill payer or a contact of one of the children, with
-- no access restriction covering information about them.
create or replace function public.family_onboarding_save(
  p_id uuid, p_bill_payer_id uuid, p_step text, p_child_ids uuid[], p_recipients jsonb, p_sections_off jsonb, p_settling jsonb,
  p_include_fees boolean, p_expected_version integer
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_id uuid;
  v_child uuid;
  r jsonb;
  v_email text;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if p_step is null or p_step not in ('after_first_visit', 'enrolment_confirmed', 'two_days_before', 'end_first_week', 'four_week_review') then raise exception 'onboarding_bad_step'; end if;
  if not exists (select 1 from public.bill_payers where id = p_bill_payer_id) then raise exception 'onboarding_no_family'; end if;
  if p_child_ids is null or cardinality(p_child_ids) = 0 then raise exception 'onboarding_no_children'; end if;
  if cardinality(p_child_ids) > 6 then raise exception 'onboarding_too_many_children'; end if;
  if exists (select 1 from unnest(p_child_ids) c(id) where not exists (select 1 from public.children ch where ch.id = c.id and ch.bill_payer_id = p_bill_payer_id)) then
    raise exception 'onboarding_child_not_in_family';
  end if;
  if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' or jsonb_array_length(p_recipients) = 0 then raise exception 'onboarding_no_recipients'; end if;
  if jsonb_array_length(p_recipients) > 10 then raise exception 'onboarding_too_many_recipients'; end if;
  for r in select * from jsonb_array_elements(p_recipients) loop
    v_email := lower(btrim(coalesce(r->>'email', '')));
    if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'onboarding_bad_recipient'; end if;
    if not (
      exists (select 1 from public.bill_payers b where b.id = p_bill_payer_id and lower(btrim(coalesce(b.email, ''))) = v_email)
      or exists (select 1 from public.child_contacts cc where cc.child_id = any(p_child_ids) and lower(btrim(coalesce(cc.email, ''))) = v_email and not cc.forbidden_access)
    ) then raise exception 'onboarding_bad_recipient'; end if;
    if exists (
      select 1 from public.child_contacts cc join public.child_access_restrictions ar on ar.contact_id = cc.id
       where cc.child_id = any(p_child_ids) and lower(btrim(coalesce(cc.email, ''))) = v_email and ar.archived_at is null and ar.covers_information
         and (ar.ends_on is null or ar.ends_on >= public.nz_today())
    ) or exists (
      select 1 from public.child_contacts cc where cc.child_id = any(p_child_ids) and lower(btrim(coalesce(cc.email, ''))) = v_email and cc.forbidden_access
    ) then
      -- Allowed only for the children they aren't restricted from; the page sends those.
      if exists (
        select 1 from jsonb_array_elements_text(coalesce(r->'childIds', '[]'::jsonb)) x(cid)
         join public.child_contacts cc on cc.child_id = x.cid::uuid and lower(btrim(coalesce(cc.email, ''))) = v_email
        where cc.forbidden_access or exists (select 1 from public.child_access_restrictions ar where ar.contact_id = cc.id and ar.archived_at is null and ar.covers_information and (ar.ends_on is null or ar.ends_on >= public.nz_today()))
      ) then raise exception 'onboarding_recipient_restricted'; end if;
    end if;
  end loop;
  if p_id is null then
    insert into public.family_onboarding_emails (bill_payer_id, step, recipients, sections_off, settling, include_fees, created_by, updated_by)
    values (p_bill_payer_id, p_step, p_recipients, coalesce(p_sections_off, '[]'::jsonb), coalesce(p_settling, '{}'::jsonb), coalesce(p_include_fees, true), auth.uid(), auth.uid())
    returning id into v_id;
  else
    select * into e from public.family_onboarding_emails where id = p_id for update;
    if not found then raise exception 'onboarding_not_found'; end if;
    if e.status <> 'draft' then raise exception 'onboarding_not_draft'; end if;
    if e.bill_payer_id <> p_bill_payer_id or e.step <> p_step then raise exception 'onboarding_not_found'; end if;
    if p_expected_version is not null and e.version <> p_expected_version then raise exception 'onboarding_changed_elsewhere'; end if;
    update public.family_onboarding_emails
       set recipients = p_recipients, sections_off = coalesce(p_sections_off, '[]'::jsonb), settling = coalesce(p_settling, '{}'::jsonb),
           include_fees = coalesce(p_include_fees, true), version = e.version + 1, updated_at = now(), updated_by = auth.uid()
     where id = p_id;
    v_id := p_id;
    -- A draft's children can change: ones taken out are freed for another email.
    update public.family_onboarding_email_children set active = false where onboarding_email_id = v_id and active and not (child_id = any(p_child_ids));
  end if;
  foreach v_child in array p_child_ids loop
    if exists (select 1 from public.family_onboarding_email_children where child_id = v_child and step = p_step and active and onboarding_email_id <> v_id) then
      raise exception 'onboarding_child_already_included';
    end if;
    insert into public.family_onboarding_email_children (onboarding_email_id, child_id, step, active) values (v_id, v_child, p_step, true)
    on conflict (onboarding_email_id, child_id) do update set active = true;
  end loop;
  return v_id;
end $$;

-- Cancel an email that hasn't been sent: kept with the reason; its children are freed.
create or replace function public.family_onboarding_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'onboarding_reason_required'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.status in ('sent', 'cancelled') then raise exception 'onboarding_not_cancellable'; end if;
  update public.family_onboarding_emails set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = left(btrim(p_reason), 300), updated_at = now(), updated_by = auth.uid() where id = p_id;
  update public.family_onboarding_email_children set active = false where onboarding_email_id = p_id;
end $$;

-- Whether a staff member appears in "Meet your teachers".
create or replace function public.staff_family_email_set(p_staff_id uuid, p_show boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  update public.staff set show_in_family_emails = coalesce(p_show, false) where id = p_staff_id;
  if not found then raise exception 'onboarding_no_staff'; end if;
end $$;

revoke all on function public.family_onboarding_save(uuid, uuid, text, uuid[], jsonb, jsonb, jsonb, boolean, integer) from public, anon;
revoke all on function public.family_onboarding_cancel(uuid, text) from public, anon;
revoke all on function public.staff_family_email_set(uuid, boolean) from public, anon;
grant execute on function public.family_onboarding_save(uuid, uuid, text, uuid[], jsonb, jsonb, jsonb, boolean, integer) to authenticated;
grant execute on function public.family_onboarding_cancel(uuid, text) to authenticated;
grant execute on function public.staff_family_email_set(uuid, boolean) to authenticated;

-- The template (management, like other templates). Placeholder wording until Ethan's final text.
insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'welcome_design',
  'Welcome to Beach Kids (design)',
  'everyday',
  'star',
  'Welcome to Beach Kids, {{welcome_names}}!',
  'WELCOME TO BEACH KIDS
{{welcome_names}}!

KIA ORA {{greeting_names}},

We’re so happy {{welcome_names}} {{is_are}} joining us at {{centre_name}}. Here’s everything you need to know before {{your_child}} {{starts_start}}.

STARTING AT BEACH KIDS

Olivia (Tainui)
Starts Monday 2 February 2026
Monday: 8:30am to 3:00pm
Wednesday: 8:00am to 5:30pm
Settling visits:
Tuesday 27 January, 9:30am to 11:00am

Archie (Pukewa)
Starts Monday 9 February 2026
Monday: 8:30am to 3:00pm

MEET YOUR TEACHERS

Tainui (Olivia)
Sample Teacher, Head teacher
Sample Kaiako, Kaiako

Pukewa (Archie)
Sample Teacher, Kaiako

SETTLING IN AND FREE VISITS

[Wording to come: settling in and free visits.]

WHAT TO PACK

[Wording to come: what to pack.]

LUNCHBOXES

[Wording to come: lunchbox requirements.]

AN EGG-FREE AND NUT-FREE CENTRE

[Wording to come: the egg-free and nut-free reminder.]

SIGNING IN AND OUT

Please sign {{your_child}} in and out on the tablet in the foyer each day. Every adult who drops off or collects will have their own personal code. We’ll give you yours separately, and it’s never sent in a shared email.

STORYPARK AND DAILY CARE UPDATES

[Wording to come: Storypark and daily care updates.]

HOW WE RECORD LEARNING, SLEEPS AND ROUTINE CARE

[Wording to come: how learning, sleeps and routine care are recorded.]

FEES AND INVOICING

Olivia
Booked hours a week: 16 hours
20 Hours ECE: 12 hours
Chargeable hours: 4 hours
Weekly fee: $28.00

Archie
Booked hours a week: 6.5 hours
Chargeable hours: 6.5 hours
Sibling discount: −$4.55
Weekly fee: $40.95

From 2 February: $28.00 a week
From 9 February: $68.95 a week
Payment reference: BK1234

Sample figures. Each family''s own fees are filled in from their fee agreement when the email is prepared.

[Wording to come: how invoicing works.]

WORK AND INCOME AND FAMILYBOOST

[Wording to come: Work and Income and FamilyBoost.]

ABSENCES AND HOLIDAYS

[Wording to come: reporting absences and holidays.]

EMERGENCY CONTACTS AND COLLECTION

[Wording to come: emergency contacts and authorised collection.]

MEDICAL INFORMATION, ALLERGIES AND PERMISSIONS

[Wording to come: medical information, allergies and permissions.]

PARENT HANDBOOK AND POLICIES

[Wording to come: the parent handbook and policies.]

CONTACT US

[Wording to come: centre contact details.]

We can’t wait to meet {{welcome_names}}.

Ngā mihi nui,
Amy, Ethan and the Beach Kids team',
  true,
  310,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"wel-logo","type":"logo","width":120,"align":"center"},{"id":"wel-banner","type":"banner","art":{"builtin":"sunrise"},"tint":"#ece6f3","kicker":"Welcome to Beach Kids","title":"{{welcome_names}}!"},{"id":"wel-greeting","type":"heading","html":"Kia ora {{greeting_names}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-intro","type":"text","html":"<p>We’re so happy {{welcome_names}} {{is_are}} joining us at {{centre_name}}. Here’s everything you need to know before {{your_child}} {{starts_start}}.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-enrolment","type":"heading","html":"Starting at Beach Kids","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-cards","type":"welcome","part":"cards"},{"id":"wel-s-teachers","type":"heading","html":"Meet your teachers","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-teachers","type":"welcome","part":"teachers"},{"id":"wel-s-settling","type":"heading","html":"Settling in and free visits","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-settling","type":"text","html":"<p><em>[Wording to come: settling in and free visits.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-pack","type":"heading","html":"What to pack","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-pack","type":"text","html":"<p><em>[Wording to come: what to pack.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-lunch","type":"heading","html":"Lunchboxes","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-lunch","type":"text","html":"<p><em>[Wording to come: lunchbox requirements.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-eggnut","type":"heading","html":"An egg-free and nut-free centre","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-eggnut","type":"text","html":"<p><em>[Wording to come: the egg-free and nut-free reminder.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-signin","type":"heading","html":"Signing in and out","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-signin","type":"text","html":"<p>Please sign {{your_child}} in and out on the tablet in the foyer each day. Every adult who drops off or collects will have their own personal code. We’ll give you yours separately, and it’s never sent in a shared email.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-storypark","type":"heading","html":"Storypark and daily care updates","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-storypark","type":"text","html":"<p><em>[Wording to come: Storypark and daily care updates.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-records","type":"heading","html":"How we record learning, sleeps and routine care","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-records","type":"text","html":"<p><em>[Wording to come: how learning, sleeps and routine care are recorded.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-fees","type":"heading","html":"Fees and invoicing","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-fees","type":"welcome","part":"fees"},{"id":"wel-invoicing","type":"text","html":"<p><em>[Wording to come: how invoicing works.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-winz","type":"heading","html":"Work and Income and FamilyBoost","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-winz","type":"text","html":"<p><em>[Wording to come: Work and Income and FamilyBoost.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-absences","type":"heading","html":"Absences and holidays","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-absences","type":"text","html":"<p><em>[Wording to come: reporting absences and holidays.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-contacts","type":"heading","html":"Emergency contacts and collection","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-contacts","type":"text","html":"<p><em>[Wording to come: emergency contacts and authorised collection.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-medical","type":"heading","html":"Medical information, allergies and permissions","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-medical","type":"text","html":"<p><em>[Wording to come: medical information, allergies and permissions.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-policies","type":"heading","html":"Parent handbook and policies","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-policies","type":"text","html":"<p><em>[Wording to come: the parent handbook and policies.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-s-contact","type":"heading","html":"Contact us","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"wel-contact","type":"text","html":"<p><em>[Wording to come: centre contact details.]</em></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"wel-closing","type":"text","html":"<p>We can’t wait to meet {{welcome_names}}.</p><p>Ngā mihi nui,<br><strong>Amy, Ethan and the Beach Kids team</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}}]}'::jsonb,
  'Everything you need to know before {{your_child}} {{starts_start}} with us.'
)
on conflict (key) do nothing;
