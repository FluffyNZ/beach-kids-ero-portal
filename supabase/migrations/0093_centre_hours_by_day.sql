-- 0093: different opening hours on some weekdays (e.g. an earlier Friday close).
--
-- centre_opens / centre_closes (0092) stay as the usual hours. This column
-- holds only the weekdays that differ, keyed mon..fri:
--   {"fri": {"opens": "08:00", "closes": "15:30"}}
-- Empty means every weekday uses the usual hours. No data is changed.

alter table public.marketing_settings
  add column if not exists centre_hours_by_day jsonb not null default '{}'::jsonb;

comment on column public.marketing_settings.centre_hours_by_day is
  'Weekdays whose opening hours differ from centre_opens/centre_closes, e.g. {"fri":{"opens":"08:00","closes":"15:30"}}. Set in Settings → Usual opening hours.';
