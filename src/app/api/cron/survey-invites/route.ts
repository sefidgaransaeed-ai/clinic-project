import { runSurveyInvites } from "@/modules/feedback/send-survey-invites";
import { isCronAuthorized } from "@/modules/notifications/cron-auth";

// چند پیام و چند درج پایگاه داده؛ مثل کرون یادآوری به ۶۰ ثانیه نیاز دارد.
export const maxDuration = 60;

// دو بار در روز صدا زده می‌شود: ۲۱:۰۰ و ۹:۰۰ تهران (vercel.json).
// پاسخ فقط شمارش است؛ نه شماره، نه نام، نه متن پیام.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("cron survey-invites: CRON_SECRET روی سرور تنظیم نشده است");
    return new Response(null, { status: 500 });
  }
  if (!isCronAuthorized(request.headers.get("authorization"), secret)) {
    return new Response(null, { status: 401 });
  }

  try {
    return Response.json(await runSurveyInvites());
  } catch (error) {
    console.error(
      `cron survey-invites: اجرا ناموفق بود (${error instanceof Error ? error.name : "unknown"})`,
    );
    return new Response(null, { status: 500 });
  }
}
