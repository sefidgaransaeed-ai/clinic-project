"use client";

import { useActionState, useState } from "react";

import { JALALI_MONTH_NAMES, formatJalaliShortDate, getTehranDateKey, gregorianToJalali, jalaliMonthLength, jalaliToGregorian } from "../appointments/date";
import { toPersianDigits } from "@/lib/format";
import { cancelClosureAction, createClosureAction, reactivateClosureAction } from "./actions";
import { ScheduleConfirmationNotice } from "./schedule-confirmation-ui";
import type { ClosureEntry, WorkingHoursActionState } from "./types";
import { CLOSURE_REASON_MAX_LENGTH } from "./validation";

/**
 * فرم‌های تعطیلی (سمت مرورگر). کنترل دسترسی اینجا نیست: هر action خودش `requireRole(["doctor"])` دارد
 * و لایهٔ داده و RLS پشتش هستند. هیچ دکمهٔ حذفی وجود ندارد؛ فقط لغو (`is_active = false`) و فعال‌سازی دوباره.
 * وضعیت همیشه با متن نوشته می‌شود («فعال» / «لغوشده»)، نه فقط با رنگ.
 */

const initialState: WorkingHoursActionState = { error: null, ok: false };

const inputClass =
  "w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/50";

const primaryButtonClass =
  "rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-white dark:text-black";

const secondaryButtonClass =
  "rounded-lg border border-black/15 px-3 py-1.5 text-sm hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10";

function FormMessages({ state, successText }: { state: WorkingHoursActionState; successText: string }) {
  return (
    <>
      {state.error ? (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {successText}
        </p>
      ) : null}
    </>
  );
}

/** ثبت تعطیلیِ تازه. تاریخ همان `YYYY-MM-DD` میلادیِ ورودی تاریخ مرورگر است؛ نمایش شمسی در فهرست می‌آید. */
export function CreateClosureForm() {
  const [state, formAction, isPending] = useActionState(createClosureAction, initialState);
  // تاریخ با سه فهرست شمسی گرفته می‌شود، نه type="date" مرورگر: آن فیلد mm/dd/yyyy انگلیسی
  // و تقویم میلادی نشان می‌داد، خلاف قاعدهٔ « رابط فارسی و راست‌چین».
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  // کنترل‌شده: بعد از ارسال اول (هشدار) React مقدار فیلد کنترل‌نشده را پاک می‌کرد و دکمهٔ «تأیید می‌کنم»
  // با اعتبارسنجی مرورگر («این فیلد را پر کنید») متوقف می‌شد.
  const [reason, setReason] = useState("");
  const todayJalali = gregorianToJalali(getTehranDateKey(new Date()));
  const years = Array.from({ length: 3 }, (_, index) => todayJalali.year + index);
  const maxDay = month ? jalaliMonthLength(Number(year || todayJalali.year), Number(month)) : 31;
  // تاریخ میلادی همان چیزی است که action و پایگاه داده می‌خواهند؛ محاسبه‌اش این‌جاست.
  const date =
    year !== "" && month !== "" && day !== ""
      ? (jalaliToGregorian(Number(year), Number(month), Number(day)) ?? "")
      : "";
  const jalaliDate = date ? formatJalaliShortDate(date) : null;

  function changeMonth(value: string) {
    setMonth(value);
    if (value && day) {
      const length = jalaliMonthLength(Number(year || todayJalali.year), Number(value));
      if (Number(day) > length) setDay(String(length));
    }
  }

  const selectClass = `${inputClass} min-w-0`;

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <p id="closure-date-label" className="block text-xs font-medium">
            تاریخ تعطیلی
          </p>
          <div role="group" aria-labelledby="closure-date-label" className="grid grid-cols-3 gap-1.5">
            <select
              aria-label="روز"
              value={day}
              onChange={(event) => setDay(event.target.value)}
              aria-describedby="closure-date-jalali"
              className={selectClass}
            >
              <option value="">روز</option>
              {Array.from({ length: maxDay }, (_, index) => index + 1).map((item) => (
                <option key={item} value={item}>
                  {toPersianDigits(String(item))}
                </option>
              ))}
            </select>
            <select
              aria-label="ماه"
              value={month}
              onChange={(event) => changeMonth(event.target.value)}
              aria-describedby="closure-date-jalali"
              className={selectClass}
            >
              <option value="">ماه</option>
              {JALALI_MONTH_NAMES.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="سال"
              value={year}
              onChange={(event) => setYear(event.target.value)}
              aria-describedby="closure-date-jalali"
              className={selectClass}
            >
              <option value="">سال</option>
              {years.map((item) => (
                <option key={item} value={item}>
                  {toPersianDigits(String(item))}
                </option>
              ))}
            </select>
          </div>
          <input type="hidden" name="closureDate" value={date} />
          <p id="closure-date-jalali" role="status" aria-live="polite" className="min-h-5 text-xs opacity-80">
            {jalaliDate ? `روز انتخاب‌شده: ${jalaliDate}` : "روز، ماه و سال را انتخاب کنید."}
          </p>
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="closure-reason" className="block text-xs font-medium">
            دلیل تعطیلی
          </label>
          <input
            id="closure-reason"
            name="reason"
            type="text"
            required
            maxLength={CLOSURE_REASON_MAX_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <FormMessages state={state} successText="تعطیلی ثبت شد." />
      {state.confirmation ? <ScheduleConfirmationNotice confirmation={state.confirmation} isPending={isPending} /> : null}

      <button type="submit" disabled={isPending || date === ""} className={primaryButtonClass}>
        {isPending ? "در حال ثبت…" : "ثبت تعطیلی"}
      </button>
    </form>
  );
}


function CancelClosureButton({ id }: { id: string }) {
  const [state, formAction, isPending] = useActionState(cancelClosureAction, initialState);

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={isPending} className={secondaryButtonClass}>
        {isPending ? "در حال انجام…" : "لغو تعطیلی و باز کردن روز برای نوبت‌گیری"}
      </button>
      <p className="max-w-xs text-xs opacity-70">با لغو، این روز دوباره برای مراجعان قابل نوبت‌گیری می‌شود.</p>
      <FormMessages state={state} successText="تعطیلی لغو شد؛ روز دوباره برای مراجعان قابل نوبت‌گیری است." />
    </form>
  );
}

function ReactivateClosureButton({ id }: { id: string }) {
  const [state, formAction, isPending] = useActionState(reactivateClosureAction, initialState);

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={isPending} className={secondaryButtonClass}>
        {isPending ? "در حال انجام…" : "فعال‌سازی دوباره"}
      </button>
      <FormMessages state={state} successText="تعطیلی دوباره فعال شد." />
      {state.confirmation ? <ScheduleConfirmationNotice confirmation={state.confirmation} isPending={isPending} /> : null}
    </form>
  );
}

/** یک تعطیلی: تاریخ شمسی، دلیل، برچسب وضعیت و دکمهٔ لغو (برای فعال) یا فعال‌سازی دوباره (برای لغوشده). */
export function ClosureRow({ closure }: { closure: ClosureEntry }) {
  return (
    <li className="space-y-2 rounded-lg border border-black/10 px-3 py-3 dark:border-white/15">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm font-medium">{formatJalaliShortDate(closure.closureDate)}</span>
        {closure.isActive ? (
          <span className="text-xs text-emerald-700 dark:text-emerald-400">فعال</span>
        ) : (
          <span className="text-xs opacity-60">لغوشده</span>
        )}
        <div className="ms-auto">
          {closure.isActive ? <CancelClosureButton id={closure.id} /> : <ReactivateClosureButton id={closure.id} />}
        </div>
      </div>
      {closure.reason ? <p className="text-xs opacity-70">دلیل: {closure.reason}</p> : null}
      {closure.isActive ? null : (
        <p className="text-xs opacity-60">این تعطیلی لغو شده است و روز برای نوبت‌گیری باز است.</p>
      )}
    </li>
  );
}
