-- 0122: Pay parity (stage 4) — emails to teachers and step letters.
-- Needs 0119 and 0121 first.
--
-- 1. Two more kinds of email (email_messages.reminder_kind):
--    pay_parity_progress (hours towards the next step) and pay_parity_step
--    (a recorded step change, with its letter). Only admin (payroll)
--    logins can read, write or send these: managers keep every other email
--    exactly as now. Checked by the database, not just the screens.
-- 2. The two templates, "Pay parity progress (design)" and "Pay parity
--    step confirmed (design)", visible and editable to admin logins only.
--    Merge fields only: no one's name, hours or pay is stored in them.
-- 3. pay_parity_emails: which email is for which teacher, kind and step
--    (one per teacher, kind and step — no duplicates), the figures it was
--    prepared with and the figures it was approved with. Before it goes,
--    the figures are worked out again; if they differ, it's held for review.
-- 4. pay_parity_letters: the confirmation letter (PDF) for each recorded
--    step change, when it was approved and when it was sent, kept with the
--    teacher's pay parity record (admin only).
--
-- Nothing is sent by running this. Existing emails, templates, drafts,
-- scheduled emails and sent emails are unchanged. Safe to run more than once.

-- 1. Email kinds and who can see them.
alter table public.email_messages drop constraint if exists email_messages_reminder_kind_check;
alter table public.email_messages add constraint email_messages_reminder_kind_check
  check (reminder_kind = any (array['birthday', 'welcome', 'farewell', 'pay_parity_progress', 'pay_parity_step']));

drop policy if exists email_messages_management on public.email_messages;
drop policy if exists email_messages_pay_parity on public.email_messages;
create policy email_messages_management on public.email_messages for all to authenticated
  using ((select public.is_management()) and coalesce(reminder_kind, '') not like 'pay\_parity\_%')
  with check ((select public.is_management()) and coalesce(reminder_kind, '') not like 'pay\_parity\_%');
create policy email_messages_pay_parity on public.email_messages for all to authenticated
  using ((select public.is_fees_approver()) and reminder_kind like 'pay\_parity\_%')
  with check ((select public.is_fees_approver()) and reminder_kind like 'pay\_parity\_%');

-- 2. The templates (admin only).
drop policy if exists email_templates_management on public.email_templates;
drop policy if exists email_templates_pay_parity on public.email_templates;
create policy email_templates_management on public.email_templates for all to authenticated
  using ((select public.is_management()) and key not like 'pay\_parity\_%')
  with check ((select public.is_management()) and key not like 'pay\_parity\_%');
create policy email_templates_pay_parity on public.email_templates for all to authenticated
  using ((select public.is_fees_approver()) and key like 'pay\_parity\_%')
  with check ((select public.is_fees_approver()) and key like 'pay\_parity\_%');

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'pay_parity_progress_design',
  'Pay parity progress (design)',
  'everyday',
  'star',
  'A quick update on your pay parity hours',
  'PAY PARITY UPDATE
{{hours_remaining}} HOURS TO GO

KIA ORA {{preferred_name}},

Just a quick update on your pay parity hours. You’re getting close to Step {{next_step}}, so I thought you’d like to know where you’re up to.

Step {{current_step}} to Step {{next_step}}
{{qualifying_hours}} of {{required_hours}} hours
Hours recorded to {{as_at_date}}

Based on your recent hours, that’s about {{estimated_weeks}} away.

I’ll check everything and confirm the date with you once your review is complete.

Thanks for all your mahi here at {{centre_name}}, {{preferred_name}}. Sing out if you’d like to go through the hours together.

Ngā mihi nui,
{{sender_name}}
{{sender_role}} | {{centre_name}}',
  true,
  300,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"ppp-logo","type":"logo","width":120,"align":"center"},{"id":"ppp-banner","type":"banner","art":{"builtin":"fern"},"tint":"#ece6f3","kicker":"Pay parity update","title":"{{hours_remaining}} hours to go"},{"id":"ppp-greeting","type":"heading","html":"Kia ora {{preferred_name}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"ppp-intro","type":"text","html":"<p>Just a quick update on your pay parity hours. You’re getting close to <strong>Step {{next_step}}</strong>, so I thought you’d like to know where you’re up to.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"ppp-progress","type":"progress","title":"Step {{current_step}} to Step {{next_step}}","value":"{{qualifying_hours}} of {{required_hours}} hours","percent":"{{progress_percent}}","note":"Hours recorded to {{as_at_date}}"},{"id":"ppp-estimate","type":"text","html":"<p>Based on your recent hours, that’s about {{estimated_weeks}} away.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"ppp-review","type":"text","html":"<p>I’ll check everything and confirm the date with you once your review is complete.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"ppp-thanks","type":"text","html":"<p>Thanks for all your mahi here at {{centre_name}}, {{preferred_name}}. Sing out if you’d like to go through the hours together.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"ppp-signoff","type":"text","html":"<p>Ngā mihi nui,<br><strong>{{sender_name}}</strong><br>{{sender_role}} | {{centre_name}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}}]}'::jsonb,
  'Where you''re up to towards your next pay parity step.'
)
on conflict (key) do nothing;

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'pay_parity_step_design',
  'Pay parity step confirmed (design)',
  'everyday',
  'document',
  'Your pay parity step confirmation',
  'PAY PARITY UPDATE
STEP {{new_step}} CONFIRMED

KIA ORA {{preferred_name}},

I’m pleased to confirm you’ve moved from Step {{old_step}} to Step {{new_step}} on the pay parity scale, effective {{effective_date}}.

Previous step: Step {{old_step}}
New step: Step {{new_step}}
Effective from: {{effective_date}}

I’ve attached your letter confirming the change. Give me a shout if you’d like to go through it together.

Thanks for all the care you put into your work with our tamariki, {{preferred_name}}. We’re lucky to have you on the team.

Ngā mihi nui,
{{sender_name}}
{{sender_role}} | {{centre_name}}',
  true,
  301,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"pps-logo","type":"logo","width":120,"align":"center"},{"id":"pps-banner","type":"banner","art":{"builtin":"fern"},"tint":"#ece6f3","kicker":"Pay parity update","title":"Step {{new_step}} confirmed"},{"id":"pps-greeting","type":"heading","html":"Kia ora {{preferred_name}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"pps-intro","type":"text","html":"<p>I’m pleased to confirm you’ve moved from <strong>Step {{old_step}} to Step {{new_step}}</strong> on the pay parity scale, effective {{effective_date}}.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"pps-steps","type":"progress","title":"","value":"","percent":"","note":"","rows":[{"label":"Previous step","value":"Step {{old_step}}"},{"label":"New step","value":"Step {{new_step}}"},{"label":"Effective from","value":"{{effective_date}}"}]},{"id":"pps-letter","type":"text","html":"<p>I’ve attached your letter confirming the change. Give me a shout if you’d like to go through it together.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"pps-thanks","type":"text","html":"<p>Thanks for all the care you put into your work with our tamariki, {{preferred_name}}. We’re lucky to have you on the team.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"pps-signoff","type":"text","html":"<p>Ngā mihi nui,<br><strong>{{sender_name}}</strong><br>{{sender_role}} | {{centre_name}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}}]}'::jsonb,
  'Confirming your move to Step {{new_step}}.'
)
on conflict (key) do nothing;

-- 3 and 4. Which email is for which teacher and step; their letters.
create table if not exists public.pay_parity_letters (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  step_change_id uuid not null references public.pay_parity_step_changes (id) on delete cascade,
  file_name text not null check (char_length(file_name) <= 200),
  pdf_base64 text not null,
  sha256 text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  email_id uuid references public.email_messages (id) on delete set null,
  sent_to text check (char_length(sent_to) <= 320),
  sent_at timestamptz,
  constraint pay_parity_letters_one unique (step_change_id)
);

create table if not exists public.pay_parity_emails (
  id uuid primary key default gen_random_uuid(),
  email_id uuid not null references public.email_messages (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  kind text not null check (kind in ('pay_parity_progress', 'pay_parity_step')),
  to_step integer not null check (to_step between 2 and 11),
  step_change_id uuid references public.pay_parity_step_changes (id) on delete set null,
  figures jsonb,
  approved_figures jsonb,
  letter_id uuid references public.pay_parity_letters (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint pay_parity_emails_email unique (email_id),
  constraint pay_parity_emails_once unique (staff_id, kind, to_step)
);

do $$
declare t text;
begin
  foreach t in array array['pay_parity_emails', 'pay_parity_letters'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()))', t || '_admin', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;
-- A letter is a record: it can't be deleted from the app. A draft email's
-- link goes when the draft is discarded.
revoke delete on public.pay_parity_letters from authenticated;
grant delete on public.pay_parity_emails to authenticated;
