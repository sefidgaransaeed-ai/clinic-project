import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { requireRole } from "@/lib/auth";
import { formatJalaliDateTime, toPersianDigits } from "@/lib/format";
import { UnansweredAnswerForm } from "@/modules/chatbot/components/unanswered-answer-form";
import { chatbotStats, listUnanswered } from "@/modules/chatbot/data";

export const metadata: Metadata = {
  title: "پرسش‌های بی‌پاسخ",
};

/**
 * صفحهٔ «پرسش‌های بی‌پاسخ» — کار `p1-15`. صاحبش **سعید (نفر اول)**.
 *
 * منطق خواندن در `src/modules/chatbot/data.ts` است و این فایل فقط صدایش می‌زند.
 *
 * بازنگری H-7 (سند 0014): پرسشی که پزشک با دکمهٔ «پاسخ تأییدشده» پاسخ می‌دهد،
 * هم‌زمان به پرسش‌های پرتکرار اضافه می‌شود و از صف خارج می‌شود. تاریخچه حذف
 * نمی‌شود؛ با «نمایش رسیدگی‌شده‌ها» دیده می‌شود.
 *
 * کارت بالای صفحه عملکرد چت‌بات را در ۳۰ روز گذشته نشان می‌دهد: نرخ پاسخ فقط روی
 * پرسش‌های اجرایی حساب می‌شود (سلام و پرسش پزشکی جدا).
 *
 * درج در پرسش‌های پرتکرار فقط با نقش پزشک ممکن است (سیاست RLS)؛ منشی فهرست را
 * می‌بیند ولی دکمهٔ پاسخ را ندارد.
 */
export default async function ChatbotPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; resolved?: string }>;
}) {
  const user = await requireRole(["doctor", "secretary"]);
  // بازهٔ «۳۰ روز اخیر» باید لحظهٔ درخواست باشد، نه لحظهٔ ساخت (الگوی صفحهٔ بازخوردها).
  await connection();
  const canAnswer = user.role === "doctor";

  const params = await searchParams;
  const requested = Number(params.page ?? "1");
  const page = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 1;
  const showResolved = params.resolved === "1";

  const [stats, list] = await Promise.all([
    chatbotStats(30),
    listUnanswered(page, { includeResolved: showResolved }),
  ]);
  const { rows, nextPage } = list;

  const pageHref = (target: number) => {
    const query = new URLSearchParams();
    if (target > 1) query.set("page", String(target));
    if (showResolved) query.set("resolved", "1");
    const suffix = query.toString();
    return suffix ? `/panel/chatbot?${suffix}` : "/panel/chatbot";
  };

  const rate = stats.answerRate === null ? "—" : `${toPersianDigits(Math.round(stats.answerRate * 100))}٪`;

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-base font-bold">پرسش‌های بی‌پاسخ و عملکرد چت‌بات</h2>
        <p className="text-sm opacity-70">
          پرسشی که پاسخ تأییدشده بگیرد، همان لحظه به دانش چت‌بات اضافه می‌شود و از این
          به بعد در سایت، تلگرام و بله پاسخ داده می‌شود.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`پرسش‌های ${toPersianDigits(stats.days)} روز`} value={toPersianDigits(stats.total)} />
        <StatCard label="نرخ پاسخ" value={rate} tone="good" />
        <StatCard label="بی‌پاسخ در این بازه" value={toPersianDigits(stats.unanswered)} tone="bad" />
        <StatCard label="در صف رسیدگی" value={toPersianDigits(stats.openUnanswered)} />
      </div>

      {stats.topUnanswered.length > 0 ? (
        <div className="rounded-xl border border-black/10 p-4 dark:border-white/15">
          <h3 className="text-sm font-bold">پرتکرارترین پرسش‌های بی‌پاسخ</h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {stats.topUnanswered.map((item) => (
              <li key={item.question} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{item.question}</span>
                {item.count > 1 ? (
                  <span className="shrink-0 rounded-full bg-black/5 px-2 py-0.5 text-xs font-bold dark:bg-white/10">
                    {toPersianDigits(item.count)} بار
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{showResolved ? "رسیدگی‌شده‌ها" : "در انتظار پاسخ"}</h3>
        <Link
          href={showResolved ? "/panel/chatbot" : "/panel/chatbot?resolved=1"}
          className="rounded-lg border border-black/15 px-3 py-1.5 text-xs font-bold transition hover:border-black/40 dark:border-white/20 dark:hover:border-white/50"
        >
          {showResolved ? "بازگشت به صف" : "نمایش رسیدگی‌شده‌ها"}
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-black/10 p-6 text-center text-sm opacity-70 dark:border-white/15">
          {page > 1
            ? "این صفحه خالی است."
            : showResolved
              ? "هنوز پرسشی رسیدگی نشده است."
              : "هیچ پرسش بی‌پاسخی در انتظار نیست."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-col gap-3 rounded-xl border border-black/10 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/15"
            >
              <div className="min-w-0 space-y-1">
                <p className="break-words text-sm leading-6">{row.question}</p>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-60">
                  <span>{formatJalaliDateTime(row.createdAt)}</span>
                  <span>{channelLabel(row.channel)}</span>
                  {row.resolvedAt ? <span>رسیدگی: {formatJalaliDateTime(row.resolvedAt)}</span> : null}
                </p>
              </div>
              {!row.resolvedAt && canAnswer ? <UnansweredAnswerForm id={row.id} /> : null}
            </li>
          ))}
        </ul>
      )}

      {(page > 1 || nextPage) && (
        <nav className="flex items-center justify-between gap-3 text-sm" aria-label="صفحه‌بندی">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="rounded-lg border border-black/15 px-3 py-1.5 dark:border-white/20">
              صفحهٔ قبل
            </Link>
          ) : (
            <span />
          )}
          <span className="text-xs opacity-60">صفحهٔ {toPersianDigits(page)}</span>
          {nextPage ? (
            <Link href={pageHref(nextPage)} className="rounded-lg border border-black/15 px-3 py-1.5 dark:border-white/20">
              صفحهٔ بعد
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </section>
  );
}

function StatCard({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color =
    tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "bad" ? "text-rose-700 dark:text-rose-300" : "";
  return (
    <div className="rounded-xl border border-black/10 p-4 dark:border-white/15">
      <p className="text-xs opacity-60">{label}</p>
      <p className={`mt-1 text-2xl font-black ${color}`}>{value}</p>
    </div>
  );
}

/** نام فارسی کانال؛ مقدار پایگاه داده انگلیسی است */
function channelLabel(channel: string): string {
  switch (channel) {
    case "site":
      return "سایت";
    case "telegram":
      return "تلگرام";
    case "bale":
      return "بله";
    default:
      return channel;
  }
}
