import type { Metadata } from "next";
import "@/modules/site/theme.css";
import { headers } from "next/headers";
import { formatTehranTime } from "@/lib/format";
import { requireRole } from "@/lib/auth";
import { SurveyLinks } from "@/modules/feedback/components/survey-links";
import { getSurveyLinkRows } from "@/modules/feedback/data";
import { dateStamp, surveyUrl } from "@/modules/feedback/rules";

export const metadata: Metadata = {
  title: "لینک‌های نظرسنجی",
};

/**
 * لینک‌های نظرسنجی — پزشک و منشی (کار p3-09). رابط و منطق در src/modules/feedback است.
 *
 * فهرست همهٔ نوبت‌های انجام‌شدهٔ ۳۰ روز اخیر را می‌آورد، با یا بدون لینک؛ پس لینکی که
 * ساخته می‌شود با تازه‌شدن صفحه هم می‌ماند و همیشه قابل کپی است.
 *
 * قفل سه لایه دارد: proxy، requireRole همین‌جا و در action ساختن لینک، و خود تابع‌های پایگاه
 * داده که is_staff را بررسی می‌کنند. منشی فقط لینک می‌سازد؛ به جدول surveys و نتیجه‌ها راه
 * ندارد (H-10).
 */
export default async function SurveyLinksPage() {
  await requireRole(["doctor", "secretary"]);

  const [rows, head] = await Promise.all([getSurveyLinkRows(30), headers()]);
  const host = head.get("x-forwarded-host") ?? head.get("host");
  const protocol = head.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : "";

  return (
    <SurveyLinks
      rows={rows.map((row) => ({
        appointmentId: row.appointmentId,
        patientName: row.patientName,
        time: formatTehranTime(row.startsAt),
        stamp: dateStamp(row.startsAt),
        url: row.token && origin ? surveyUrl(origin, row.token) : null,
        submitted: row.submittedAt !== null,
      }))}
    />
  );
}
