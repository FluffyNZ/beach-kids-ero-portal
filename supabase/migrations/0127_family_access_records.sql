-- 0127: Family access, stage A — records only.
--
-- 1. Three new permission purposes for the future family app. Every child
--    starts with nothing recorded, which counts as no. The wording is
--    marked unconfirmed, like the existing purposes, until it's checked.
-- 2. Restrictions can now say whether they also cover information and
--    photos about the child (null = not answered yet), and there's a new
--    kind for orders that limit information only, not collection.
--
-- No parent role, login, link or share is created here. Nothing existing
-- is changed or removed. Safe to run more than once.

-- 1. Permission purposes -------------------------------------------------

insert into public.child_permission_purposes (key, label, enrolment_wording, who_sees, staff_guidance, is_image_use, wording_confirmed, sort_order)
values
  ('image_family_app',
   'Images shared with our whānau',
   'Beach Kids may share photos and updates of my child with me and my child''s other linked whānau in the Earlydesk family app.',
   'Only the people the centre has linked to this child in the family app.',
   'Needed before any photo of this child is shared with their own family in the app.',
   true, false, 90),
  ('image_family_group',
   'Images in group photos with other families',
   'My child may appear in group photos and room updates shared with other Beach Kids families in the app. Nothing is public.',
   'Families of other children in the same group photo or room update, inside the family app only.',
   'Needed before a photo where this child can be identified is shared with any other family.',
   true, false, 100),
  ('image_family_group_save',
   'Images other families can save',
   'Other families may download group photos that include my child, for their own family''s use.',
   'Families of other children in the same group photo, who can then keep a copy.',
   'Needed before another family can download a group photo where this child can be identified.',
   true, false, 110)
on conflict (key) do nothing;

-- 2. Restrictions ---------------------------------------------------------

alter table public.child_access_restrictions
  add column if not exists covers_information boolean;

comment on column public.child_access_restrictions.covers_information is
  'Does this restriction also cover information and photos about the child? null = not answered yet (treated as yes until a manager answers).';

alter table public.child_access_restrictions drop constraint if exists child_access_restrictions_kind_check;
alter table public.child_access_restrictions add constraint child_access_restrictions_kind_check
  check (kind = any (array['must_not_collect'::text, 'no_contact_or_collection'::text, 'conditional_only'::text, 'information_only'::text]));

-- An information-only restriction always covers information.
alter table public.child_access_restrictions drop constraint if exists child_access_restrictions_information_only;
alter table public.child_access_restrictions add constraint child_access_restrictions_information_only
  check (kind <> 'information_only' or covers_information is true);

-- 3. Pickup ---------------------------------------------------------------
-- An information-only restriction never changes who can collect a child.
-- Same view as before, with that kind left out of the pickup check.

create or replace view public.child_pickup_status with (security_invoker = true) as
 select c.id as contact_id,
    c.child_id,
    c.full_name,
    c.can_pick_up,
    c.forbidden_access,
    r.id as restriction_id,
    r.kind as restriction_kind,
    r.staff_instructions,
    r.match_type,
    (c.can_pick_up and (not c.forbidden_access) and (r.id is null)) as cleared_to_collect,
    (c.can_pick_up and (r.id is not null)) as conflict
   from (public.child_contacts c
     left join lateral ( select ar.id,
            ar.kind,
            ar.staff_instructions,
                case
                    when ((ar.contact_id = c.id) or ((ar.person_id is not null) and (ar.person_id = c.person_id))) then 'linked'::text
                    else 'name'::text
                end as match_type
           from public.child_access_restrictions ar
          where ((ar.child_id = c.child_id) and (ar.kind <> 'information_only') and (ar.archived_at is null) and ((ar.starts_on is null) or (ar.starts_on <= public.nz_today())) and ((ar.ends_on is null) or (ar.ends_on >= public.nz_today())) and ((ar.contact_id = c.id) or ((ar.person_id is not null) and (ar.person_id = c.person_id)) or (public.norm_person_name(ar.person_name) = public.norm_person_name(c.full_name))))
          order by
                case ar.kind
                    when 'no_contact_or_collection'::text then 0
                    when 'must_not_collect'::text then 1
                    else 2
                end
         limit 1) r on (true));
