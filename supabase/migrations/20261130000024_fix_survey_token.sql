-- اصلاح ساختن لینک نظرسنجی — ۹ آذر ۱۴۰۵
--
-- چرا: دکمهٔ «ساختن و کپی لینک» همیشه خطا می‌داد. تابع create_survey_link با
-- `set search_path = public, pg_temp` تعریف شده و gen_random_bytes از افزونهٔ
-- pgcrypto است که روی این پایگاه داده نصب نیست؛ نتیجه: خطای ۴۲۸۸۳
-- «function gen_random_bytes(integer) does not exist».
--
-- اصلاح: gen_random_uuid() در هستهٔ پستگرس ۱۳+ است و به افزونه نیاز ندارد.
-- خروجی uuid با حذف خط تیره ۳۲ نویسهٔ hex می‌شود، همان قالبی که isSurveyToken
-- در src/modules/feedback/rules.ts انتظار دارد.

create or replace function public.create_survey_link(p_appointment_id uuid)
returns text
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_token text;
begin
  if not public.is_staff() then
    raise exception 'دسترسی ندارید.';
  end if;
  if not exists (
    select 1 from public.appointments a where a.id = p_appointment_id and a.status = 'done'
  ) then
    raise exception 'فقط برای نوبتی که انجام شده می‌توان لینک ساخت.';
  end if;

  select s.token into v_token from public.surveys s where s.appointment_id = p_appointment_id;
  if v_token is not null then
    return v_token;
  end if;

  -- ۱۲۸ بیت تصادفی، بدون وابستگی به pgcrypto
  v_token := replace(gen_random_uuid()::text, '-', '');
  insert into public.surveys (appointment_id, token) values (p_appointment_id, v_token);
  return v_token;
end;
$$;
