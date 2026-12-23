-- Rollback for 0158 (first visit invitation). Drafts and sent emails are kept.
-- It refuses if someone has edited the shared template, so their wording is
-- never lost; copy it somewhere first, then remove it deliberately. The saved
-- enrolment form link is removed (it can be pasted in again).
do $$
begin
  if exists (select 1 from public.email_templates where key = 'first_visit_design' and updated_by is not null) then
    raise exception 'The First visit invitation template has been edited, so 0158 won''t be rolled back. Nothing was changed.';
  end if;
end $$;
delete from public.email_templates where key = 'first_visit_design' and updated_by is null;
drop function if exists public.family_email_enrol_url_set(text);
alter table public.family_email_settings drop constraint if exists family_email_settings_enrol_url_ok;
alter table public.family_email_settings drop column if exists enrol_url;
