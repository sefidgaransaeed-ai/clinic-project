-- دانش چت‌بات از پرسش‌های بی‌پاسخ + سنجش عملکرد — ۹ آذر ۱۴۰۵
--
-- چرا: تصمیم H-7 می‌گفت فهرست بی‌پاسخ‌ها انبار می‌شود و ستون «رسیدگی شد» ندارد.
-- صاحب محصول خواست پرسشی که بی‌پاسخ ماند همان‌جا پاسخ بگیرد، به دانش چت‌بات
-- اضافه شود و از آن به بعد پاسخ داده شود؛ و عملکرد چت‌بات سنجیده شود.
-- برای سنجش، هر پرسش (نه فقط بی‌پاسخ) با نتیجه‌اش ثبت می‌شود.
-- بازنگری H-7 در docs/decisions/0014 ثبت شده است.

-- ---------------------------------------------------- صف بی‌پاسخ‌ها
alter table public.chatbot_unanswered
  add column if not exists resolved_at timestamptz,
  add column if not exists faq_item_id uuid references public.faq_items (id) on delete set null;

comment on column public.chatbot_unanswered.resolved_at is
  'بازنگری H-7 (سند 0014): زمان اضافه‌شدن پرسش به پرسش‌های پرتکرار؛ null یعنی هنوز بی‌پاسخ.';
comment on column public.chatbot_unanswered.faq_item_id is
  'ردیف پرسش‌های پرتکرار که از این پرسش ساخته شد.';

create index if not exists chatbot_unanswered_open_idx
  on public.chatbot_unanswered (created_at desc)
  where resolved_at is null;

-- پزشک و منشی می‌توانند ردیف را رسیدگی‌شده کنند؛ فقط از اکشن سرور با نشست خودشان.
create policy chatbot_unanswered_staff_update on public.chatbot_unanswered
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- ------------------------------------------------------ سنجش عملکرد
create table public.chatbot_events (
  id               uuid primary key default gen_random_uuid(),
  question         text not null check (char_length(question) <= 300),
  channel          text not null check (channel in ('site', 'telegram', 'bale')),
  -- answered: پاسخ از پرسش‌های پرتکرار یا کارت مطب داده شد
  -- greeting/medical: پرسش اجرایی نبود (سلام، پرسش پزشکی)
  -- none: پاسخ پیدا نشد و در صف بی‌پاسخ‌ها ثبت شد
  outcome          text not null check (outcome in ('answered', 'greeting', 'medical', 'none')),
  matched_question text check (char_length(matched_question) <= 300),
  created_at       timestamptz not null default now()
);

create index chatbot_events_created_idx on public.chatbot_events (created_at desc);

alter table public.chatbot_events enable row level security;
-- جدول تازه سهم پیش‌فرض anon را دارد؛ هیچ دسترسی مستقیمی نباید داشته باشد.
revoke all on public.chatbot_events from anon;

create policy chatbot_events_staff_read on public.chatbot_events
  for select to authenticated using (public.is_staff());

-- ثبت رویداد از ویجت عمومی: بدون نشست، پس فقط از راه این تابع و با همان قواعد
-- طول و کانال. پرسش کاملاً تکراری در ۱۰ ثانیه دو بار شمرده نمی‌شود
-- (کلیک دوباره یا ارسال دوباره یک پیام).
create or replace function public.log_chatbot_event(
  p_question text,
  p_channel  text,
  p_outcome  text,
  p_matched  text default null
) returns boolean
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if char_length(coalesce(trim(p_question), '')) = 0 then
    raise exception 'پرسش خالی است.';
  end if;
  if char_length(p_question) > 300 then
    raise exception 'پرسش نباید از ۳۰۰ حرف بیشتر باشد.';
  end if;
  if p_channel not in ('site', 'telegram', 'bale') then
    raise exception 'کانال نامعتبر است.';
  end if;
  if p_outcome not in ('answered', 'greeting', 'medical', 'none') then
    raise exception 'نتیجه نامعتبر است.';
  end if;

  if exists (
    select 1
    from public.chatbot_events e
    where e.question = trim(p_question)
      and e.channel = p_channel
      and e.created_at > now() - interval '10 seconds'
  ) then
    return false;
  end if;

  insert into public.chatbot_events (question, channel, outcome, matched_question)
  values (
    trim(p_question),
    p_channel,
    p_outcome,
    nullif(trim(coalesce(p_matched, '')), '')
  );
  return true;
end;
$$;

-- ویجت سایت با کلید anon کار می‌کند
grant execute on function public.log_chatbot_event(text, text, text, text) to anon, authenticated;
