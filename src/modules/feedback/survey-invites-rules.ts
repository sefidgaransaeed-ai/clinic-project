import { formatJalaliDateLong } from "@/lib/format";
import { normalizeMobile } from "@/modules/notifications/mobile";
import type { BotPlatform } from "@/modules/notifications/types";

/**
 * هستهٔ خالص ارسال خودکار لینک نظرسنجی: نه شبکه، نه پایگاه داده.
 *
 * کرون شب (۲۱:۰۰) و صبح (۹:۰۰) صدا زده می‌شود. نوبتی واجد شرط است که «انجام‌شده»
 * باشد، حداکثر ۳۶ ساعت از پایانش گذشته باشد، مراجع هنوز نظر نداده باشد، و شمارهٔ
 * همان نوبت به ربات (تلگرام یا بله) وصل باشد. اگر پیش‌تر برای همان (نوبت، پیام‌رسان)
 * ارسال ثبت شده باشد، دوباره فرستاده نمی‌شود.
 */

/** پنجرهٔ زمانی: نوبتی که بیش از ۳۶ ساعت پیش تمام شده، بی‌فایده است */
const WINDOW_MS = 36 * 60 * 60 * 1000;

export type InviteAppointment = {
  id: string;
  endsAt: string;
  status: string;
  requesterMobile: string;
  /** زمان ثبت نظر مراجع؛ پر یعنی لینک بسته است */
  surveySubmittedAt: string | null;
};

export type InviteLink = { platform: BotPlatform; chatId: string; mobile: string };

export type SentInvite = { appointmentId: string; platform: BotPlatform };

export type SurveyInvite = {
  appointmentId: string;
  platform: BotPlatform;
  chatId: string;
  endsAt: Date;
};

export function buildSurveyInvites({
  now,
  appointments,
  links,
  sent,
}: {
  now: Date;
  appointments: readonly InviteAppointment[];
  links: readonly InviteLink[];
  sent: readonly SentInvite[];
}): SurveyInvite[] {
  const sentKeys = new Set(sent.map((entry) => `${entry.appointmentId}:${entry.platform}`));

  // یک شماره ممکن است چند چت داشته باشد (مثلاً هم تلگرام و هم بله)؛ هر دو پیام می‌گیرند.
  const linksByMobile = new Map<string, InviteLink[]>();
  for (const link of links) {
    const mobile = normalizeMobile(link.mobile);
    if (!mobile) continue;
    linksByMobile.set(mobile, [...(linksByMobile.get(mobile) ?? []), link]);
  }

  const invites: SurveyInvite[] = [];
  for (const appointment of appointments) {
    if (appointment.status !== "done" || appointment.surveySubmittedAt) continue;

    const endsAt = new Date(appointment.endsAt);
    if (Number.isNaN(endsAt.getTime())) continue;
    const age = now.getTime() - endsAt.getTime();
    if (age < 0 || age > WINDOW_MS) continue;

    const mobile = normalizeMobile(appointment.requesterMobile);
    if (!mobile) continue;

    for (const link of linksByMobile.get(mobile) ?? []) {
      if (sentKeys.has(`${appointment.id}:${link.platform}`)) continue;
      invites.push({
        appointmentId: appointment.id,
        platform: link.platform,
        chatId: link.chatId,
        endsAt,
      });
    }
  }
  return invites;
}

/**
 * متن پیام به مراجع. نام مراجع عمداً نمی‌آید تا اگر چت دست کس دیگری افتاد، هویت لو نرود؛
 * فقط تاریخ نوبت (همان چیزی که صفحهٔ نظرسنجی هم نشان می‌دهد). لحن طبق brand-voice:
 * «شما»، بدون فشار، و لینک با یک جملهٔ روشن.
 */
export function buildSurveyInviteText(endsAt: Date, url: string): string {
  return (
    "سلام، ممنون که به مطب آمدید.\n" +
    `اگر یک دقیقه وقت دارید، نظرتان دربارهٔ نوبت ${formatJalaliDateLong(endsAt)} را بگویید؛ ` +
    "چند ثانیه بیشتر طول نمی‌کشد و فقط پزشک آن را می‌بیند:\n" +
    url
  );
}
