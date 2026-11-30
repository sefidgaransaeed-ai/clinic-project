-- لینک پایدار نظرسنجی و ارسال خودکار آن با ربات — ۹ آذر ۱۴۰۵
--
-- دو مشکل که با هم حل می‌شوند:
--
-- ۱) صفحهٔ «لینک نظرسنجی» فقط نوبت‌های *بدون* لینک را نشان می‌داد. بعد از ساختن لینک،
--    صفحه دوباره خوانده می‌شد و کارت با لینکش از فهرست می‌رفت؛ پزشک فرصت کپی نداشت.
--    تابع تازهٔ done_appointments_for_survey همهٔ نوبت‌های انجام‌شدهٔ چند روز اخیر را
--    با توکن موجودشان برمی‌گرداند؛ فهرست پایدار می‌ماند.
--
-- ۲) ارسال دستی. حالا یادآوری نظرسنجی می‌تواند خودکار باشد: کرون شب و صبح، برای
--    نوبت‌های انجام‌شدهٔ نزدیک، لینک را برای مراجع در تلگرام/بله می‌فرستد.
--    survey_invites جلوی ارسال دوباره را می‌گیرد.

-- ------------------------------------------------- فهرست پایدار لینک‌ها
-- token و submitted_at فقط برای کارکنان؛ تابع خود is_staff را بررسی می‌کند.
create or replace function public.done_appointments_for_survey(p_days int default 30)
returns table (
  appointment_id uuid,
  starts_at      timestamptz,
  patient_name   text,
  token          text,
  submitted_at   timestamptz
)
language sql stable
security definer set search_path = public, pg_temp
as $$
  select a.id,
         a.starts_at,
         coalesce(p.full_name, a.requester_name, 'بدون نام'),
         s.token,
         s.submitted_at
  from public.appointments a
  left join public.patients p on p.id = a.patient_id
  left join public.surveys s on s.appointment_id = a.id
  where public.is_staff()
    and a.status = 'done'
    and a.ends_at > now() - make_interval(days => greatest(p_days, 1))
  order by a.starts_at desc;
$$;

revoke execute on function public.done_appointments_for_survey(int) from public, anon;
grant execute on function public.done_appointments_for_survey(int) to authenticated;

-- ------------------------------------------- ثبت ارسال خودکار نظرسنجی
create table public.survey_invites (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  platform       text not null check (platform in ('telegram', 'bale')),
  sent_at        timestamptz not null default now(),
  unique (appointment_id, platform)
);

comment on table public.survey_invites is
  'هر (نوبت، پیام‌رسان) که لینک نظرسنجی‌اش با ربات فرستاده شده؛ از ارسال دوباره جلوگیری می‌کند.';

alter table public.survey_invites enable row level security;
revoke all on public.survey_invites from anon;

create policy survey_invites_doctor_read on public.survey_invites
  for select to authenticated using (public.is_doctor());
