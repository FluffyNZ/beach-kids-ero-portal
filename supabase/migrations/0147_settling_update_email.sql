-- 0147: Updated settling visits email.
-- Run after 0146.
--
-- When a family's settling visits change after their welcome email, a
-- manager can prepare a short "updated settling visits" email in the same
-- design, check it, send a test to themselves, and approve and send it.
-- Never sent automatically. It uses the welcome's existing records and
-- safety checks (who it can go to, restrictions, one copy per person,
-- copies kept and locked), with these changes only:
--   * a new onboarding step, "settling_update", allowed in the table and in
--     family_onboarding_save (the function is otherwise exactly as before);
--   * family_onboarding_begin_send accepts it, and refuses a sign-in code
--     for it (an update never carries one);
--   * once an update is sent (family_onboarding_finish or _close), its
--     children are freed so a later update can be made. A child can still
--     be in only one unsent update at a time, so duplicates can't be made.
--     The welcome itself works exactly as before.
-- Nothing existing is changed or removed. Safe to run more than once.

alter table public.family_onboarding_emails drop constraint if exists family_onboarding_emails_step_check;
alter table public.family_onboarding_emails add constraint family_onboarding_emails_step_check
  check (step in ('after_first_visit', 'enrolment_confirmed', 'two_days_before', 'end_first_week', 'four_week_review', 'settling_update'));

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
  if p_step is null or p_step not in ('after_first_visit', 'enrolment_confirmed', 'two_days_before', 'end_first_week', 'four_week_review', 'settling_update') then raise exception 'onboarding_bad_step'; end if;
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

create or replace function public.family_onboarding_begin_send(p_id uuid, p_expected_version integer, p_code_recipient text) returns text
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_code text := nullif(lower(btrim(coalesce(p_code_recipient, ''))), '');
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.step not in ('enrolment_confirmed', 'settling_update') then raise exception 'onboarding_bad_step'; end if;
  -- An updated visits email never carries a sign-in code.
  if e.step = 'settling_update' and v_code is not null then raise exception 'onboarding_bad_recipient'; end if;
  -- The person a code goes to must be one of this welcome's recipients.
  if v_code is not null and not exists (select 1 from jsonb_array_elements(e.recipients) r where lower(btrim(r->>'email')) = v_code) then
    raise exception 'onboarding_bad_recipient';
  end if;
  if e.status = 'draft' then
    if p_expected_version is null or e.version <> p_expected_version then raise exception 'onboarding_changed_elsewhere'; end if;
    update public.family_onboarding_emails
       set status = 'approved', approved_at = now(), approved_by = auth.uid(), code_recipient = v_code, updated_at = now(), updated_by = auth.uid()
     where id = p_id;
    return 'draft';
  elsif e.status = 'approved' then
    -- Trying the failed copies again. Who the code belongs to can't change part-way through.
    if v_code is not null and e.code_recipient is not null and v_code <> e.code_recipient then raise exception 'onboarding_bad_recipient'; end if;
    return 'approved';
  end if;
  raise exception 'onboarding_not_sendable';
end $$;

create or replace function public.family_onboarding_finish(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_recipients integer;
  v_sent integer;
  v_live integer;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.status <> 'approved' then return e.status; end if;
  select count(distinct lower(btrim(r->>'email'))) into v_recipients from jsonb_array_elements(e.recipients) r;
  select count(distinct lower(btrim(m.recipient_email))) filter (where m.status = 'sent'),
         count(*) filter (where m.status in ('sent', 'sending'))
    into v_sent, v_live
    from public.email_messages m where m.onboarding_email_id = p_id;
  if v_recipients > 0 and v_sent >= v_recipients then
    update public.family_onboarding_emails set status = 'sent', sent_at = now(), updated_at = now() where id = p_id;
    -- Once sent, an updated visits email frees its children for a later update (the welcome keeps them).
    if e.step = 'settling_update' then update public.family_onboarding_email_children set active = false where onboarding_email_id = p_id; end if;
    return 'sent';
  elsif v_live = 0 then
    -- Nothing went: back to a draft so it can be fixed and sent again.
    update public.family_onboarding_emails set status = 'draft', approved_at = null, approved_by = null, code_recipient = null, version = e.version + 1, updated_at = now() where id = p_id;
    return 'draft';
  end if;
  return 'approved';
end $$;

create or replace function public.family_onboarding_close(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.status <> 'approved' then raise exception 'onboarding_not_sendable'; end if;
  if exists (select 1 from public.email_messages m where m.onboarding_email_id = p_id and m.status = 'sending') then raise exception 'onboarding_still_sending'; end if;
  if not exists (select 1 from public.email_messages m where m.onboarding_email_id = p_id and m.status = 'sent') then raise exception 'onboarding_nothing_sent'; end if;
  update public.family_onboarding_emails set status = 'sent', sent_at = now(), updated_at = now(), updated_by = auth.uid() where id = p_id;
  if e.step = 'settling_update' then update public.family_onboarding_email_children set active = false where onboarding_email_id = p_id; end if;
end $$;
