-- 0091 — Postal address for each contact
--
-- * Adds an optional postal_address to each child's contact, and to the
--   shared person record used when a contact is linked between siblings.
-- * A linked person's address stays the same for every child, like their
--   name, phones and email already do. Roles and permissions still never
--   copy between children.
-- * Nothing is filled in by this update, and it's safe to run more than once.

alter table public.child_contacts add column if not exists postal_address text;
alter table public.whanau_people add column if not exists postal_address text;

create or replace function public.sync_whanau_person_to_child_contacts()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.child_contacts
     set full_name = new.full_name, phone = new.phone, alt_phone = new.alt_phone, email = new.email, postal_address = new.postal_address
   where person_id = new.id
     and (full_name, phone, alt_phone, email, postal_address) is distinct from (new.full_name, new.phone, new.alt_phone, new.email, new.postal_address);
  return new;
end $function$;
