-- 0096: staff logins. What each kind of login can reach, enforced by the
-- database itself (not just hidden in the menus).
--
-- Run 0095 first, on its own, then this.
--
-- FOR THE LOGIN THAT EXISTS TODAY: nothing changes. An "admin" login keeps
-- everything it has now. ("manager" keeps what a manager has now.)
--
-- THREE KINDS OF LOGIN
--   admin, manager  "management" — the whole of Earlydesk, as today.
--   kaiako          teaching staff. Only works once it is linked to a current
--                   staff member (done in Settings → Users & access). If that
--                   person is later marked as a former staff member, or their
--                   sign-in is turned off in Settings, the login stops seeing
--                   anything straight away.
--
-- WHAT A KAIAKO LOGIN CAN SEE (read only)
--   Children who are enrolled now: name, date of birth, room, photo, sunblock
--   and dietary notes — through a cut-down list (children_daily), not the full
--   record. Their contacts: names, relationship, phone numbers and the
--   pick-up flags (child_contacts_daily) — no email or postal address, and no
--   phone number for a person marked Forbidden Access. Allergies, access
--   restrictions (not the private background notes), permissions, booked
--   sessions. Rooms, APPROVED roster weeks (never a draft), calendar events
--   (not the calendar's notes), opening hours and closures. A staff directory
--   of names, job titles, rooms and photos only. Who is on leave, as dates only.
-- WHAT A KAIAKO LOGIN CAN DO
--   Ask for leave for themselves, and withdraw a request that hasn't been
--   decided — through two functions that check it's theirs.
--   Health & Safety records, tasks and stock lists stay open to every staff
--   login in the database, as today; the app doesn't show them to kaiako yet.
-- WHAT A KAIAKO LOGIN CAN'T REACH
--   Fees, invoices, payments, family accounts, WINZ, Xero, finance; emails,
--   enquiries, marketing; the full child and contact records (address, email,
--   fee rate, NSN); staff pay, tax codes, dates of birth, phone numbers,
--   documents, notes, qualifications, inductions, growth, availability; other
--   people's leave details; evidence, policies, the ERO review, learning
--   stories; and the files behind those.
--
-- ALSO FIXED
--   * A new account used to start as "admin". It now starts as "kaiako" with
--     no staff link, which can see nothing until an admin sets it up.
--   * Most records were readable by "anyone signed in". They now need a real
--     Earlydesk login (management, or a kaiako linked to a current staff member).
--   * Sign-in can be turned off for one account (a new on/off switch on the
--     account), which takes effect at once.
--
-- No rows are changed or deleted (existing accounts stay switched on).
-- Safe to run twice.
--
-- Supabase's advisor will list the five new views as "security definer
-- views". That is deliberate: each is the safe slice of a table a kaiako login
-- can't open directly, and each checks the login before returning anything.

-- ---------------------------------------------------------------------------
-- 1. Accounts: least access by default, and a link to the staff member.
-- ---------------------------------------------------------------------------
alter table public.profiles alter column role set default 'kaiako';
alter table public.profiles add column if not exists staff_id uuid references public.staff(id) on delete set null;
alter table public.profiles add column if not exists active boolean not null default true;
create unique index if not exists profiles_staff_id_key on public.profiles (staff_id) where staff_id is not null;
comment on column public.profiles.staff_id is 'The staff member this login belongs to. Set in Settings → Users & access.';
comment on column public.profiles.active is 'False once sign-in has been turned off in Settings → Users & access: the login then sees nothing, straight away.';

-- Only Earlydesk itself (Settings → Users & access, admins only) can change
-- an account's access level, which staff member it belongs to, or whether
-- it is switched on.
create or replace function public.profiles_lock_role()
returns trigger
language plpgsql
as $function$
begin
  if (new.role is distinct from old.role or new.staff_id is distinct from old.staff_id or new.active is distinct from old.active)
     and current_user not in ('postgres', 'supabase_admin', 'service_role')
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '') <> 'service_role' then
    raise exception 'An account''s access level, staff link and on/off switch can only be changed by an Earlydesk administrator.'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 2. The three questions every rule below asks.
-- ---------------------------------------------------------------------------
create or replace function public.is_management()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text in ('admin', 'manager'));
$function$;

create or replace function public.is_staff_login()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid()
      and p.active
      and (p.role::text in ('admin', 'manager')
           or exists (select 1 from staff s where s.id = p.staff_id and s.status = 'active'))
  );
$function$;

create or replace function public.my_staff_id()
returns uuid
language sql
stable security definer
set search_path to 'public'
as $function$
  select p.staff_id from profiles p join staff s on s.id = p.staff_id and s.status = 'active' where p.id = auth.uid() and p.active;
$function$;

-- The three existing admin-only checks (NSNs, fee payments, managing stock
-- lists) are unchanged except that a switched-off account no longer passes.
create or replace function public.is_enrolment_manager()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin');
$function$;

create or replace function public.is_fees_approver()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin');
$function$;

create or replace function public.stock_is_manager()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin');
$function$;

revoke all on function public.is_management() from public, anon;
revoke all on function public.is_staff_login() from public, anon;
revoke all on function public.my_staff_id() from public, anon;
grant execute on function public.is_management() to authenticated, service_role;
grant execute on function public.is_staff_login() to authenticated, service_role;
grant execute on function public.my_staff_id() to authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 3. Management only (admin and manager logins). Was: anyone signed in.
-- ---------------------------------------------------------------------------
drop policy if exists bill_payers_all_authenticated on public.bill_payers;
drop policy if exists bill_payers_management on public.bill_payers;
create policy bill_payers_management on public.bill_payers for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists invoices_all_authenticated on public.invoices;
drop policy if exists invoices_management on public.invoices;
create policy invoices_management on public.invoices for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists invoice_line_items_all_authenticated on public.invoice_line_items;
drop policy if exists invoice_line_items_management on public.invoice_line_items;
create policy invoice_line_items_management on public.invoice_line_items for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_winz_subsidies_all_authenticated on public.child_winz_subsidies;
drop policy if exists child_winz_subsidies_management on public.child_winz_subsidies;
create policy child_winz_subsidies_management on public.child_winz_subsidies for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_weekly_hours_all_authenticated on public.child_weekly_hours;
drop policy if exists child_weekly_hours_management on public.child_weekly_hours;
create policy child_weekly_hours_management on public.child_weekly_hours for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists fee_settings_all_authenticated on public.fee_settings;
drop policy if exists fee_settings_management on public.fee_settings;
create policy fee_settings_management on public.fee_settings for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists fee_weeks_all_authenticated on public.fee_weeks;
drop policy if exists fee_weeks_management on public.fee_weeks;
create policy fee_weeks_management on public.fee_weeks for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists finance_income_all_authenticated on public.finance_income;
drop policy if exists finance_income_management on public.finance_income;
create policy finance_income_management on public.finance_income for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists finance_outgoings_all_authenticated on public.finance_outgoings;
drop policy if exists finance_outgoings_management on public.finance_outgoings;
create policy finance_outgoings_management on public.finance_outgoings for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists xero_connection_all_authenticated on public.xero_connection;
drop policy if exists xero_connection_management on public.xero_connection;
create policy xero_connection_management on public.xero_connection for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists email_messages_all_authenticated on public.email_messages;
drop policy if exists email_messages_management on public.email_messages;
create policy email_messages_management on public.email_messages for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists email_templates_all_authenticated on public.email_templates;
drop policy if exists email_templates_management on public.email_templates;
create policy email_templates_management on public.email_templates for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists family_contacts_all_authenticated on public.family_contacts;
drop policy if exists family_contacts_management on public.family_contacts;
create policy family_contacts_management on public.family_contacts for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists family_enquiries_all_authenticated on public.family_enquiries;
drop policy if exists family_enquiries_management on public.family_enquiries;
create policy family_enquiries_management on public.family_enquiries for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_connections_all_authenticated on public.marketing_connections;
drop policy if exists marketing_connections_management on public.marketing_connections;
create policy marketing_connections_management on public.marketing_connections for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_dismissed_suggestions_all_authenticated on public.marketing_dismissed_suggestions;
drop policy if exists marketing_dismissed_suggestions_management on public.marketing_dismissed_suggestions;
create policy marketing_dismissed_suggestions_management on public.marketing_dismissed_suggestions for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_oauth_pending_all_authenticated on public.marketing_oauth_pending;
drop policy if exists marketing_oauth_pending_management on public.marketing_oauth_pending;
create policy marketing_oauth_pending_management on public.marketing_oauth_pending for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_post_media_all_authenticated on public.marketing_post_media;
drop policy if exists marketing_post_media_management on public.marketing_post_media;
create policy marketing_post_media_management on public.marketing_post_media for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_post_media_children_all_authenticated on public.marketing_post_media_children;
drop policy if exists marketing_post_media_children_management on public.marketing_post_media_children;
create policy marketing_post_media_children_management on public.marketing_post_media_children for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_post_platform_results_all_authenticated on public.marketing_post_platform_results;
drop policy if exists marketing_post_platform_results_management on public.marketing_post_platform_results;
create policy marketing_post_platform_results_management on public.marketing_post_platform_results for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_posts_all_authenticated on public.marketing_posts;
drop policy if exists marketing_posts_management on public.marketing_posts;
create policy marketing_posts_management on public.marketing_posts for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_all_authenticated on public.staff;
drop policy if exists staff_management on public.staff;
create policy staff_management on public.staff for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_documents_all_authenticated on public.staff_documents;
drop policy if exists staff_documents_management on public.staff_documents;
create policy staff_documents_management on public.staff_documents for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_notes_all_authenticated on public.staff_notes;
drop policy if exists staff_notes_management on public.staff_notes;
create policy staff_notes_management on public.staff_notes for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_qualifications_all_authenticated on public.staff_qualifications;
drop policy if exists staff_qualifications_management on public.staff_qualifications;
create policy staff_qualifications_management on public.staff_qualifications for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_growth_cycles_all_authenticated on public.staff_growth_cycles;
drop policy if exists staff_growth_cycles_management on public.staff_growth_cycles;
create policy staff_growth_cycles_management on public.staff_growth_cycles for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_growth_goals_all_authenticated on public.staff_growth_goals;
drop policy if exists staff_growth_goals_management on public.staff_growth_goals;
create policy staff_growth_goals_management on public.staff_growth_goals for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists authenticated_all_staff_inductions on public.staff_inductions;
drop policy if exists staff_inductions_management on public.staff_inductions;
create policy staff_inductions_management on public.staff_inductions for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_checklist_areas_all_authenticated on public.staff_checklist_areas;
drop policy if exists staff_checklist_areas_management on public.staff_checklist_areas;
create policy staff_checklist_areas_management on public.staff_checklist_areas for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_checklist_items_all_authenticated on public.staff_checklist_items;
drop policy if exists staff_checklist_items_management on public.staff_checklist_items;
create policy staff_checklist_items_management on public.staff_checklist_items for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_checklist_status_all_authenticated on public.staff_checklist_status;
drop policy if exists staff_checklist_status_management on public.staff_checklist_status;
create policy staff_checklist_status_management on public.staff_checklist_status for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists staff_availability_all_authenticated on public.staff_availability;
drop policy if exists staff_availability_management on public.staff_availability;
create policy staff_availability_management on public.staff_availability for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists authenticated_all_staff_leave on public.staff_leave;
drop policy if exists staff_leave_management on public.staff_leave;
create policy staff_leave_management on public.staff_leave for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists children_all_authenticated on public.children;
drop policy if exists children_management on public.children;
create policy children_management on public.children for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_contacts_all_authenticated on public.child_contacts;
drop policy if exists child_contacts_management on public.child_contacts;
create policy child_contacts_management on public.child_contacts for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists whanau_people_all_authenticated on public.whanau_people;
drop policy if exists whanau_people_management on public.whanau_people;
create policy whanau_people_management on public.whanau_people for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_access_restriction_private_all_authenticated on public.child_access_restriction_private;
drop policy if exists child_access_restriction_private_management on public.child_access_restriction_private;
create policy child_access_restriction_private_management on public.child_access_restriction_private for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists authenticated_all_centre_notes on public.centre_notes;
drop policy if exists centre_notes_management on public.centre_notes;
create policy centre_notes_management on public.centre_notes for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists evidence_all_authenticated on public.evidence;
drop policy if exists evidence_management on public.evidence;
create policy evidence_management on public.evidence for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists links_all_authenticated on public.evidence_criteria_links;
drop policy if exists evidence_criteria_links_management on public.evidence_criteria_links;
create policy evidence_criteria_links_management on public.evidence_criteria_links for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists assessments_all_authenticated on public.criterion_assessments;
drop policy if exists criterion_assessments_management on public.criterion_assessments;
create policy criterion_assessments_management on public.criterion_assessments for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists policies_all_authenticated on public.policies;
drop policy if exists policies_management on public.policies;
create policy policies_management on public.policies for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists policy_reviews_all_authenticated on public.policy_reviews;
drop policy if exists policy_reviews_management on public.policy_reviews;
create policy policy_reviews_management on public.policy_reviews for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists policy_versions_all_authenticated on public.policy_versions;
drop policy if exists policy_versions_management on public.policy_versions;
create policy policy_versions_management on public.policy_versions for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_stories_all_authenticated on public.learning_stories;
drop policy if exists learning_stories_management on public.learning_stories;
create policy learning_stories_management on public.learning_stories for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_story_children_all_authenticated on public.learning_story_children;
drop policy if exists learning_story_children_management on public.learning_story_children;
create policy learning_story_children_management on public.learning_story_children for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_story_media_all_authenticated on public.learning_story_media;
drop policy if exists learning_story_media_management on public.learning_story_media;
create policy learning_story_media_management on public.learning_story_media for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_story_status_history_all_authenticated on public.learning_story_status_history;
drop policy if exists learning_story_status_history_management on public.learning_story_status_history;
create policy learning_story_status_history_management on public.learning_story_status_history for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_story_tags_all_authenticated on public.learning_story_tags;
drop policy if exists learning_story_tags_management on public.learning_story_tags;
create policy learning_story_tags_management on public.learning_story_tags for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_tag_sets_all_authenticated on public.learning_tag_sets;
drop policy if exists learning_tag_sets_management on public.learning_tag_sets;
create policy learning_tag_sets_management on public.learning_tag_sets for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists learning_tags_all_authenticated on public.learning_tags;
drop policy if exists learning_tags_management on public.learning_tags;
create policy learning_tags_management on public.learning_tags for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists checklist_items_all_authenticated on public.beachkids_checklist_items;
drop policy if exists beachkids_checklist_items_management on public.beachkids_checklist_items;
create policy beachkids_checklist_items_management on public.beachkids_checklist_items for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));

-- ---------------------------------------------------------------------------
-- 4. Any staff login (management, or a kaiako linked to a current staff member).
--    Same access as today, but no longer open to an account that isn't set up.
-- ---------------------------------------------------------------------------
drop policy if exists accident_illness_records_all_authenticated on public.accident_illness_records;
drop policy if exists accident_illness_records_staff on public.accident_illness_records;
create policy accident_illness_records_staff on public.accident_illness_records for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists actions_all_authenticated on public.actions;
drop policy if exists actions_staff on public.actions;
create policy actions_staff on public.actions for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists emergency_drills_all_authenticated on public.emergency_drills;
drop policy if exists emergency_drills_staff on public.emergency_drills;
create policy emergency_drills_staff on public.emergency_drills for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_hazard_daily_signoffs on public.hazard_check_daily_signoffs;
drop policy if exists hazard_check_daily_signoffs_staff on public.hazard_check_daily_signoffs;
create policy hazard_check_daily_signoffs_staff on public.hazard_check_daily_signoffs for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_hazard_check_items on public.hazard_check_items;
drop policy if exists hazard_check_items_staff on public.hazard_check_items;
create policy hazard_check_items_staff on public.hazard_check_items for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_hazard_checklist_templates on public.hazard_checklist_templates;
drop policy if exists hazard_checklist_templates_staff on public.hazard_checklist_templates;
create policy hazard_checklist_templates_staff on public.hazard_checklist_templates for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_hazard_checks on public.hazard_checks;
drop policy if exists hazard_checks_staff on public.hazard_checks;
create policy hazard_checks_staff on public.hazard_checks for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_hazard_log_entries on public.hazard_log_entries;
drop policy if exists hazard_log_entries_staff on public.hazard_log_entries;
create policy hazard_log_entries_staff on public.hazard_log_entries for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_stock_items on public.stock_items;
drop policy if exists stock_items_staff on public.stock_items;
create policy stock_items_staff on public.stock_items for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_stock_orders on public.stock_orders;
drop policy if exists stock_orders_staff on public.stock_orders;
create policy stock_orders_staff on public.stock_orders for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_stock_products on public.stock_products;
drop policy if exists stock_products_staff on public.stock_products;
create policy stock_products_staff on public.stock_products for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
drop policy if exists authenticated_all_stock_suppliers on public.stock_suppliers;
drop policy if exists stock_suppliers_staff on public.stock_suppliers;
create policy stock_suppliers_staff on public.stock_suppliers for all to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));

-- ---------------------------------------------------------------------------
-- 5. Any staff login can read; only management can change.
-- ---------------------------------------------------------------------------
drop policy if exists child_allergies_all_authenticated on public.child_allergies;
drop policy if exists child_allergies_read on public.child_allergies;
drop policy if exists child_allergies_manage on public.child_allergies;
create policy child_allergies_read on public.child_allergies for select to authenticated using ((select public.is_staff_login()));
create policy child_allergies_manage on public.child_allergies for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_access_restrictions_all_authenticated on public.child_access_restrictions;
drop policy if exists child_access_restrictions_read on public.child_access_restrictions;
drop policy if exists child_access_restrictions_manage on public.child_access_restrictions;
create policy child_access_restrictions_read on public.child_access_restrictions for select to authenticated using ((select public.is_staff_login()));
create policy child_access_restrictions_manage on public.child_access_restrictions for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists child_enrolled_schedule_all_authenticated on public.child_enrolled_schedule;
drop policy if exists child_enrolled_schedule_read on public.child_enrolled_schedule;
drop policy if exists child_enrolled_schedule_manage on public.child_enrolled_schedule;
create policy child_enrolled_schedule_read on public.child_enrolled_schedule for select to authenticated using ((select public.is_staff_login()));
create policy child_enrolled_schedule_manage on public.child_enrolled_schedule for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists roster_rooms_all_authenticated on public.roster_rooms;
drop policy if exists roster_rooms_read on public.roster_rooms;
drop policy if exists roster_rooms_manage on public.roster_rooms;
create policy roster_rooms_read on public.roster_rooms for select to authenticated using ((select public.is_staff_login()));
create policy roster_rooms_manage on public.roster_rooms for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists authenticated_all_centre_events on public.centre_events;
drop policy if exists centre_events_read on public.centre_events;
drop policy if exists centre_events_manage on public.centre_events;
create policy centre_events_read on public.centre_events for select to authenticated using ((select public.is_staff_login()));
create policy centre_events_manage on public.centre_events for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists marketing_settings_all_authenticated on public.marketing_settings;
drop policy if exists marketing_settings_read on public.marketing_settings;
drop policy if exists marketing_settings_manage on public.marketing_settings;
create policy marketing_settings_read on public.marketing_settings for select to authenticated using ((select public.is_staff_login()));
create policy marketing_settings_manage on public.marketing_settings for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));

-- The roster: management sees and changes everything. A kaiako sees a week
-- only once it has been approved — never a draft.
drop policy if exists roster_weeks_all_authenticated on public.roster_weeks;
drop policy if exists roster_weeks_read on public.roster_weeks;
drop policy if exists roster_weeks_manage on public.roster_weeks;
drop policy if exists roster_shifts_all_authenticated on public.roster_shifts;
drop policy if exists roster_shifts_read on public.roster_shifts;
drop policy if exists roster_shifts_manage on public.roster_shifts;
create policy roster_weeks_manage on public.roster_weeks for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
create policy roster_weeks_read on public.roster_weeks for select to authenticated using ((select public.is_staff_login()) and status = 'approved');
create policy roster_shifts_manage on public.roster_shifts for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
create policy roster_shifts_read on public.roster_shifts for select to authenticated using ((select public.is_staff_login()) and exists (select 1 from public.roster_weeks w where w.id = roster_shifts.week_id and w.status = 'approved'));

-- ---------------------------------------------------------------------------
-- 6. Single rules tightened in place (same name, new condition).
-- ---------------------------------------------------------------------------
alter policy profiles_select_authenticated on public.profiles to authenticated using ((id = (select auth.uid()) or (select public.is_management())));
alter policy sections_select_authenticated on public.ero_sections to authenticated using ((select public.is_staff_login()));
alter policy criteria_select_authenticated on public.ero_criteria to authenticated using ((select public.is_staff_login()));
alter policy activity_select_authenticated on public.activity_log to authenticated using ((select public.is_management()));
alter policy activity_insert_authenticated on public.activity_log to authenticated with check ((select public.is_staff_login()));
alter policy scheduled_job_runs_read_authenticated on public.scheduled_job_runs to authenticated using ((select public.is_management()));
alter policy child_permission_events_select on public.child_permission_events to authenticated using ((select public.is_staff_login()));
alter policy child_permission_events_insert on public.child_permission_events to authenticated with check ((select public.is_management()));
alter policy child_permission_purposes_select on public.child_permission_purposes to authenticated using ((select public.is_staff_login()));
alter policy child_permission_purposes_update on public.child_permission_purposes to authenticated using ((select public.is_management())) with check ((select public.is_management()));
alter policy child_fee_agreements_read on public.child_fee_agreements to authenticated using ((select public.is_management()));
alter policy child_fee_waivers_read on public.child_fee_waivers to authenticated using ((select public.is_management()));
alter policy fee_payment_allocations_read on public.fee_payment_allocations to authenticated using ((select public.is_management()));
alter policy fee_payment_approvals_read on public.fee_payment_approvals to authenticated using ((select public.is_management()));
alter policy child_booking_versions_read on public.child_booking_versions to authenticated using ((select public.is_management()));
alter policy stock_categories_read on public.stock_categories to authenticated using ((select public.is_staff_login()));
alter policy stock_locations_read on public.stock_locations to authenticated using ((select public.is_staff_login()));
alter policy stock_count_items_read on public.stock_count_items to authenticated using ((select public.is_staff_login()));
alter policy stock_count_item_locations_read on public.stock_count_item_locations to authenticated using ((select public.is_staff_login()));
alter policy stocktakes_read on public.stocktakes to authenticated using ((select public.is_staff_login()));
alter policy stocktake_lines_read on public.stocktake_lines to authenticated using ((select public.is_staff_login()));
alter policy stocktake_order_additions_read on public.stocktake_order_additions to authenticated using ((select public.is_staff_login()));
alter policy stocktakes_insert on public.stocktakes to authenticated with check ((select public.is_staff_login()));
alter policy stocktake_lines_insert on public.stocktake_lines to authenticated with check ((select public.is_staff_login()));
alter policy stocktake_order_additions_insert on public.stocktake_order_additions to authenticated with check ((select public.is_staff_login()));
alter policy stocktakes_update on public.stocktakes to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
alter policy stocktake_lines_update on public.stocktake_lines to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));
alter policy stocktake_order_additions_update on public.stocktake_order_additions to authenticated using ((select public.is_staff_login())) with check ((select public.is_staff_login()));

-- ---------------------------------------------------------------------------
-- 7. Files. Management-only stores; photo stores every staff login can look at
--    but only management can change.
-- ---------------------------------------------------------------------------
drop policy if exists staff_documents_bucket_delete_authenticated on storage.objects;
drop policy if exists staff_documents_bucket_insert_authenticated on storage.objects;
drop policy if exists staff_documents_bucket_select_authenticated on storage.objects;
drop policy if exists staff_documents_bucket_update_authenticated on storage.objects;
drop policy if exists staff_documents_management on storage.objects;
create policy staff_documents_management on storage.objects for all to authenticated using (bucket_id = 'staff-documents' and (select public.is_management())) with check (bucket_id = 'staff-documents' and (select public.is_management()));
drop policy if exists staff_induction_signatures_delete_authenticated on storage.objects;
drop policy if exists staff_induction_signatures_insert_authenticated on storage.objects;
drop policy if exists staff_induction_signatures_select_authenticated on storage.objects;
drop policy if exists staff_induction_signatures_update_authenticated on storage.objects;
drop policy if exists staff_induction_signatures_management on storage.objects;
create policy staff_induction_signatures_management on storage.objects for all to authenticated using (bucket_id = 'staff-induction-signatures' and (select public.is_management())) with check (bucket_id = 'staff-induction-signatures' and (select public.is_management()));
drop policy if exists evidence_bucket_delete_authenticated on storage.objects;
drop policy if exists evidence_bucket_insert_authenticated on storage.objects;
drop policy if exists evidence_bucket_select_authenticated on storage.objects;
drop policy if exists evidence_bucket_update_authenticated on storage.objects;
drop policy if exists evidence_management on storage.objects;
create policy evidence_management on storage.objects for all to authenticated using (bucket_id = 'evidence' and (select public.is_management())) with check (bucket_id = 'evidence' and (select public.is_management()));
drop policy if exists policies_bucket_delete_authenticated on storage.objects;
drop policy if exists policies_bucket_insert_authenticated on storage.objects;
drop policy if exists policies_bucket_select_authenticated on storage.objects;
drop policy if exists policies_bucket_update_authenticated on storage.objects;
drop policy if exists policies_management on storage.objects;
create policy policies_management on storage.objects for all to authenticated using (bucket_id = 'policies' and (select public.is_management())) with check (bucket_id = 'policies' and (select public.is_management()));
drop policy if exists email_attachments_bucket_delete_authenticated on storage.objects;
drop policy if exists email_attachments_bucket_insert_authenticated on storage.objects;
drop policy if exists email_attachments_bucket_select_authenticated on storage.objects;
drop policy if exists email_attachments_management on storage.objects;
create policy email_attachments_management on storage.objects for all to authenticated using (bucket_id = 'email-attachments' and (select public.is_management())) with check (bucket_id = 'email-attachments' and (select public.is_management()));
drop policy if exists child_records_bucket_delete_authenticated on storage.objects;
drop policy if exists child_records_bucket_insert_authenticated on storage.objects;
drop policy if exists child_records_bucket_select_authenticated on storage.objects;
drop policy if exists child_records_management on storage.objects;
create policy child_records_management on storage.objects for all to authenticated using (bucket_id = 'child-records' and (select public.is_management())) with check (bucket_id = 'child-records' and (select public.is_management()));
drop policy if exists learning_story_media_bucket_delete_authenticated on storage.objects;
drop policy if exists learning_story_media_bucket_insert_authenticated on storage.objects;
drop policy if exists learning_story_media_bucket_select_authenticated on storage.objects;
drop policy if exists learning_story_media_bucket_update_authenticated on storage.objects;
drop policy if exists learning_story_media_management on storage.objects;
create policy learning_story_media_management on storage.objects for all to authenticated using (bucket_id = 'learning-story-media' and (select public.is_management())) with check (bucket_id = 'learning-story-media' and (select public.is_management()));
drop policy if exists email_images_bucket_insert_authenticated on storage.objects;
drop policy if exists email_images_bucket_select_authenticated on storage.objects;
drop policy if exists email_images_management on storage.objects;
create policy email_images_management on storage.objects for all to authenticated using (bucket_id = 'email-images' and (select public.is_management())) with check (bucket_id = 'email-images' and (select public.is_management()));
drop policy if exists child_photos_bucket_delete_authenticated on storage.objects;
drop policy if exists child_photos_bucket_insert_authenticated on storage.objects;
drop policy if exists child_photos_bucket_select_authenticated on storage.objects;
drop policy if exists child_photos_bucket_update_authenticated on storage.objects;
drop policy if exists child_photos_manage on storage.objects;
create policy child_photos_manage on storage.objects for all to authenticated using (bucket_id = 'child-photos' and (select public.is_management())) with check (bucket_id = 'child-photos' and (select public.is_management()));
drop policy if exists child_photos_look on storage.objects;
create policy child_photos_look on storage.objects for select to authenticated using (bucket_id = 'child-photos' and (select public.is_staff_login()));
drop policy if exists staff_photos_bucket_delete_authenticated on storage.objects;
drop policy if exists staff_photos_bucket_insert_authenticated on storage.objects;
drop policy if exists staff_photos_bucket_select_authenticated on storage.objects;
drop policy if exists staff_photos_bucket_update_authenticated on storage.objects;
drop policy if exists staff_photos_manage on storage.objects;
create policy staff_photos_manage on storage.objects for all to authenticated using (bucket_id = 'staff-photos' and (select public.is_management())) with check (bucket_id = 'staff-photos' and (select public.is_management()));
drop policy if exists staff_photos_look on storage.objects;
create policy staff_photos_look on storage.objects for select to authenticated using (bucket_id = 'staff-photos' and (select public.is_staff_login()));
drop policy if exists marketing_media_bucket_delete_authenticated on storage.objects;
drop policy if exists marketing_media_bucket_insert_authenticated on storage.objects;
drop policy if exists marketing_media_bucket_update_authenticated on storage.objects;
drop policy if exists marketing_media_manage on storage.objects;
create policy marketing_media_manage on storage.objects for all to authenticated using (bucket_id = 'marketing-media' and (select public.is_management())) with check (bucket_id = 'marketing-media' and (select public.is_management()));
drop policy if exists stock_photos_bucket_delete_authenticated on storage.objects;
drop policy if exists stock_photos_bucket_insert_authenticated on storage.objects;
drop policy if exists stock_photos_bucket_select_authenticated on storage.objects;
drop policy if exists stock_photos_bucket_update_authenticated on storage.objects;
drop policy if exists stock_photos_staff on storage.objects;
create policy stock_photos_staff on storage.objects for all to authenticated using (bucket_id = 'stock-photos' and (select public.is_staff_login())) with check (bucket_id = 'stock-photos' and (select public.is_staff_login()));
-- (Task photos keep their existing rules: tied to the person who took them and the task they belong to.)

-- ---------------------------------------------------------------------------
-- 8. The safe slices a kaiako login reads instead of the full tables.
-- ---------------------------------------------------------------------------
create or replace view public.staff_directory as
  select s.id, s.full_name, s.role, s.status, s.room_id, s.is_relief, s.photo_storage_path
  from public.staff s
  where public.is_staff_login();
comment on view public.staff_directory is 'Names, job titles, rooms and photos only — for every staff login. No pay, tax code, date of birth, phone or emergency contact.';

create or replace view public.children_daily as
  select c.id, c.full_name, c.preferred_name, c.date_of_birth, c.age_years, c.age_months, c.age_as_of,
         c.room_id, c.room_notes, c.status, c.start_date, c.leaving_date, c.photo_storage_path,
         c.uses_own_sunblock, c.sunblock_instructions, c.dietary_preferences, c.allergy_status
  from public.children c
  where c.status = 'active' and public.is_staff_login();
comment on view public.children_daily is 'What staff need day to day about children enrolled now. No address, email, fee rate, family account or notes.';

create or replace view public.child_contacts_daily as
  select k.id, k.child_id, k.person_id, k.full_name, k.relationship,
         case when k.forbidden_access then null else k.phone end as phone,
         case when k.forbidden_access then null else k.alt_phone end as alt_phone,
         k.is_primary_caregiver, k.is_parent_guardian, k.is_emergency_contact, k.can_pick_up,
         k.conditional_access, k.forbidden_access, k.call_priority, k.notes
  from public.child_contacts k
  join public.children c on c.id = k.child_id and c.status = 'active'
  where public.is_staff_login();
comment on view public.child_contacts_daily is 'Who to call and who may collect, for children enrolled now. No email or postal address; no phone number for a Forbidden Access person.';

-- Who is on leave, for the roster: dates only — never the leave type or notes.
create or replace view public.roster_absences as
  select l.id, l.staff_id, l.start_date, l.end_date, l.start_time, l.end_time
  from public.staff_leave l
  where l.status = 'approved'
    and l.leave_type::text not in ('unavailable', 'day_off')
    and public.is_staff_login();
comment on view public.roster_absences is 'Approved leave as dates only, for showing who is away on the roster. Availability notes (not available, day off) are left out.';

-- A kaiako's own leave (without the manager's private notes).
create or replace view public.my_leave as
  select l.id, l.staff_id, l.leave_type, l.status, l.start_date, l.end_date, l.start_time, l.end_time,
         l.notes, l.created_at, l.decided_at
  from public.staff_leave l
  where l.staff_id = public.my_staff_id();
comment on view public.my_leave is 'The signed-in staff member''s own leave.';

revoke all on public.staff_directory, public.children_daily, public.child_contacts_daily, public.roster_absences, public.my_leave from public, anon, authenticated;
grant select on public.staff_directory, public.children_daily, public.child_contacts_daily, public.roster_absences, public.my_leave to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Leave requests: always for yourself, always for a manager to decide.
-- ---------------------------------------------------------------------------
create or replace function public.request_my_leave(p_start date, p_end date, p_type text default 'annual', p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_staff uuid := public.my_staff_id();
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  if v_staff is null then
    raise exception 'This login isn''t linked to a staff member yet. Ask a manager to link it in Settings.' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Choose a first and last day, with the last day on or after the first.' using errcode = '22023';
  end if;
  if p_start < public.nz_today() then
    raise exception 'Leave that has already started needs to be entered by a manager.' using errcode = '22023';
  end if;
  if p_end - p_start > 120 then
    raise exception 'That''s more than four months. Talk to a manager about long leave.' using errcode = '22023';
  end if;
  if p_type is null or p_type not in ('annual', 'unpaid', 'other') then
    raise exception 'Choose annual, unpaid or other leave.' using errcode = '22023';
  end if;
  if exists (
    select 1 from staff_leave
    where staff_id = v_staff and status in ('requested', 'approved')
      and leave_type::text not in ('unavailable', 'day_off')
      and start_date <= p_end and end_date >= p_start
  ) then
    raise exception 'You already have leave requested or approved in those dates.' using errcode = '23505';
  end if;
  insert into staff_leave (staff_id, leave_type, status, start_date, end_date, notes, created_by)
  values (v_staff, p_type::staff_leave_type, 'requested', p_start, p_end,
          nullif(btrim(left(coalesce(p_notes, ''), 500)), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

-- Withdraw your own request, only while it's still waiting for a decision.
create or replace function public.cancel_my_leave(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_staff uuid := public.my_staff_id();
begin
  if v_staff is null then
    return false;
  end if;
  update staff_leave set status = 'cancelled' where id = p_id and staff_id = v_staff and status = 'requested';
  return found;
end;
$function$;

revoke all on function public.request_my_leave(date, date, text, text) from public, anon;
revoke all on function public.cancel_my_leave(uuid) from public, anon;
grant execute on function public.request_my_leave(date, date, text, text) to authenticated;
grant execute on function public.cancel_my_leave(uuid) to authenticated;

