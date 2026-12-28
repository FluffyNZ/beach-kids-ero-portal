-- 0160: Holiday fees (p209): pause weekly fees, no-fee weeks, clearing drafts.
--
-- What it adds:
--   1. fee_pauses: centre-wide periods with no weekly fees, from a Monday
--      until fees are switched back on (resumes_on, the first Monday charged
--      again). Empty after this runs: installing it pauses nothing.
--   2. child_fee_waivers gets a family-facing reason, a private note and a
--      "mention on the next invoice" choice. Existing waivers are unchanged.
--   3. invoices gets cleared_at / cleared_by / cleared_reason / clear_batch_id
--      for drafts cleared in bulk. A cleared draft is voided, never deleted,
--      and keeps its number and lines.
--   4. fee_change_log: who paused, resumed, waived, withdrew or cleared what,
--      when and why, with before and after totals. Append only.
--   5. Guards in the database, so no screen, retry or scheduled job can get
--      round them: in a paused week no invoice can be created, edited,
--      approved, scheduled, claimed for sending or issued; and a draft that
--      still charges a child whose week is waived can't be approved or sent.
--      A send that had already started is allowed to finish.
--   6. Five functions, for admin logins only, that each do their whole job
--      or nothing: fee_pause_start, fee_pause_resume, fee_drafts_clear,
--      fee_no_charge_week, fee_no_charge_withdraw.
--
-- Nothing existing is changed: no invoice, line, payment, credit, fee
-- agreement, booking, attendance or absence row is touched by running this.
-- Safe to run more than once. Needs 0089 (waivers), 0098 (approval) and 0105.

-- 1. Pauses -----------------------------------------------------------------
create table if not exists public.fee_pauses (
  id uuid primary key default gen_random_uuid(),
  starts_on date not null,
  -- The first Monday charged again (not part of the pause). Empty = still paused.
  resumes_on date,
  -- Shown to families, e.g. "Christmas holidays".
  reason text not null,
  -- Staff only.
  internal_note text,
  mention_on_next_invoice boolean not null default true,
  request_key uuid not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resumed_by uuid references public.profiles (id),
  resumed_at timestamptz,
  resume_request_key uuid,
  constraint fee_pauses_request_key unique (request_key),
  constraint fee_pauses_monday check (extract(isodow from starts_on) = 1 and (resumes_on is null or extract(isodow from resumes_on) = 1)),
  constraint fee_pauses_order check (resumes_on is null or resumes_on >= starts_on),
  constraint fee_pauses_reason check (length(btrim(reason)) between 1 and 80),
  constraint fee_pauses_note check (internal_note is null or length(internal_note) <= 500),
  constraint fee_pauses_resumed check ((resumes_on is null) = (resumed_at is null)),
  -- Two pauses never cover the same week.
  constraint fee_pauses_no_overlap exclude using gist (daterange(starts_on, resumes_on, '[)') with &&)
);
create unique index if not exists fee_pauses_one_open on public.fee_pauses ((true)) where resumes_on is null;

alter table public.fee_pauses enable row level security;
drop policy if exists fee_pauses_read on public.fee_pauses;
create policy fee_pauses_read on public.fee_pauses for select to authenticated using ((select public.is_management()));
-- No insert, update or delete policy: changes only through the functions below.

create or replace function public.fee_pauses_locked()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'fee_pause_locked: a pause is kept for the record; resume it instead';
  end if;
  -- The only change ever allowed: closing an open pause, once.
  if old.resumes_on is null and new.resumes_on is not null
     and (new.id, new.starts_on, new.reason, new.internal_note, new.mention_on_next_invoice, new.request_key, new.created_by, new.created_at)
         is not distinct from (old.id, old.starts_on, old.reason, old.internal_note, old.mention_on_next_invoice, old.request_key, old.created_by, old.created_at) then
    return new;
  end if;
  raise exception 'fee_pause_locked: a pause can only be resumed, once';
end $$;
drop trigger if exists trg_fee_pauses_locked on public.fee_pauses;
create trigger trg_fee_pauses_locked before update or delete on public.fee_pauses
  for each row execute function public.fee_pauses_locked();

-- Is this billing week inside a pause? (The same answer for everyone.)
create or replace function public.fee_week_paused(p_week date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from fee_pauses where starts_on <= p_week and (resumes_on is null or p_week < resumes_on));
$$;

-- 2. Waivers: what families see, and what stays private -----------------------
alter table public.child_fee_waivers
  add column if not exists public_reason text,
  add column if not exists internal_note text,
  add column if not exists mention_on_next_invoice boolean not null default false,
  add column if not exists batch_id uuid;
alter table public.child_fee_waivers drop constraint if exists child_fee_waivers_public_reason;
alter table public.child_fee_waivers add constraint child_fee_waivers_public_reason
  check (public_reason is null or length(btrim(public_reason)) between 1 and 80);
alter table public.child_fee_waivers drop constraint if exists child_fee_waivers_internal_note;
alter table public.child_fee_waivers add constraint child_fee_waivers_internal_note
  check (internal_note is null or length(internal_note) <= 500);

-- 3. Cleared drafts -----------------------------------------------------------
alter table public.invoices
  add column if not exists cleared_at timestamptz,
  add column if not exists cleared_by uuid references public.profiles (id),
  add column if not exists cleared_reason text,
  add column if not exists clear_batch_id uuid;
create index if not exists idx_invoices_clear_batch on public.invoices (clear_batch_id) where clear_batch_id is not null;

-- 4. The record of what was done ----------------------------------------------
create table if not exists public.fee_change_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  actor uuid references public.profiles (id),
  action text not null,
  week_start date,
  child_id uuid references public.children (id) on delete set null,
  bill_payer_id uuid references public.bill_payers (id) on delete set null,
  invoice_id uuid references public.invoices (id) on delete set null,
  pause_id uuid references public.fee_pauses (id),
  waiver_id uuid references public.child_fee_waivers (id) on delete set null,
  batch_id uuid,
  reason text,
  before jsonb,
  after jsonb,
  constraint fee_change_log_action check (action in (
    'pause_started', 'pause_resumed', 'no_fee_week', 'no_fee_withdrawn',
    'draft_cleared', 'draft_line_waived', 'draft_line_restored', 'draft_retired'))
);
create index if not exists idx_fee_change_log_at on public.fee_change_log (at desc);
create index if not exists idx_fee_change_log_batch on public.fee_change_log (batch_id) where batch_id is not null;
alter table public.fee_change_log enable row level security;
drop policy if exists fee_change_log_read on public.fee_change_log;
create policy fee_change_log_read on public.fee_change_log for select to authenticated using ((select public.is_management()));

create or replace function public.fee_change_log_locked()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  -- A child, family account, invoice or waiver being removed elsewhere only
  -- blanks its link here; everything else about the entry stays.
  if tg_op = 'UPDATE'
     and (new.id, new.at, new.actor, new.action, new.week_start, new.pause_id, new.batch_id, new.reason, new.before, new.after)
         is not distinct from (old.id, old.at, old.actor, old.action, old.week_start, old.pause_id, old.batch_id, old.reason, old.before, old.after)
     and (new.child_id is null or new.child_id = old.child_id)
     and (new.bill_payer_id is null or new.bill_payer_id = old.bill_payer_id)
     and (new.invoice_id is null or new.invoice_id = old.invoice_id)
     and (new.waiver_id is null or new.waiver_id = old.waiver_id) then
    return new;
  end if;
  raise exception 'fee_change_log_locked: the record of fee changes is never edited';
end $$;
drop trigger if exists trg_fee_change_log_locked on public.fee_change_log;
create trigger trg_fee_change_log_locked before update or delete on public.fee_change_log
  for each row execute function public.fee_change_log_locked();

-- 5. Guards -------------------------------------------------------------------
create or replace function public.invoices_guard_fee_pause()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  towards_owed boolean := false;  -- approving, scheduling, claiming for send, or issuing
  changed boolean := false;       -- anything else that alters what would be charged
begin
  if tg_op = 'INSERT' then
    if new.status <> 'void' and public.fee_week_paused(new.week_start_date) then
      raise exception 'fees_paused: weekly fees are paused for the week of %, so no invoice can be made for it', new.week_start_date;
    end if;
    return new;
  end if;

  if old.status = 'void' and new.status <> 'void' then
    changed := true;
  elsif old.status = 'draft' and new.status <> 'void' then
    towards_owed :=
         (new.approved_at is not null and old.approved_at is null)
      or (new.scheduled_for is not null and new.scheduled_for is distinct from old.scheduled_for)
      or (new.send_claimed_at is not null and new.send_claimed_at is distinct from old.send_claimed_at)
      -- Issued without a send having been started first. (A send that was
      -- already claimed before the pause is allowed to finish: the email has gone.)
      or (new.status <> 'draft' and old.send_claimed_at is null);
    changed :=
         new.subtotal is distinct from old.subtotal
      or new.winz_total is distinct from old.winz_total
      or new.total_due is distinct from old.total_due
      or new.week_start_date is distinct from old.week_start_date
      or new.bill_payer_id is distinct from old.bill_payer_id;
  end if;

  if (towards_owed or changed) and public.fee_week_paused(new.week_start_date) then
    raise exception 'fees_paused: weekly fees are paused for the week of %, so this invoice can''t be changed, approved, scheduled or sent', new.week_start_date;
  end if;

  if towards_owed and exists (
       select 1
         from invoice_line_items l
         join child_fee_waivers w on w.child_id = l.child_id
        where l.invoice_id = new.id
          and w.week_start = new.week_start_date
          and w.revoked_at is null
          and w.kind = 'full'
          and (l.fee_total > 0 or l.parent_pays > 0)) then
    raise exception 'fee_waiver_not_applied: a child on this draft has no fees this week, but the draft still charges them. Recalculate the draft first';
  end if;

  return new;
end $$;
drop trigger if exists trg_invoices_guard_fee_pause on public.invoices;
-- Named to run after trg_invoices_guard_approval, so it sees the approval that trigger leaves.
create trigger trg_invoices_guard_fee_pause before insert or update on public.invoices
  for each row execute function public.invoices_guard_fee_pause();

create or replace function public.invoice_lines_guard_fee_pause()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  v_invoice uuid;
  v_status public.invoice_status;
  v_week date;
begin
  if tg_op = 'DELETE' then v_invoice := old.invoice_id; else v_invoice := new.invoice_id; end if;
  select status, week_start_date into v_status, v_week from invoices where id = v_invoice;
  if found and v_status = 'draft' and public.fee_week_paused(v_week) then
    raise exception 'fees_paused: weekly fees are paused for the week of %, so this draft''s lines can''t be changed', v_week;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists trg_invoice_lines_guard_fee_pause on public.invoice_line_items;
create trigger trg_invoice_lines_guard_fee_pause before insert or update or delete on public.invoice_line_items
  for each row execute function public.invoice_lines_guard_fee_pause();

-- 6. The functions ------------------------------------------------------------

-- Why an unsent invoice can't simply be cleared (null = it can).
create or replace function public.fee_draft_block(p public.invoices)
returns text language sql stable set search_path to 'public' as $$
  select case
    when p.status in ('sent', 'paid') then 'issued'
    when p.status = 'void' then 'void'
    when p.send_claimed_at is not null and p.send_claimed_at > now() - interval '10 minutes' then 'sending'
    when p.send_claimed_at is not null then 'send_uncertain'
    when p.last_send_error is not null then 'send_failed'
    when p.approved_at is not null and p.scheduled_for is not null then 'scheduled'
    when p.approved_at is not null then 'approved'
    when exists (select 1 from fee_payment_allocations a where a.invoice_id = p.id and a.reversed_at is null) then 'has_payments'
    else null end;
$$;

create or replace function public.fee_pause_start(
  p_starts_on date, p_reason text, p_note text, p_mention boolean, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_row fee_pauses;
  v_today date := (now() at time zone 'Pacific/Auckland')::date;
  v_snapshot jsonb;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can pause fees'; end if;
  if p_request is null then raise exception 'fee_pause_invalid: missing request key'; end if;
  select * into v_row from fee_pauses where request_key = p_request;
  if found then return to_jsonb(v_row) || jsonb_build_object('repeat', true); end if;
  if p_starts_on is null or extract(isodow from p_starts_on) <> 1 then raise exception 'fee_pause_invalid: choose the Monday the pause starts'; end if;
  if p_starts_on < v_today - 70 or p_starts_on > v_today + 370 then raise exception 'fee_pause_invalid: choose a Monday within the last 10 weeks or the next year'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'fee_pause_invalid: add the reason families will see'; end if;

  lock table fee_pauses in share row exclusive mode;
  if exists (select 1 from fee_pauses where resumes_on is null) then
    raise exception 'fee_pause_overlap: fees are already paused. Resume them before starting another pause';
  end if;
  if exists (select 1 from fee_pauses where resumes_on > p_starts_on and resumes_on > starts_on) then
    raise exception 'fee_pause_overlap: an earlier pause already covers that week';
  end if;

  select jsonb_build_object(
    'drafts', count(*) filter (where status = 'draft'),
    'drafts_total', coalesce(sum(total_due) filter (where status = 'draft'), 0),
    'approved_or_scheduled', count(*) filter (where status = 'draft' and approved_at is not null),
    'issued', count(*) filter (where status in ('sent', 'paid')),
    'issued_total', coalesce(sum(total_due) filter (where status in ('sent', 'paid')), 0))
    into v_snapshot from invoices where week_start_date >= p_starts_on;

  insert into fee_pauses (starts_on, reason, internal_note, mention_on_next_invoice, request_key, created_by)
  values (p_starts_on, btrim(p_reason), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_mention, true), p_request, auth.uid())
  returning * into v_row;

  insert into fee_change_log (actor, action, week_start, pause_id, batch_id, reason, before, after)
  values (auth.uid(), 'pause_started', p_starts_on, v_row.id, p_request, v_row.reason, v_snapshot, jsonb_build_object('starts_on', p_starts_on, 'resumes_on', null));
  return to_jsonb(v_row) || jsonb_build_object('repeat', false, 'snapshot', v_snapshot);
end $$;

create or replace function public.fee_pause_resume(p_pause uuid, p_resumes_on date, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_row fee_pauses;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can switch fees back on'; end if;
  select * into v_row from fee_pauses where id = p_pause for update;
  if not found then raise exception 'fee_pause_invalid: that pause wasn''t found'; end if;
  if v_row.resumes_on is not null then
    if v_row.resumes_on = p_resumes_on then return to_jsonb(v_row) || jsonb_build_object('repeat', true); end if;
    raise exception 'fee_pause_resumed: fees were already switched back on from %', v_row.resumes_on;
  end if;
  if p_resumes_on is null or extract(isodow from p_resumes_on) <> 1 then raise exception 'fee_pause_invalid: choose the first Monday to charge again'; end if;
  if p_resumes_on < v_row.starts_on then raise exception 'fee_pause_invalid: the first Monday charged can''t be before the pause started'; end if;
  if p_resumes_on > (now() at time zone 'Pacific/Auckland')::date + 370 then raise exception 'fee_pause_invalid: choose a Monday within the next year'; end if;

  update fee_pauses set resumes_on = p_resumes_on, resumed_at = now(), resumed_by = auth.uid(), resume_request_key = p_request
   where id = p_pause returning * into v_row;
  insert into fee_change_log (actor, action, week_start, pause_id, batch_id, reason, before, after)
  values (auth.uid(), 'pause_resumed', p_resumes_on, v_row.id, p_request, v_row.reason,
          jsonb_build_object('starts_on', v_row.starts_on, 'resumes_on', null),
          jsonb_build_object('starts_on', v_row.starts_on, 'resumes_on', p_resumes_on, 'weeks_not_charged', (p_resumes_on - v_row.starts_on) / 7));
  return to_jsonb(v_row) || jsonb_build_object('repeat', false);
end $$;

-- Clears unissued, unapproved drafts: voided (never deleted), with who, when
-- and why. p_expected is what the person reviewed ({"<invoice id>": total});
-- a draft whose total has changed since is left alone and reported.
create or replace function public.fee_drafts_clear(p_ids uuid[], p_reason text, p_request uuid, p_expected jsonb default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid;
  v_inv invoices;
  v_block text;
  v_cleared jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_lines jsonb;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can clear draft invoices'; end if;
  if p_request is null then raise exception 'fee_clear_invalid: missing request key'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'fee_clear_invalid: add a reason'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'fee_clear_invalid: choose at least one draft'; end if;
  if array_length(p_ids, 1) > 500 then raise exception 'fee_clear_invalid: clear at most 500 drafts at a time'; end if;

  for v_id in select distinct x from unnest(p_ids) x order by x loop
    select * into v_inv from invoices where id = v_id for update;
    if not found then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'number', null, 'reason', 'not_found');
      continue;
    end if;
    -- The same request again: already done, nothing more to do.
    if v_inv.status = 'void' and v_inv.clear_batch_id = p_request then
      v_cleared := v_cleared || jsonb_build_object('id', v_inv.id, 'number', v_inv.invoice_number, 'total', v_inv.total_due, 'week', v_inv.week_start_date);
      continue;
    end if;
    v_block := fee_draft_block(v_inv);
    if v_block is null and p_expected is not null and p_expected ? v_inv.id::text
       and round((p_expected ->> v_inv.id::text)::numeric, 2) <> round(v_inv.total_due, 2) then
      v_block := 'changed';
    end if;
    if v_block is not null then
      v_skipped := v_skipped || jsonb_build_object('id', v_inv.id, 'number', v_inv.invoice_number, 'reason', v_block, 'total', v_inv.total_due, 'week', v_inv.week_start_date);
      continue;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object('child_id', child_id, 'child', child_name, 'fee', fee_total, 'winz', winz_payment, 'pays', parent_pays) order by child_name), '[]'::jsonb)
      into v_lines from invoice_line_items where invoice_id = v_inv.id;
    update invoices
       set status = 'void', cleared_at = now(), cleared_by = auth.uid(), cleared_reason = left(btrim(p_reason), 300), clear_batch_id = p_request
     where id = v_inv.id;
    insert into fee_change_log (actor, action, week_start, bill_payer_id, invoice_id, batch_id, reason, before, after)
    values (auth.uid(), 'draft_cleared', v_inv.week_start_date, v_inv.bill_payer_id, v_inv.id, p_request, left(btrim(p_reason), 300),
            jsonb_build_object('number', v_inv.invoice_number, 'status', 'draft', 'subtotal', v_inv.subtotal, 'winz_total', v_inv.winz_total, 'total_due', v_inv.total_due, 'hold_reason', v_inv.hold_reason, 'lines', v_lines),
            jsonb_build_object('status', 'void'));
    v_cleared := v_cleared || jsonb_build_object('id', v_inv.id, 'number', v_inv.invoice_number, 'total', v_inv.total_due, 'week', v_inv.week_start_date);
  end loop;
  return jsonb_build_object('cleared', v_cleared, 'skipped', v_skipped);
end $$;

-- "No fees this week" for chosen children (by child id). Each child gets a
-- full waiver for that one week, unless the week is already free for them.
-- The family's ordinary draft for the week (if any) has only that child's
-- line set to no charge; siblings' lines are left exactly as they were. If
-- nothing is left to charge, the draft is retired (voided) and the no-fee
-- record kept. Approved, scheduled, held or hand-edited drafts and issued
-- invoices are never changed here: they're reported back for a person to review.
create or replace function public.fee_no_charge_week(
  p_week date, p_child_ids uuid[], p_public_reason text, p_note text, p_mention boolean, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_child children;
  v_child_id uuid;
  v_existing child_fee_waivers;
  v_waiver child_fee_waivers;
  v_inv invoices;
  v_line invoice_line_items;
  v_block text;
  v_out jsonb := '[]'::jsonb;
  v_draft jsonb;
  v_reason text := btrim(coalesce(p_public_reason, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before numeric;
  v_after numeric;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can waive fees'; end if;
  if p_request is null then raise exception 'no_fee_invalid: missing request key'; end if;
  if p_week is null or extract(isodow from p_week) <> 1 then raise exception 'no_fee_invalid: choose the Monday of the week'; end if;
  if length(v_reason) = 0 or length(v_reason) > 80 then raise exception 'no_fee_invalid: choose the reason families will see'; end if;
  if coalesce(array_length(p_child_ids, 1), 0) = 0 then raise exception 'no_fee_invalid: choose at least one child'; end if;
  if array_length(p_child_ids, 1) > 500 then raise exception 'no_fee_invalid: choose at most 500 children at a time'; end if;

  for v_child_id in select distinct x from unnest(p_child_ids) x order by x loop
    select * into v_child from children where id = v_child_id;
    if not found then
      v_out := v_out || jsonb_build_object('child_id', v_child_id, 'outcome', 'skipped', 'reason', 'not_found');
      continue;
    end if;
    if fee_week_paused(p_week) then
      v_out := v_out || jsonb_build_object('child_id', v_child_id, 'outcome', 'skipped', 'reason', 'week_paused');
      continue;
    end if;
    select * into v_existing from child_fee_waivers where child_id = v_child_id and week_start = p_week and revoked_at is null for update;
    if found then
      v_out := v_out || jsonb_build_object('child_id', v_child_id, 'waiver_id', v_existing.id,
        'outcome', case when v_existing.batch_id = p_request then 'waived' else 'skipped' end,
        'reason', case when v_existing.batch_id = p_request then 'repeat' when v_existing.kind = 'full' then 'already_waived' else 'partial_waiver' end);
      continue;
    end if;

    insert into child_fee_waivers (child_id, week_start, kind, amount, reason, public_reason, internal_note, mention_on_next_invoice, batch_id, created_by)
    values (v_child_id, p_week, 'full', null, v_reason, v_reason, v_note, coalesce(p_mention, false), p_request, auth.uid())
    returning * into v_waiver;

    v_draft := jsonb_build_object('action', 'none');
    if v_child.bill_payer_id is not null then
      select * into v_inv from invoices
       where bill_payer_id = v_child.bill_payer_id and week_start_date = p_week and status <> 'void' for update;
      if found then
        v_block := fee_draft_block(v_inv);
        select * into v_line from invoice_line_items where invoice_id = v_inv.id and child_id = v_child_id limit 1;
        if v_block = 'issued' then
          v_draft := jsonb_build_object('action', 'issued');
        elsif v_block is not null then
          v_draft := jsonb_build_object('action', 'locked', 'why', v_block);
        elsif v_inv.hold_reason is not null then
          v_draft := jsonb_build_object('action', 'on_hold');
        elsif v_line.id is null then
          v_draft := jsonb_build_object('action', 'no_line');
        elsif v_line.fee_total = 0 and v_line.parent_pays = 0 then
          v_draft := jsonb_build_object('action', 'already_zero');
        elsif v_line.fee_detail is null or round((v_line.fee_detail ->> 'fee_total')::numeric, 2) is distinct from round(v_line.fee_total, 2) then
          v_draft := jsonb_build_object('action', 'edited');
        else
          v_before := v_inv.total_due;
          update invoice_line_items
             set fee_total = 0, winz_payment = 0, parent_pays = 0,
                 fee_detail = v_line.fee_detail || jsonb_build_object('fee_total', 0, 'waived', jsonb_build_object(
                   'amount', v_line.fee_total, 'reason', v_reason, 'kind', 'waiver',
                   'was', jsonb_build_object('fee_total', v_line.fee_total, 'winz_payment', v_line.winz_payment, 'parent_pays', v_line.parent_pays)))
           where id = v_line.id;
          update invoices i
             set subtotal = s.fee, winz_total = s.winz, total_due = s.pays, recalculated_at = now()
            from (select coalesce(sum(fee_total), 0) fee, coalesce(sum(winz_payment), 0) winz, coalesce(sum(parent_pays), 0) pays from invoice_line_items where invoice_id = v_inv.id) s
           where i.id = v_inv.id
          returning i.total_due into v_after;
          insert into fee_change_log (actor, action, week_start, child_id, bill_payer_id, invoice_id, waiver_id, batch_id, reason, before, after)
          values (auth.uid(), 'draft_line_waived', p_week, v_child_id, v_inv.bill_payer_id, v_inv.id, v_waiver.id, p_request, v_reason,
                  jsonb_build_object('number', v_inv.invoice_number, 'total_due', v_before, 'line', jsonb_build_object('fee', v_line.fee_total, 'winz', v_line.winz_payment, 'pays', v_line.parent_pays)),
                  jsonb_build_object('total_due', v_after, 'line', jsonb_build_object('fee', 0, 'winz', 0, 'pays', 0)));
          if v_after <= 0 then
            update invoices set status = 'void', cleared_at = now(), cleared_by = auth.uid(),
                   cleared_reason = 'No fees this week: nothing left to charge', clear_batch_id = p_request
             where id = v_inv.id;
            insert into fee_change_log (actor, action, week_start, bill_payer_id, invoice_id, waiver_id, batch_id, reason, before, after)
            values (auth.uid(), 'draft_retired', p_week, v_inv.bill_payer_id, v_inv.id, v_waiver.id, p_request, v_reason,
                    jsonb_build_object('number', v_inv.invoice_number, 'total_due', v_before), jsonb_build_object('status', 'void', 'total_due', 0));
            v_draft := jsonb_build_object('action', 'retired', 'total_before', v_before, 'total_after', 0);
          else
            v_draft := jsonb_build_object('action', 'updated', 'total_before', v_before, 'total_after', v_after);
          end if;
        end if;
        v_draft := v_draft || jsonb_build_object('id', v_inv.id, 'number', v_inv.invoice_number);
      end if;
    end if;

    insert into fee_change_log (actor, action, week_start, child_id, bill_payer_id, invoice_id, waiver_id, batch_id, reason, after)
    values (auth.uid(), 'no_fee_week', p_week, v_child_id, v_child.bill_payer_id, (v_draft ->> 'id')::uuid, v_waiver.id, p_request, v_reason,
            jsonb_build_object('kind', 'full', 'draft', v_draft, 'mention_on_next_invoice', coalesce(p_mention, false)));
    v_out := v_out || jsonb_build_object('child_id', v_child_id, 'outcome', 'waived', 'waiver_id', v_waiver.id, 'draft', v_draft);
  end loop;
  return jsonb_build_object('children', v_out);
end $$;

-- Withdraws a waiver. If "No fees this week" had set the child's line on an
-- ordinary draft to no charge, that line gets back exactly the amounts it had.
create or replace function public.fee_no_charge_withdraw(p_waiver uuid, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_w child_fee_waivers;
  v_child children;
  v_inv invoices;
  v_line invoice_line_items;
  v_block text;
  v_was jsonb;
  v_draft jsonb := jsonb_build_object('action', 'none');
  v_before numeric;
  v_after numeric;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can change waivers'; end if;
  select * into v_w from child_fee_waivers where id = p_waiver for update;
  if not found then raise exception 'no_fee_invalid: that waiver wasn''t found'; end if;
  if v_w.revoked_at is not null then return jsonb_build_object('waiver_id', v_w.id, 'outcome', 'withdrawn', 'repeat', true, 'draft', v_draft); end if;

  update child_fee_waivers set revoked_at = now(), revoked_by = auth.uid() where id = v_w.id;
  select * into v_child from children where id = v_w.child_id;

  if v_w.kind = 'full' and v_child.bill_payer_id is not null then
    select * into v_inv from invoices
     where bill_payer_id = v_child.bill_payer_id and week_start_date = v_w.week_start and status <> 'void' for update;
    if found then
      v_block := fee_draft_block(v_inv);
      select * into v_line from invoice_line_items where invoice_id = v_inv.id and child_id = v_w.child_id limit 1;
      v_was := v_line.fee_detail -> 'waived' -> 'was';
      if v_block = 'issued' then
        v_draft := jsonb_build_object('action', 'issued');
      elsif v_line.id is null or v_was is null then
        v_draft := jsonb_build_object('action', 'recalculate');
      elsif v_block is not null then
        v_draft := jsonb_build_object('action', 'locked', 'why', v_block);
      elsif fee_week_paused(v_inv.week_start_date) then
        v_draft := jsonb_build_object('action', 'week_paused');
      else
        v_before := v_inv.total_due;
        update invoice_line_items
           set fee_total = (v_was ->> 'fee_total')::numeric, winz_payment = (v_was ->> 'winz_payment')::numeric, parent_pays = (v_was ->> 'parent_pays')::numeric,
               fee_detail = (v_line.fee_detail - 'waived') || jsonb_build_object('fee_total', (v_was ->> 'fee_total')::numeric)
         where id = v_line.id;
        update invoices i
           set subtotal = s.fee, winz_total = s.winz, total_due = s.pays, recalculated_at = now()
          from (select coalesce(sum(fee_total), 0) fee, coalesce(sum(winz_payment), 0) winz, coalesce(sum(parent_pays), 0) pays from invoice_line_items where invoice_id = v_inv.id) s
         where i.id = v_inv.id
        returning i.total_due into v_after;
        insert into fee_change_log (actor, action, week_start, child_id, bill_payer_id, invoice_id, waiver_id, batch_id, reason, before, after)
        values (auth.uid(), 'draft_line_restored', v_w.week_start, v_w.child_id, v_inv.bill_payer_id, v_inv.id, v_w.id, p_request, v_w.reason,
                jsonb_build_object('number', v_inv.invoice_number, 'total_due', v_before), jsonb_build_object('total_due', v_after, 'line', v_was));
        v_draft := jsonb_build_object('action', 'restored', 'total_before', v_before, 'total_after', v_after);
      end if;
      v_draft := v_draft || jsonb_build_object('id', v_inv.id, 'number', v_inv.invoice_number);
    elsif exists (select 1 from invoices where bill_payer_id = v_child.bill_payer_id and week_start_date = v_w.week_start and status = 'void' and clear_batch_id = v_w.batch_id and v_w.batch_id is not null) then
      v_draft := jsonb_build_object('action', 'was_retired');
    end if;
  end if;

  insert into fee_change_log (actor, action, week_start, child_id, bill_payer_id, invoice_id, waiver_id, batch_id, reason, before, after)
  values (auth.uid(), 'no_fee_withdrawn', v_w.week_start, v_w.child_id, v_child.bill_payer_id, (v_draft ->> 'id')::uuid, v_w.id, p_request, v_w.reason,
          jsonb_build_object('kind', v_w.kind, 'amount', v_w.amount), jsonb_build_object('draft', v_draft));
  return jsonb_build_object('waiver_id', v_w.id, 'outcome', 'withdrawn', 'repeat', false, 'draft', v_draft);
end $$;

revoke all on function public.fee_pause_start(date, text, text, boolean, uuid) from public, anon;
revoke all on function public.fee_pause_resume(uuid, date, uuid) from public, anon;
revoke all on function public.fee_drafts_clear(uuid[], text, uuid, jsonb) from public, anon;
revoke all on function public.fee_no_charge_week(date, uuid[], text, text, boolean, uuid) from public, anon;
revoke all on function public.fee_no_charge_withdraw(uuid, uuid) from public, anon;
grant execute on function public.fee_pause_start(date, text, text, boolean, uuid) to authenticated;
grant execute on function public.fee_pause_resume(uuid, date, uuid) to authenticated;
grant execute on function public.fee_drafts_clear(uuid[], text, uuid, jsonb) to authenticated;
grant execute on function public.fee_no_charge_week(date, uuid[], text, text, boolean, uuid) to authenticated;
grant execute on function public.fee_no_charge_withdraw(uuid, uuid) to authenticated;
grant execute on function public.fee_week_paused(date) to authenticated, service_role;
grant select on public.fee_pauses, public.fee_change_log to authenticated, service_role;

-- Check (should show: 2 tables, 0 pauses, 2 guard triggers, 5 functions):
-- select (select count(*) from information_schema.tables where table_name in ('fee_pauses','fee_change_log')) tables,
--        (select count(*) from fee_pauses) pauses,
--        (select count(*) from pg_trigger where tgname in ('trg_invoices_guard_fee_pause','trg_invoice_lines_guard_fee_pause')) guards,
--        (select count(*) from pg_proc where proname in ('fee_pause_start','fee_pause_resume','fee_drafts_clear','fee_no_charge_week','fee_no_charge_withdraw')) functions;
