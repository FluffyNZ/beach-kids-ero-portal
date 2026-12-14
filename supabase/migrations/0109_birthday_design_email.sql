-- 0109: birthday design email and reminder defaults
--
-- 1. email_templates.reminder_default: which design template a birthday,
--    welcome or farewell reminder opens (Home → Prepare birthday email,
--    Email → Write birthday email). At most one per kind. Empty for every
--    template until you choose one in Email → Templates, so reminders keep
--    opening the plain templates exactly as now.
-- 2. The "Happy birthday (design)" template: the Earlydesk look, the balloons-and-cake
--    banner (built-in artwork, no words in it), the birthday wording with
--    personalisation fields and three EMPTY photo spots. No child's name or
--    photos are stored in it. Added only if it isn't there already.
--
-- Nothing else changes: the plain "Birthday wishes" template, other
-- templates, saved drafts, sent emails and invoice emails are untouched.
-- Safe to run more than once.

alter table public.email_templates
  add column if not exists reminder_default text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'email_templates_reminder_default_check') then
    alter table public.email_templates
      add constraint email_templates_reminder_default_check
      check (reminder_default is null or reminder_default in ('birthday', 'welcome', 'farewell'));
  end if;
end $$;

create unique index if not exists uniq_email_templates_reminder_default
  on public.email_templates (reminder_default)
  where reminder_default is not null;

comment on column public.email_templates.reminder_default is
  'birthday / welcome / farewell: this design template opens from that reminder instead of the plain template. One per kind.';

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'birthday_design',
  'Happy birthday (design)',
  'everyday',
  'mail',
  'Happy {{turning_age}} Birthday, {{child_name}}! 💜',
  'HAPPY {{turning_age}} BIRTHDAY,
{{child_name}}!

KIA ORA WHĀNAU,

From all of us here at Beach Kids, we want to wish {{child_name}} a very happy {{turning_age}} birthday!

{{child_name}}, we absolutely love having you as part of our Beach Kids whānau. It’s been such a privilege watching you grow and seeing your wonderful personality shine through. We’re so lucky to be a part of your early years.

We hope you have the most amazing day celebrating with your favourite people, filled with lots of laughter, fun and plenty of birthday cake!

Happy birthday, {{child_name}}! We think you’re pretty awesome! 💜

Ngā mihi nui,
The Beach Kids whānau',
  true,
  51,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"bday-logo","type":"logo","width":120,"align":"center"},{"id":"bday-banner","type":"banner","art":{"builtin":"birthday"},"tint":"#ece6f3","kicker":"Happy {{turning_age}} Birthday,","title":"{{child_name}}!"},{"id":"bday-greeting","type":"heading","html":"Kia ora whānau,","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"bday-message","type":"text","html":"<p>From all of us here at Beach Kids, we want to wish {{child_name}} a very happy {{turning_age}} birthday!</p><p>{{child_name}}, we absolutely love having you as part of our Beach Kids whānau. It’s been such a privilege watching you grow and seeing your wonderful personality shine through. We’re so lucky to be a part of your early years.</p><p>We hope you have the most amazing day celebrating with your favourite people, filled with lots of laughter, fun and plenty of birthday cake!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"bday-photos","type":"photos3","main":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}},"top":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}},"bottom":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}}},{"id":"bday-wish","type":"text","html":"<p><strong>Happy birthday, {{child_name}}! We think you’re pretty awesome! 💜</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"bday-signoff","type":"text","html":"<p>Ngā mihi nui,<br><strong>The Beach Kids whānau</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}}]}'::jsonb,
  'A special birthday wish from all of us at Beach Kids.'
)
on conflict (key) do nothing;
