import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PublicBookingLoader } from "@/modules/appointments/public-booking-loader";
import { PUBLIC_BOOKING_MESSAGES } from "@/modules/appointments/public-booking-messages";
import "@/modules/appointments/theme.css";
import { doctorIdentity } from "@/modules/site/copy";
import { getSiteInfo } from "@/modules/site/data";

export const metadata: Metadata = {
  title: PUBLIC_BOOKING_MESSAGES.pageTitle,
};

/**
 * صفحهٔ عمومی درخواست نوبت؛ سرصفحهٔ کوتاه برای راه برگشت و بقیهٔ فرم.
 * منطق فرم در src/modules/appointments است.
 *
 * چرا سرصفحهٔ کوچک جدا و نه چیدمان کامل سایت: این صفحه عمداً تمرکز روی فرم دارد؛
 * فقط نام پزشک و راه برگشت لازم است، نه منوی کامل.
 */
export default async function NobatPage() {
  const siteInfo = await getSiteInfo();
  const doctor = doctorIdentity(siteInfo);

  return (
    <div dir="rtl" className="appointments-theme min-h-screen bg-slate-50 text-right text-slate-900">
      <header className="bg-[#262261] text-white">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4 sm:px-6">
          <span className="min-w-0 truncate text-sm font-bold">
            {doctor ? (
              <>
                <span className="sm:hidden">{doctor.name}</span>
                <span className="hidden sm:inline">{`${doctor.name} · ${doctor.title}`}</span>
              </>
            ) : (
              "مطب طب فیزیکی و توان‌بخشی"
            )}
          </span>
          <Link
            href="/"
            className="shrink-0 rounded-lg border border-white/30 px-3 py-1.5 text-xs font-bold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            بازگشت به سایت
          </Link>
        </div>
      </header>
      <main className="px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-xl">
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{PUBLIC_BOOKING_MESSAGES.pageTitle}</h1>
          <p className="mb-5 mt-3 text-base leading-7 text-slate-700">{PUBLIC_BOOKING_MESSAGES.intro}</p>
          <Suspense
            fallback={
              <p role="status" className="text-base text-slate-600">
                {PUBLIC_BOOKING_MESSAGES.datePreparing}
              </p>
            }
          >
            <PublicBookingLoader />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
