-- Beach Kids ERO Self-Audit Portal
-- Migration 0066: Marketing internal titles + enquiry "how did you hear
-- about us?" answer.
--
-- FOR REVIEW — not yet applied. Run in the Supabase SQL editor after
-- 0065_child_contacts.sql. Adds three nullable columns; changes no
-- existing data and is safe to run more than once. The app already works
-- without it (these fields are simply skipped until it's run).

-- An internal name for a post (e.g. "Summer enrolment poster"). Shown only
-- to staff in Earlydesk; never posted. Separate from the public caption.
alter table marketing_posts add column if not exists title text;

-- What the FAMILY said when asked how they heard about Beach Kids,
-- recorded by staff. This is the family's own answer, not tracking data —
-- Earlydesk has no link or visit tracking. Null = not asked / not recorded.
alter table family_enquiries add column if not exists reported_source text;
alter table family_enquiries add column if not exists reported_source_detail text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'family_enquiries_reported_source_check') then
    alter table family_enquiries add constraint family_enquiries_reported_source_check
      check (reported_source is null or reported_source in ('facebook', 'instagram', 'google', 'word_of_mouth', 'drove_past', 'other'));
  end if;
end $$;

comment on column marketing_posts.title is 'Internal post title for staff; never published.';
comment on column family_enquiries.reported_source is 'How the family said they heard about Beach Kids (family-reported, not tracked).';
comment on column family_enquiries.reported_source_detail is 'Optional extra words from the family about how they heard about Beach Kids.';
