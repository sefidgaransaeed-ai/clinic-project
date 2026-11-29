import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { sendStaffEmail } from "./email";
import { normalizeMobile } from "./mobile";
import { buildStaffAlertSubject, buildStaffAlertText } from "./staff-alert-text";
import { BALE_CONFIG, sendMessage, TELEGRAM_CONFIG } from "./telegram-api";
import type { BotPlatform, BotPlatformConfig } from "./types";

/**
 * اعلان «نوبت تازه از سایت» برای خودِ مطب (پزشک/منشی).
 *
 * سه کانال، هر کدام اگر تنظیم شده باشد:
 *   - تلگرام و بله: به چت‌هایی که با شمارهٔ STAFF_NOTIFY_MOBILE به ربات وصل شده‌اند
 *   - ایمیل: به STAFF_NOTIFY_EMAIL با کلید RESEND_API_KEY
 *
 * چرا شماره و نه شناسهٔ چت: پزشک همان‌طور که برای یادآوری نوبت به ربات /start
 * داده است، همان حساب را برای اعلان هم دارد؛ لازم نیست chat_id را از جایی کپی کند.
 *
 * ⚠️ اگر هیچ کانالی تنظیم نشده باشد، بی‌صدا کاری نمی‌کند. خطا هیچ‌وقت بالا نمی‌رود
 * تا ثبت نوبت مراجع به خاطر اعلان خراب نشود. پیام خطا ثابت است و شماره/متن سوار آن
 * نمی‌شود.
 */

const PLATFORM_CONFIGS: Record<BotPlatform, BotPlatformConfig> = {
  telegram: TELEGRAM_CONFIG,
  bale: BALE_CONFIG,
};

const SITE_BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://clinic-project-psi.vercel.app"
).replace(/\/+$/, "");

type SettledValue = { ok?: boolean };

export async function notifyStaffNewRequest(appointmentId: string): Promise<void> {
  try {
    if (!appointmentId) return;

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("appointments")
      .select("starts_at, requester_name, requester_mobile, clinics(name)")
      .eq("id", appointmentId)
      .maybeSingle();
    if (error || !data) return;

    const input = {
      patientName: data.requester_name?.trim() || "بدون نام",
      mobile: data.requester_mobile,
      startsAt: data.starts_at,
      clinicName: data.clinics?.name ?? null,
      panelUrl: `${SITE_BASE_URL}/panel/appointments`,
    };
    const text = buildStaffAlertText(input);

    const tasks: Promise<unknown>[] = [];

    const staffMobile = process.env.STAFF_NOTIFY_MOBILE?.trim();
    const mobile = staffMobile ? normalizeMobile(staffMobile) : null;
    if (mobile) {
      const { data: links } = await admin
        .from("bot_links")
        .select("platform, chat_id")
        .eq("mobile", mobile);
      for (const link of links ?? []) {
        if (link.platform !== "telegram" && link.platform !== "bale") continue;
        tasks.push(sendMessage({ chatId: link.chat_id, text }, PLATFORM_CONFIGS[link.platform]));
      }
    }

    const email = process.env.STAFF_NOTIFY_EMAIL?.trim();
    if (email) {
      tasks.push(sendStaffEmail({ to: email, subject: buildStaffAlertSubject(input), text }));
    }

    if (tasks.length === 0) return;

    const results = await Promise.allSettled(tasks);
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("staff-alert: ارسال اعلان ناموفق بود");
        continue;
      }
      const value = result.value as SettledValue | undefined;
      if (value && value.ok === false) {
        console.error("staff-alert: یکی از کانال‌های اعلان تحویل نشد");
      }
    }
  } catch {
    console.error("staff-alert: اعلان نوبت تازه ناموفق بود");
  }
}
