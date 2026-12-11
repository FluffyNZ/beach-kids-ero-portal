-- 0094: Design emails (visual editor in Email → Design email).
--
-- 1. email_messages: the design (sections as JSON), the inbox preview text,
--    and approval. A design email can only be sent once it's approved, and
--    approved_hash records exactly what was approved (subject, preview text,
--    design and recipients) — any change after that needs approving again.
-- 2. email_templates: a template can hold a design too.
-- 3. A storage bucket for photos in design emails. It's PUBLIC so photos
--    show for families without logging in to Earlydesk. Files get random,
--    unguessable names; only signed-in Earlydesk users can upload; nobody
--    can list the bucket. Files are never overwritten, so changing a draft
--    never changes a template or an email already sent.
-- 4. The built-in "Beach Kids Newsletter" design template (placeholder
--    photos and wording only).
-- Nothing existing is changed or removed.

alter table public.email_messages
  add column if not exists design jsonb,
  add column if not exists preview_text text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references public.profiles(id),
  add column if not exists approved_hash text;

comment on column public.email_messages.design is 'Design email sections (JSON). Null for quick emails.';
comment on column public.email_messages.approved_hash is 'Fingerprint of the subject, preview text, design and recipients when approved. A change clears approval.';

alter table public.email_templates
  add column if not exists design jsonb,
  add column if not exists preview_text text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('email-images', 'email-images', true, 10485760, array['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists email_images_bucket_insert_authenticated on storage.objects;
create policy email_images_bucket_insert_authenticated on storage.objects
  for insert with check (bucket_id = 'email-images' and auth.role() = 'authenticated');

drop policy if exists email_images_bucket_select_authenticated on storage.objects;
create policy email_images_bucket_select_authenticated on storage.objects
  for select using (bucket_id = 'email-images' and auth.role() = 'authenticated');

insert into public.email_templates (key, label, category, icon, subject, body, is_active, sort_order, design, preview_text)
values (
  'beach_kids_newsletter',
  'Beach Kids Newsletter',
  'everyday',
  'mail',
  'Beach Kids Newsletter',
  'BEACH KIDS NEWSLETTER

Kia ora {{parent_name}},

Welcome to this month''s newsletter. Here''s a look at what the tamariki have been learning and exploring, and a few things coming up at the centre.

WHAT WE''VE BEEN UP TO

Write a few lines about the photos above.

NOTICES

A few reminders for whānau:

- First notice: add the details here.
- Second notice: add the details here.
- Third notice: add the details here.

----------

Ngā mihi nui,
The Beach Kids team',
  true,
  (select coalesce(max(sort_order), 0) + 1 from public.email_templates),
  '{"version":1,"background":"#ffffff","blocks":[{"id":"nl-logo","type":"logo","width":200,"align":"center"},{"id":"nl-feature","type":"photo","photo":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}}},{"id":"nl-title","type":"heading","html":"Beach Kids Newsletter","style":{"font":"arial_black","size":30,"color":"#111111","align":"center"}},{"id":"nl-intro","type":"text","html":"<p>Kia ora {{parent_name}},</p><p>Welcome to this month''s newsletter. Here''s a look at what the tamariki have been learning and exploring, and a few things coming up at the centre.</p>","style":{"font":"arial","size":16,"color":"#4a5866","align":"center"}},{"id":"nl-photos-title","type":"heading","html":"What we''ve been up to","style":{"font":"arial_black","size":24,"color":"#111111","align":"center"}},{"id":"nl-photos","type":"photos2","left":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}},"right":{"src":null,"path":null,"alt":"","caption":"","width":null,"height":null,"people":{"status":"unknown"}}},{"id":"nl-photos-text","type":"text","html":"<p>Write a few lines about the photos above.</p>","style":{"font":"arial","size":16,"color":"#4a5866","align":"left"}},{"id":"nl-notice-title","type":"heading","html":"Notices","style":{"font":"arial_black","size":24,"color":"#111111","align":"center"}},{"id":"nl-notice","type":"text","html":"<p>A few reminders for whānau:</p><ul><li><strong>First notice:</strong> add the details here.</li><li><strong>Second notice:</strong> add the details here.</li><li><strong>Third notice:</strong> add the details here.</li></ul>","style":{"font":"arial","size":16,"color":"#4a5866","align":"left"}},{"id":"nl-divider","type":"divider","color":"#dddddd"},{"id":"nl-signoff","type":"text","html":"<p>Ngā mihi nui,<br>The Beach Kids team</p>","style":{"font":"arial","size":16,"color":"#4a5866","align":"center"}}]}'::jsonb,
  'News, photos and notices from Beach Kids this month'
)
on conflict (key) do nothing;
