-- 0143_welcome_email_sending.sql
--
-- "Welcome to Beach Kids" email, stage 2: approving and sending.
--
--   1. family_onboarding_emails gains approved_at / approved_by / sent_at, and
--      code_recipient: WHICH adult's copy carried a personal sign-in code (their
--      email address only). The code itself has no column anywhere and is never
--      stored: the saved copy of that email shows dots in its place.
--   2. One delivery per person: a second email for the same welcome and the
--      same address is refused by the database unless the first one failed. This
--      is what stops a double click sending twice.
--   3. family_onboarding_begin_send: a manager or admin approves a draft
--      exactly as saved (the version must match) and sending starts. Calling it
--      again on one that's already approved only allows the copies that failed
--      to be tried again.
--   4. family_onboarding_finish: works out from the delivery records whether
--      every copy went (sent), none did (back to a draft so it can be fixed), or
--      some did (stays approved so the rest can be tried again).
--   5. family_onboarding_close: finish a partly sent welcome without the copies
--      that failed.
--   6. family_onboarding_cancel now refuses once any copy has been sent, so a
--      family can't be sent a second welcome by mistake.
--
--   7. One person's copy of a welcome, as it sits in Email history, is a record
--      and not a draft. It can only be created for an approved welcome, for one
--      of that welcome's recipients, as "sending". After that only its outcome
--      can be written (sent or failed): its address, wording and link to the
--      welcome can't be changed, a failed copy can't be flipped back to be
--      resent from the Email screens (trying again makes a new copy, through
--      the welcome's own checks), and it can't be deleted or scheduled.
--
-- Nothing here sends an email: sending is done by Earlydesk itself when a
-- manager presses Approve & send. Nothing is deleted. Safe to run twice.

alter table public.family_onboarding_emails add column if not exists approved_at timestamptz;
alter table public.family_onboarding_emails add column if not exists approved_by uuid;
alter table public.family_onboarding_emails add column if not exists sent_at timestamptz;
alter table public.family_onboarding_emails add column if not exists code_recipient text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'family_onboarding_emails_code_recipient_len') then
    alter table public.family_onboarding_emails add constraint family_onboarding_emails_code_recipient_len check (code_recipient is null or (length(code_recipient) <= 320 and code_recipient ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'));
  end if;
end $$;

create unique index if not exists email_messages_one_per_onboarding_recipient
  on public.email_messages (onboarding_email_id, lower(btrim(recipient_email)))
  where onboarding_email_id is not null and status <> 'failed';

create or replace function public.family_onboarding_begin_send(p_id uuid, p_expected_version integer, p_code_recipient text) returns text
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_code text := nullif(lower(btrim(coalesce(p_code_recipient, ''))), '');
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.step <> 'enrolment_confirmed' then raise exception 'onboarding_bad_step'; end if;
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
end $$;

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
  -- Once anyone has been sent their copy (or one is on its way) the children stay with this welcome.
  if exists (select 1 from public.email_messages m where m.onboarding_email_id = p_id and m.status in ('sent', 'sending')) then raise exception 'onboarding_not_cancellable'; end if;
  update public.family_onboarding_emails set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = left(btrim(p_reason), 300), updated_at = now(), updated_by = auth.uid() where id = p_id;
  update public.family_onboarding_email_children set active = false where onboarding_email_id = p_id;
end $$;

create or replace function public.email_messages_welcome_copy_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.onboarding_email_id is not null then raise exception 'welcome_copy_kept'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.onboarding_email_id is not null then
      if new.status <> 'sending' or new.scheduled_for is not null then raise exception 'welcome_copy_locked'; end if;
      if not exists (
        select 1 from public.family_onboarding_emails e
         where e.id = new.onboarding_email_id and e.status = 'approved'
           and exists (select 1 from jsonb_array_elements(e.recipients) r where lower(btrim(r->>'email')) = lower(btrim(new.recipient_email)))
      ) then raise exception 'welcome_copy_locked'; end if;
    end if;
    return new;
  end if;
  -- An ordinary email can't be turned into a welcome copy.
  if old.onboarding_email_id is null then
    if new.onboarding_email_id is not null then raise exception 'welcome_copy_locked'; end if;
    return new;
  end if;
  if new.onboarding_email_id is distinct from old.onboarding_email_id
     or new.recipient_email is distinct from old.recipient_email
     or new.recipient_name is distinct from old.recipient_name
     or new.subject is distinct from old.subject
     or new.body is distinct from old.body
     or new.preview_text is distinct from old.preview_text
     or new.design is distinct from old.design
     or new.attachments is distinct from old.attachments
     or new.template_key is distinct from old.template_key
     or new.scheduled_for is not null
  then raise exception 'welcome_copy_locked'; end if;
  -- Only the outcome of the one send: sending -> sent, or sending -> failed.
  if new.status is distinct from old.status and not (old.status = 'sending' and new.status in ('sent', 'failed')) then
    raise exception 'welcome_copy_locked';
  end if;
  return new;
end $$;

drop trigger if exists trg_email_messages_welcome_copy_guard on public.email_messages;
create trigger trg_email_messages_welcome_copy_guard
  before insert or update or delete on public.email_messages
  for each row execute function public.email_messages_welcome_copy_guard();

revoke all on function public.email_messages_welcome_copy_guard() from public, anon, authenticated;
revoke all on function public.family_onboarding_begin_send(uuid, integer, text) from public, anon;
revoke all on function public.family_onboarding_finish(uuid) from public, anon;
revoke all on function public.family_onboarding_close(uuid) from public, anon;
revoke all on function public.family_onboarding_cancel(uuid, text) from public, anon;
grant execute on function public.family_onboarding_begin_send(uuid, integer, text) to authenticated;
grant execute on function public.family_onboarding_finish(uuid) to authenticated;
grant execute on function public.family_onboarding_close(uuid) to authenticated;
grant execute on function public.family_onboarding_cancel(uuid, text) to authenticated;
