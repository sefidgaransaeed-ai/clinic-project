import "server-only";

/**
 * ارسال ایمیل اعلان با Resend — فقط fetch، بدون بستهٔ تازه.
 *
 * محدودیت سرویس رایگان: تا وقتی دامنه‌ای در Resend تأیید نشده، فرستادن فقط به
 * ایمیل خودِ صاحب حساب ممکن است؛ برای اعلان به پزشک همین کافی است.
 * کلید فقط سمت سرور خوانده می‌شود و هیچ‌جا چاپ نمی‌شود.
 */

const REQUEST_TIMEOUT_MS = 8000;

export type EmailResult =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "network" | "rejected" };

export async function sendStaffEmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, reason: "not_configured" };
  const from = process.env.RESEND_FROM?.trim() || "onboarding@resend.dev";

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        text: input.text,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok ? { ok: true } : { ok: false, reason: "rejected" };
  } catch {
    return { ok: false, reason: "network" };
  }
}
