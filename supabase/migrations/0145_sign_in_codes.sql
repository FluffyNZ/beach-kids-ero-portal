-- 0145: personal sign-in codes for parents and caregivers.
--
-- What this adds
--   * Each authorised adult (a whānau person: public.whanau_people) can have
--     one current four-digit sign-in code, used for all the children they
--     collect. Leading zeros are kept (the code is text, never a number).
--   * whanau_sign_in_codes: every code ever set, kept for good. The code is
--     stored ENCRYPTED (pgcrypto, with a key held in Supabase Vault), plus a
--     keyed fingerprint so a code can be checked for duplicates, and later
--     matched by the foyer tablet, without being decrypted. Only one current
--     code per person, and no two people can hold the same current code.
--   * whanau_sign_in_code_log: who set, revealed, changed or revoked a code,
--     and when. Never the code itself.
--   * Admin logins only. Nobody reads either table directly; everything goes
--     through the functions below, which check the login themselves.
--   * sign_in_code_import_check / sign_in_code_import: the import review.
--     The check reports, row by row, what would happen and what's wrong
--     (unknown contact, restricted, duplicate, two codes for one person…)
--     and changes nothing. The import applies only rows that pass, and only
--     the rows the admin ticked.
--
-- What it does not touch: contacts' details, pick-up rights, restrictions,
-- parent/guardian ticks, children, emails, and every existing table, rule
-- and function. Importing links a contact to a whānau person record (as
-- "Link family contact" already does) when it doesn't have one yet; that
-- copies the contact's own details and nothing else.
--
-- The encryption key is created here, once, inside Vault. It never leaves
-- the database and is never shown.
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 0. The key (Vault). Created only if it doesn't exist yet.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'earlydesk_sign_in_code_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'earlydesk_sign_in_code_key', 'Encrypts parent and caregiver sign-in codes (0145). Never share or rotate by hand.');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Who may manage codes: active admin logins.
-- ---------------------------------------------------------------------------
create or replace function public.can_manage_sign_in_codes() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text = 'admin');
$$;
revoke all on function public.can_manage_sign_in_codes() from public, anon;
grant execute on function public.can_manage_sign_in_codes() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.whanau_sign_in_codes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.whanau_people(id) on delete restrict,
  code_cipher bytea not null,
  -- Keyed fingerprint (HMAC-SHA256 with the Vault key): equal codes give
  -- equal fingerprints, but the code can't be worked out from it.
  code_hash text not null,
  source text not null check (source in ('import', 'manual')),
  set_at timestamptz not null default now(),
  set_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text check (revoke_reason is null or length(revoke_reason) <= 300)
);
-- One current code per person; a current code belongs to one person only.
create unique index if not exists whanau_sign_in_codes_one_current on public.whanau_sign_in_codes (person_id) where revoked_at is null;
create unique index if not exists whanau_sign_in_codes_unique_current_code on public.whanau_sign_in_codes (code_hash) where revoked_at is null;

create table if not exists public.whanau_sign_in_code_log (
  id bigint generated always as identity primary key,
  person_id uuid not null references public.whanau_people(id) on delete restrict,
  code_id uuid references public.whanau_sign_in_codes(id) on delete restrict,
  action text not null check (action in ('set', 'imported', 'revealed', 'revoked', 'replaced')),
  note text check (note is null or length(note) <= 300),
  actor uuid,
  at timestamptz not null default now()
);
create index if not exists whanau_sign_in_code_log_person on public.whanau_sign_in_code_log (person_id, at desc);

alter table public.whanau_sign_in_codes enable row level security;
alter table public.whanau_sign_in_code_log enable row level security;
-- No direct access at all, for anyone: not read, not write. Only the functions below.
revoke all on public.whanau_sign_in_codes, public.whanau_sign_in_code_log from public, anon, authenticated;

-- A code, once set, is never edited or deleted: it can only be revoked (and
-- the log is never edited or deleted).
create or replace function public.whanau_sign_in_code_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'whanau_sign_in_code_log' then
    raise exception 'sign_in_code_log_is_permanent' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then raise exception 'sign_in_code_is_permanent' using errcode = '42501'; end if;
  if old.revoked_at is not null then raise exception 'sign_in_code_is_permanent' using errcode = '42501'; end if;
  if (new.person_id, new.code_cipher, new.code_hash, new.source, new.set_at, new.set_by) is distinct from (old.person_id, old.code_cipher, old.code_hash, old.source, old.set_at, old.set_by) then
    raise exception 'sign_in_code_is_permanent' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_whanau_sign_in_codes_guard on public.whanau_sign_in_codes;
create trigger trg_whanau_sign_in_codes_guard before update or delete on public.whanau_sign_in_codes for each row execute function public.whanau_sign_in_code_guard();
drop trigger if exists trg_whanau_sign_in_code_log_guard on public.whanau_sign_in_code_log;
create trigger trg_whanau_sign_in_code_log_guard before update or delete on public.whanau_sign_in_code_log for each row execute function public.whanau_sign_in_code_guard();

-- ---------------------------------------------------------------------------
-- 3. Internal helpers (not callable by any login)
-- ---------------------------------------------------------------------------
create or replace function public.sign_in_code_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'earlydesk_sign_in_code_key' limit 1;
$$;

create or replace function public.sign_in_code_fingerprint(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_code, public.sign_in_code_key(), 'sha256'), 'hex');
$$;

-- The whānau person for a contact: its own, or a new one made from the contact's details and linked.
create or replace function public.sign_in_code_person_for(p_contact uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_person uuid; c record;
begin
  select id, person_id, full_name, phone, alt_phone, email, postal_address into c from public.child_contacts where id = p_contact for update;
  if not found then return null; end if;
  if c.person_id is not null then return c.person_id; end if;
  insert into public.whanau_people (full_name, phone, alt_phone, email, postal_address, created_by)
  values (c.full_name, c.phone, c.alt_phone, c.email, c.postal_address, auth.uid()) returning id into v_person;
  update public.child_contacts set person_id = v_person where id = p_contact;
  return v_person;
end $$;

-- Sets a person's current code (replacing any current one). Assumes the caller checked everything.
create or replace function public.sign_in_code_store(p_person uuid, p_code text, p_source text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_new uuid; v_key text := public.sign_in_code_key();
begin
  if v_key is null then raise exception 'sign_in_code_key_missing' using errcode = '55000'; end if;
  select id into v_old from public.whanau_sign_in_codes where person_id = p_person and revoked_at is null for update;
  if v_old is not null then
    update public.whanau_sign_in_codes set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Replaced by a new code' where id = v_old;
    insert into public.whanau_sign_in_code_log (person_id, code_id, action, note, actor) values (p_person, v_old, 'replaced', null, auth.uid());
  end if;
  insert into public.whanau_sign_in_codes (person_id, code_cipher, code_hash, source, set_by)
  values (p_person, extensions.pgp_sym_encrypt(p_code, v_key), public.sign_in_code_fingerprint(p_code), p_source, auth.uid())
  returning id into v_new;
  insert into public.whanau_sign_in_code_log (person_id, code_id, action, note, actor)
  values (p_person, v_new, case when p_source = 'import' then 'imported' else 'set' end, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  return v_new;
end $$;

revoke all on function public.sign_in_code_key() from public, anon, authenticated;
revoke all on function public.sign_in_code_fingerprint(text) from public, anon, authenticated;
revoke all on function public.sign_in_code_person_for(uuid) from public, anon, authenticated;
revoke all on function public.sign_in_code_store(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.whanau_sign_in_code_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. What admins can do
-- ---------------------------------------------------------------------------

-- Which people have a current code, and since when. Never the code.
create or replace function public.sign_in_code_status()
returns table (person_id uuid, set_at timestamptz, source text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  return query select c.person_id, c.set_at, c.source from public.whanau_sign_in_codes c where c.revoked_at is null;
end $$;

-- Shows one person's current code (logged, with why).
create or replace function public.sign_in_code_reveal(p_person uuid, p_purpose text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_cipher bytea;
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  select id, code_cipher into v_id, v_cipher from public.whanau_sign_in_codes where person_id = p_person and revoked_at is null;
  if v_id is null then return null; end if;
  insert into public.whanau_sign_in_code_log (person_id, code_id, action, note, actor) values (p_person, v_id, 'revealed', left(nullif(btrim(coalesce(p_purpose, '')), ''), 300), auth.uid());
  return extensions.pgp_sym_decrypt(v_cipher, public.sign_in_code_key());
end $$;

-- Adds or changes one person's code by hand (for a contact on a child's record).
create or replace function public.sign_in_code_set(p_contact uuid, p_code text, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_person uuid; v_restricted boolean;
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  if p_code is null or p_code !~ '^[0-9]{4}$' then raise exception 'sign_in_code_bad_code' using errcode = '22023'; end if;
  if not exists (select 1 from public.child_contacts where id = p_contact) then raise exception 'sign_in_code_no_contact' using errcode = '22023'; end if;
  v_person := public.sign_in_code_person_for(p_contact);
  -- Someone with "no access" for any child they're listed on isn't given a code.
  select bool_or(coalesce(forbidden_access, false)) into v_restricted from public.child_contacts where person_id = v_person;
  if v_restricted then raise exception 'sign_in_code_restricted' using errcode = '42501'; end if;
  if exists (select 1 from public.whanau_sign_in_codes where code_hash = public.sign_in_code_fingerprint(p_code) and revoked_at is null and person_id <> v_person) then
    raise exception 'sign_in_code_in_use' using errcode = '23505';
  end if;
  if exists (select 1 from public.whanau_sign_in_codes where code_hash = public.sign_in_code_fingerprint(p_code) and revoked_at is null and person_id = v_person) then
    return v_person; -- already their code: nothing to change
  end if;
  perform public.sign_in_code_store(v_person, p_code, 'manual', p_note);
  return v_person;
end $$;

-- Stops a person's code working. Kept in the history.
create or replace function public.sign_in_code_revoke(p_person uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'sign_in_code_reason_needed' using errcode = '22023'; end if;
  select id into v_id from public.whanau_sign_in_codes where person_id = p_person and revoked_at is null for update;
  if v_id is null then return false; end if;
  update public.whanau_sign_in_codes set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(btrim(p_reason), 300) where id = v_id;
  insert into public.whanau_sign_in_code_log (person_id, code_id, action, note, actor) values (p_person, v_id, 'revoked', left(btrim(p_reason), 300), auth.uid());
  return true;
end $$;

-- The import review. p_rows: [{"row": n, "contactId": uuid, "code": "0123"}, …]
-- Changes nothing. One result per row: ok, or the problem in plain words.
create or replace function public.sign_in_code_import_check(p_rows jsonb)
returns table (row_no integer, contact_id uuid, person_id uuid, status text, problem text)
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_person uuid; v_restricted boolean; v_hash text; v_mine text;
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'sign_in_code_bad_import' using errcode = '22023'; end if;
  for r in select (e->>'row')::int as n, nullif(e->>'contactId', '') as cid, e->>'code' as code from jsonb_array_elements(p_rows) e loop
    row_no := r.n; contact_id := null; person_id := null; status := 'ok'; problem := null;
    if r.cid is null or r.cid !~ '^[0-9a-f-]{36}$' or not exists (select 1 from public.child_contacts c where c.id = r.cid::uuid) then
      status := 'problem'; problem := 'No matching contact'; return next; continue;
    end if;
    contact_id := r.cid::uuid;
    select c.person_id into v_person from public.child_contacts c where c.id = contact_id;
    person_id := v_person;
    if r.code is null or r.code !~ '^[0-9]{4}$' then status := 'problem'; problem := 'Not a four-digit code'; return next; continue; end if;
    select bool_or(coalesce(c.forbidden_access, false)) into v_restricted from public.child_contacts c
     where c.id = contact_id or (v_person is not null and c.person_id = v_person);
    if v_restricted then status := 'problem'; problem := 'Marked no access, so no code is given'; return next; continue; end if;
    v_hash := public.sign_in_code_fingerprint(r.code);
    -- The same code for someone else, already in Earlydesk or elsewhere in this file.
    if exists (select 1 from public.whanau_sign_in_codes s where s.code_hash = v_hash and s.revoked_at is null and (v_person is null or s.person_id <> v_person)) then
      status := 'problem'; problem := 'Another person already has this code'; return next; continue;
    end if;
    if exists (select 1 from jsonb_array_elements(p_rows) e2
               join public.child_contacts c2 on c2.id::text = e2->>'contactId'
               where e2->>'code' = r.code and (e2->>'row')::int <> r.n
                 and not (c2.id = contact_id or (v_person is not null and c2.person_id = v_person))) then
      status := 'problem'; problem := 'The same code is given to someone else in this file'; return next; continue;
    end if;
    -- Two different codes for the same person in this file.
    if exists (select 1 from jsonb_array_elements(p_rows) e2
               join public.child_contacts c2 on c2.id::text = e2->>'contactId'
               where e2->>'code' <> r.code and (c2.id = contact_id or (v_person is not null and c2.person_id = v_person))) then
      status := 'problem'; problem := 'This person has two different codes in this file'; return next; continue;
    end if;
    if v_person is not null then
      select s.code_hash into v_mine from public.whanau_sign_in_codes s where s.person_id = v_person and s.revoked_at is null;
      if v_mine = v_hash then status := 'same'; problem := 'Already their code'; return next; continue; end if;
      if v_mine is not null then status := 'change'; problem := 'Replaces their current code'; return next; continue; end if;
    end if;
    return next;
  end loop;
end $$;

-- Applies the rows the admin ticked, only if every one of them still passes the check.
create or replace function public.sign_in_code_import(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_person uuid; v_done integer := 0; v_seen uuid[] := '{}';
begin
  if not public.can_manage_sign_in_codes() then raise exception 'sign_in_code_not_authorised' using errcode = '42501'; end if;
  if exists (select 1 from public.sign_in_code_import_check(p_rows) c where c.status = 'problem') then
    raise exception 'sign_in_code_import_has_problems' using errcode = '22023';
  end if;
  for r in select (e->>'contactId')::uuid as cid, e->>'code' as code from jsonb_array_elements(p_rows) e loop
    v_person := public.sign_in_code_person_for(r.cid);
    if v_person = any(v_seen) then continue; end if; -- same person on another child: one code covers them
    v_seen := v_seen || v_person;
    if exists (select 1 from public.whanau_sign_in_codes s where s.person_id = v_person and s.revoked_at is null and s.code_hash = public.sign_in_code_fingerprint(r.code)) then continue; end if;
    perform public.sign_in_code_store(v_person, r.code, 'import', null);
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;

revoke all on function public.sign_in_code_status() from public, anon;
revoke all on function public.sign_in_code_reveal(uuid, text) from public, anon;
revoke all on function public.sign_in_code_set(uuid, text, text) from public, anon;
revoke all on function public.sign_in_code_revoke(uuid, text) from public, anon;
revoke all on function public.sign_in_code_import_check(jsonb) from public, anon;
revoke all on function public.sign_in_code_import(jsonb) from public, anon;
grant execute on function public.sign_in_code_status() to authenticated;
grant execute on function public.sign_in_code_reveal(uuid, text) to authenticated;
grant execute on function public.sign_in_code_set(uuid, text, text) to authenticated;
grant execute on function public.sign_in_code_revoke(uuid, text) to authenticated;
grant execute on function public.sign_in_code_import_check(jsonb) to authenticated;
grant execute on function public.sign_in_code_import(jsonb) to authenticated;
