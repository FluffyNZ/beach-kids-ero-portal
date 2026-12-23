-- 0158: First visit invitation (p206).
--
--   1. family_email_settings.enrol_url: the centre's public online enrolment
--      form, saved once by a manager and used by the "Start online enrolment"
--      button. It's a public web address, never a staff page, and it's never
--      part of a template or a migration. Empty until someone saves it.
--   2. family_email_enrol_url_set(text): the only way to change it. Management
--      logins only. An empty value removes it. Phone numbers saved on the same
--      row are left alone.
--   3. The shared "First visit invitation (design)" template, so its wording
--      can be edited. Added only if it isn't there: running this again never
--      replaces a saved edit.
--
-- Nothing is deleted. No family, child, enquiry, staff or email record is
-- changed, and nothing is sent, scheduled or switched on. Safe to run twice.
-- Needs 0142 (family_email_settings). Until this is run, the invitation still
-- works from its built-in wording, but without the enrolment button.

alter table public.family_email_settings add column if not exists enrol_url text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'family_email_settings_enrol_url_ok') then
    alter table public.family_email_settings add constraint family_email_settings_enrol_url_ok
      check (enrol_url is null or (length(enrol_url) <= 500 and enrol_url ~* '^https://[^[:space:]"''<>\\{}@/]+\.[^[:space:]"''<>\\{}@/]+(/[^[:space:]"''<>\\{}]*)?$'));
  end if;
end $$;

create or replace function public.family_email_enrol_url_set(p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v text := nullif(btrim(coalesce(p_url, '')), '');
  v_host text;
begin
  if not public.is_management() then raise exception 'enrol_url_not_authorised' using errcode = '42501'; end if;
  if v is not null then
    if length(v) > 500 or v !~* '^https://[^[:space:]"''<>\\{}@/]+\.[^[:space:]"''<>\\{}@/]+(/[^[:space:]"''<>\\{}]*)?$' then raise exception 'enrol_url_not_valid'; end if;
    v_host := lower(substring(v from '^[hH][tT][tT][pP][sS]://([^/?#:]+)'));
    -- Never one of Earlydesk's own (staff) pages, a bare IP address or a private name.
    if v_host ~ '(^|\.)earlydesk\.nz$' or v_host ~ '^[0-9.]+$' or v_host ~ '\.(local|localhost|internal|invalid)$' then raise exception 'enrol_url_not_valid'; end if;
  end if;
  insert into public.family_email_settings (id, enrol_url, updated_at, updated_by) values (true, v, now(), auth.uid())
  on conflict (id) do update set enrol_url = excluded.enrol_url, updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.family_email_enrol_url_set(text) from public, anon;
grant execute on function public.family_email_enrol_url_set(text) to authenticated;

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
select
  'first_visit_design',
  'First visit invitation (design)',
  'enrolment',
  'mail',
  'A little hello from Beach Kids Waihi 🌿',
  'COME IN
FOR A PLAY!

KIA ORA {{visit_parent}},

Thanks so much for getting in touch! It’s lovely to hear you’re thinking about Beach Kids for {{visit_child}}.

We’d love to welcome you both in for a visit, show you around and introduce you to our wonderful team. {{visit_child_start}} is more than welcome to have a play and explore while we have a chat and answer any questions you might have.

COME AND SAY HELLO!

We usually arrange first visits between

9.30am and 11.00am

If there’s a particular day that suits you, just reply to this email and we’ll organise a time together. We’d love to meet you!

THINKING ABOUT ENROLLING?

Whenever you’re ready, you can complete our online enrolment form below. It’s completely fine to come in for a visit first, too!

Start online enrolment:

Once we receive your form, we’ll have a look at your preferred days and get back to you about availability.

If there’s anything else you’d like to know in the meantime, please don’t hesitate to get in touch. We’re always happy to help!

Looking forward to meeting you and your whānau.

Ngā mihi,
{{visit_staff}}
The Beach Kids Waihi Team

----------

07 863 9022  ·  4 Elliot Street, Waihi',
  true,
  coalesce((select max(sort_order) from public.email_templates), 0) + 1,
  '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"fv-logo","type":"logo","width":96,"align":"center"},{"id":"fv-banner","type":"banner","art":{"builtin":"firstVisit"},"tint":"#fde8c2","kicker":"","title":"Come in<br>for a play!"},{"id":"fv-greeting","type":"heading","html":"Kia ora {{visit_parent}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"fv-reply","type":"text","html":"<p>{{personal_reply}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_reply"},{"id":"fv-open-email","type":"text","html":"<p>Thanks so much for getting in touch! It’s lovely to hear you’re thinking about Beach Kids for {{visit_child}}.</p><p>We’d love to welcome you both in for a visit, show you around and introduce you to our wonderful team. {{visit_child_start}} is more than welcome to have a play and explore while we have a chat and answer any questions you might have.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_email"},{"id":"fv-open-phone","type":"text","html":"<p>It was so lovely chatting with you earlier! As promised, I’ve popped some information below {{visit_topics}}.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_phone"},{"id":"fv-open-phone-only","type":"text","html":"<p>It was so lovely chatting with you earlier!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_phone_only"},{"id":"fv-open-popped","type":"text","html":"<p>Thanks so much for popping in to see us! It was lovely to meet you. I’ve included a little more information below, and you’re welcome to come back for a play.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_popped"},{"id":"fv-open-popped-only","type":"text","html":"<p>Thanks so much for popping in to see us! It was lovely to meet you, and you’re welcome to come back for a play.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_popped_only"},{"id":"fv-open-general","type":"text","html":"<p>Thanks for your interest in Beach Kids!</p><p>We’d love to welcome you in for a visit, show you around and introduce you to our wonderful team. {{visit_child_start}} is more than welcome to have a play and explore while we have a chat and answer any questions you might have.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_general"},{"id":"fv-s-visit","type":"heading","html":"Come and say hello!","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"fv_visit"},{"id":"fv-visit","type":"text","html":"<p>We usually arrange first visits between</p><p><strong>9.30am and 11.00am</strong></p><p>If there’s a particular day that suits you, just reply to this email and we’ll organise a time together. We’d love to meet you!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"visit","when":"fv_visit"},{"id":"fv-s-enrol","type":"heading","html":"Thinking about enrolling?","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"fv_enrol"},{"id":"fv-enrol","type":"text","html":"<p>Whenever you’re ready, you can complete our online enrolment form below. It’s completely fine to come in for a visit first, too!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_enrol"},{"id":"fv-enrol-button","type":"button","label":"Start online enrolment","url":"{{enrol_url}}","color":"#1d4a44","align":"center","wide":true,"when":"fv_enrol"},{"id":"fv-enrol-after","type":"text","html":"<p>Once we receive your form, we’ll have a look at your preferred days and get back to you about availability.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_enrol"},{"id":"fv-s-fees","type":"heading","html":"Session times and fees","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"fv_fees"},{"id":"fv-fees","type":"text","html":"<p>{{visit_fees}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_fees"},{"id":"fv-handbook","type":"handbook","title":"A little more about us","html":"<p>If you’d like to get to know us a little better before visiting, our whānau handbook has lots of helpful information about our centre, daily routines and what to expect.</p>","label":"Read our whānau handbook","fallback":"","look":"link","when":"fv_handbook"},{"id":"fv-anything","type":"text","html":"<p>If there’s anything else you’d like to know in the meantime, please don’t hesitate to get in touch. We’re always happy to help!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"keep":true},{"id":"fv-closing","type":"text","html":"<p>Looking forward to meeting you and your whānau.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_not_met","keep":true},{"id":"fv-closing-met","type":"text","html":"<p>Looking forward to seeing you and your whānau again.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_met","keep":true},{"id":"fv-signoff","type":"text","html":"<p>Ngā mihi,<br>{{visit_staff}}<br><strong>The Beach Kids Waihi Team</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"keep":true},{"id":"fv-rule","type":"divider","color":"#e8e5eb","keep":true},{"id":"fv-contact","type":"text","html":"<p><a href=\"tel:+6478639022\">07 863 9022</a> &nbsp;·&nbsp; 4 Elliot Street, Waihi</p>","style":{"font":"dm_sans","size":14,"color":"#625f6d","align":"left"},"keep":true}],"kind":"first_visit"}'::jsonb,
  'Come in for a play, meet our team and have a look around.'
on conflict (key) do nothing;
