-- 0111: staff birthday emails
--
-- 1. One birthday email per staff member per birthday. Children's birthday
--    emails already have this; this adds the same rule for
--    staff, so Home can show "Email drafted / scheduled / sent" on a staff
--    birthday and a second one can't be prepared. Failed sends don't count.
--    Nothing in email_messages is changed (no staff email is linked to a
--    birthday yet).
-- 2. The "Staff birthday (design)" template: the Earlydesk look with the
--    balloons-and-cake banner, written to the staff member ({{parent_name}}
--    is the recipient's first name). No age, no photos, no names stored.
--    Added only if it isn't there already.
--
-- Nothing else changes: other templates, saved drafts, scheduled emails,
-- sent emails and invoice emails are untouched. Safe to run more than once.

create unique index if not exists uniq_email_messages_staff_reminder_occurrence
  on public.email_messages (staff_id, reminder_kind, reminder_event_date)
  where staff_id is not null and child_id is null and reminder_kind is not null and status <> 'failed';

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'staff_birthday_design',
  'Staff birthday (design)',
  'everyday',
  'gift',
  'Happy Birthday, {{parent_name}}! 💜',
  'HAPPY BIRTHDAY,
{{parent_name}}!

KIA ORA {{parent_name}},

From all of us at Beach Kids, happy birthday!

Thank you for everything you bring to our team and to the tamariki and whānau every day. We’re lucky to have you as part of the Beach Kids whānau.

We hope you have a wonderful day celebrating with your favourite people, with plenty of laughter and cake!

Ngā mihi nui,
The Beach Kids team',
  true,
  52,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"sbday-logo","type":"logo","width":120,"align":"center"},{"id":"sbday-banner","type":"banner","art":{"builtin":"birthday"},"tint":"#ece6f3","kicker":"Happy Birthday,","title":"{{parent_name}}!"},{"id":"sbday-greeting","type":"heading","html":"Kia ora {{parent_name}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"sbday-message","type":"text","html":"<p>From all of us at Beach Kids, happy birthday!</p><p>Thank you for everything you bring to our team and to the tamariki and whānau every day. We’re lucky to have you as part of the Beach Kids whānau.</p><p>We hope you have a wonderful day celebrating with your favourite people, with plenty of laughter and cake!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"sbday-signoff","type":"text","html":"<p>Ngā mihi nui,<br><strong>The Beach Kids team</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}}]}'::jsonb,
  'Birthday wishes from all of us at Beach Kids.'
)
on conflict (key) do nothing;
