-- 0112: AI writing (stage 1): settings, staff email signatures and a usage log
--
-- Adds three new tables. It changes no existing table or row, sends nothing,
-- and AI writing stays OFF until an admin switches it on in Settings.
--
--   ai_writing_settings  — one row: whether AI writing is on, which Claude
--     model it uses, the monthly spending cap (US$, default 20), the centre's
--     writing style (tone, greeting, sign-off, length, te reo, extra rules)
--     and centre knowledge (facts the AI may use, written by an admin).
--     Managers can read it; only an admin login can change it.
--   email_signatures — a sign-off for each staff member, used on drafts they
--     write. Managers and admins can read and change them.
--   ai_usage — one row per AI request: when, who, which feature and model,
--     the tokens Anthropic counted, the estimated cost and how it went.
--     NO email content, names or prompts are stored here. Rows can't be
--     changed or deleted from the app, so the monthly total can't be reset
--     by accident.
--
-- Safe to run more than once.

-- 1. Settings (one row) ------------------------------------------------------

create table if not exists public.ai_writing_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  model text not null default 'claude-sonnet-5-5'
    check (model in ('claude-sonnet-5-5', 'claude-haiku-5-5')),
  monthly_cap_usd numeric(8, 2) not null default 20
    check (monthly_cap_usd >= 0 and monthly_cap_usd <= 500),
  tone text not null default 'warm'
    check (tone in ('warm', 'warm_professional', 'brief')),
  greeting text not null default 'Kia ora {{name}},' check (char_length(greeting) <= 80),
  sign_off text not null default E'Ngā mihi nui,\nThe Beach Kids team' check (char_length(sign_off) <= 300),
  length text not null default 'short' check (length in ('short', 'medium')),
  use_te_reo boolean not null default true,
  rules text not null default '' check (char_length(rules) <= 1500),
  knowledge jsonb not null default '[]'::jsonb
    check (jsonb_typeof(knowledge) = 'array' and jsonb_array_length(knowledge) <= 15 and octet_length(knowledge::text) <= 60000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

comment on table public.ai_writing_settings is
  'AI writing: on/off, model, monthly cap (US$), writing style and centre knowledge. One row. Admin-only changes.';

alter table public.ai_writing_settings enable row level security;

drop policy if exists ai_writing_settings_read on public.ai_writing_settings;
drop policy if exists ai_writing_settings_insert on public.ai_writing_settings;
drop policy if exists ai_writing_settings_update on public.ai_writing_settings;
create policy ai_writing_settings_read on public.ai_writing_settings
  for select to authenticated
  using ((select public.is_management()));
-- is_fees_approver(): an active admin login (0096).
create policy ai_writing_settings_insert on public.ai_writing_settings
  for insert to authenticated
  with check ((select public.is_fees_approver()));
create policy ai_writing_settings_update on public.ai_writing_settings
  for update to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

-- 2. Staff email signatures ---------------------------------------------------

create table if not exists public.email_signatures (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  signature text not null check (char_length(signature) between 1 and 400),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

comment on table public.email_signatures is
  'The sign-off used on email drafts a staff member writes (AI writing and, later, the Business Inbox).';

alter table public.email_signatures enable row level security;

drop policy if exists email_signatures_management on public.email_signatures;
create policy email_signatures_management on public.email_signatures
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

-- 3. Usage log (no content) ---------------------------------------------------

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  feature text not null check (char_length(feature) between 1 and 40),
  model text not null check (char_length(model) <= 60),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  estimated_cost_usd numeric(10, 6) not null default 0 check (estimated_cost_usd >= 0),
  outcome text not null check (outcome in ('draft', 'needs_info', 'error', 'over_cap'))
);

create index if not exists ai_usage_created_at on public.ai_usage (created_at desc);

comment on table public.ai_usage is
  'One row per AI request: feature, model, tokens and estimated cost. Never the email, the prompt or anyone''s details.';

alter table public.ai_usage enable row level security;

drop policy if exists ai_usage_read on public.ai_usage;
drop policy if exists ai_usage_insert on public.ai_usage;
create policy ai_usage_read on public.ai_usage
  for select to authenticated
  using ((select public.is_management()));
-- Recorded as the person asking; no update or delete policy, so rows stay as recorded.
create policy ai_usage_insert on public.ai_usage
  for insert to authenticated
  with check ((select public.is_management()) and created_by = auth.uid());
