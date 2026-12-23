-- 0159: First visit invitation, new look and words (p207).
--
-- Updates the one shared "First visit invitation (design)" template that 0158
-- added. It is the same row: no second template is made.
--
-- It only changes it while it is still exactly what 0158 saved. If anyone has
-- edited it, nothing is changed and their words and look are kept. Drafts,
-- scheduled and sent emails keep the design they were saved with. Safe to run
-- twice. No family, enquiry or settings row is touched, and nothing is sent.

update public.email_templates set
  subject = 'We’d love to meet you {{visit_who}}! 🌿',
  preview_text = 'Come in for a play, meet our kaiako and see what a morning at Beach Kids looks like.',
  body = 'COME IN
FOR A PLAY!

KIA ORA {{visit_parent}},

Thanks so much for getting in touch! It’s lovely to hear you’re thinking about Beach Kids for {{visit_child}}. We’d love to have you both come in and spend a little time with us.

If {{visit_child}} heads straight for the sandpit, we can chat there. If they’d rather sit on your knee and take it all in, that’s lovely too. We’ll follow their lead.

We usually arrange first visits between

9.30am and 11.00am

Just reply with a day that suits you and we’ll find a time together.

Visits are free, and there’s nothing to bring or fill in beforehand.

A LITTLE ABOUT BEACH KIDS

We’re a family-owned centre here in Waihi. You’ll meet our kaiako and see what a morning at Beach Kids looks like. We’d love to hear what {{visit_child}} enjoys and what’s important to your whānau.

----------

READY WHEN YOU ARE

You’re welcome to visit before you decide. If you’d like to get started now, we’ll check your preferred days and get back to you once we receive your form.

Start online enrolment:

We’re looking forward to meeting you and {{visit_child}}!

Ngā mihi,
{{visit_staff}}
The Beach Kids Waihi Team

----------

07 863 9022  ·  4 Elliot Street, Waihi',
  design = '{"version":1,"background":"#faf9f6","theme":"earlydesk","blocks":[{"id":"fv-logo","type":"logo","width":120,"align":"center"},{"id":"fv-banner","type":"banner","art":{"builtin":"firstVisit"},"tint":"#fde8c2","kicker":"","title":"Come in<br>for a play!"},{"id":"fv-greeting","type":"heading","html":"Kia ora {{visit_parent}},","style":{"font":"dm_sans","size":18,"color":"#292735","align":"left"}},{"id":"fv-reply","type":"text","html":"<p>{{personal_reply}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_reply"},{"id":"fv-open-email","type":"text","html":"<p>Thanks so much for getting in touch! It’s lovely to hear you’re thinking about Beach Kids for {{visit_child}}. We’d love to have you both come in and spend a little time with us.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_email"},{"id":"fv-open-phone","type":"text","html":"<p>It was so lovely chatting with you earlier! As promised, I’ve popped some information below {{visit_topics}}.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_phone"},{"id":"fv-open-phone-only","type":"text","html":"<p>It was so lovely chatting with you earlier!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_phone_only"},{"id":"fv-open-popped","type":"text","html":"<p>Thanks so much for popping in to see us! It was lovely to meet you. I’ve included a little more information below, and you’re welcome to come back for a play.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_popped"},{"id":"fv-open-popped-only","type":"text","html":"<p>Thanks so much for popping in to see us! It was lovely to meet you, and you’re welcome to come back for a play.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_popped_only"},{"id":"fv-open-general","type":"text","html":"<p>Thanks for your interest in Beach Kids! We’d love to have you come in and spend a little time with us.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_general"},{"id":"fv-welcome","type":"text","html":"<p>If {{visit_child}} heads straight for the sandpit, we can chat there. If they’d rather sit on your knee and take it all in, that’s lovely too. We’ll follow their lead.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"fv-visit","type":"text","html":"<p>We usually arrange first visits between</p><p><strong>9.30am and 11.00am</strong></p><p><strong>Just reply with a day that suits you</strong> and we’ll find a time together.</p><p>Visits are free, and there’s nothing to bring or fill in beforehand.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"panel":"visit","when":"fv_visit"},{"id":"fv-s-about","type":"heading","html":"A little about Beach Kids","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"}},{"id":"fv-about","type":"text","html":"<p>We’re a family-owned centre here in Waihi. You’ll meet our kaiako and see what a morning at Beach Kids looks like. We’d love to hear what {{visit_child}} enjoys and what’s important to your whānau.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"}},{"id":"fv-handbook","type":"handbook","title":"","html":"<p>Our whānau handbook covers our rooms, daily routines and fees.</p>","label":"Read our whānau handbook","fallback":"","look":"link","when":"fv_handbook"},{"id":"fv-s-fees","type":"heading","html":"Session times and fees","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"fv_fees"},{"id":"fv-fees","type":"text","html":"<p>{{visit_fees}}</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_fees"},{"id":"fv-enrol-rule","type":"divider","color":"#e8e5eb","when":"fv_enrol"},{"id":"fv-s-enrol","type":"heading","html":"Ready when you are","style":{"font":"dm_sans","size":21,"color":"#1d4a44","align":"left"},"when":"fv_enrol"},{"id":"fv-enrol","type":"text","html":"<p>You’re welcome to visit before you decide. If you’d like to get started now, we’ll check your preferred days and get back to you once we receive your form.</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_enrol"},{"id":"fv-enrol-button","type":"button","label":"Start online enrolment","url":"{{enrol_url}}","color":"#1d4a44","align":"center","wide":true,"when":"fv_enrol"},{"id":"fv-closing","type":"text","html":"<p>We’re looking forward to meeting you and {{visit_child}}!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_not_met","keep":true},{"id":"fv-closing-met","type":"text","html":"<p>We’re looking forward to seeing you and {{visit_child}} again!</p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"when":"fv_met","keep":true},{"id":"fv-signoff","type":"text","html":"<p>Ngā mihi,<br>{{visit_staff}}<br><strong>The Beach Kids Waihi Team</strong></p>","style":{"font":"dm_sans","size":16,"color":"#292735","align":"left"},"keep":true},{"id":"fv-rule","type":"divider","color":"#e8e5eb","keep":true},{"id":"fv-contact","type":"text","html":"<p><a href=\"tel:+6478639022\">07 863 9022</a> &nbsp;·&nbsp; 4 Elliot Street, Waihi</p>","style":{"font":"dm_sans","size":14,"color":"#625f6d","align":"left"},"keep":true}],"kind":"first_visit","edition":2}'::jsonb,
  updated_at = now()
where key = 'first_visit_design'
  and updated_by is null
  and md5(design::text) = 'aacaaad168e9743d0c71ea044ad01c50'
  and md5(body) = 'da0e560bf17937216a99a4045e17ca5a'
  and md5(subject) = '3ace3c9b5283a3cb98f5214851b8d3ee'
  and md5(coalesce(preview_text, '')) = '8c59951e0971d22240e1c1e5bfd35c85';
