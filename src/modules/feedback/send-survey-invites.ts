import "server-only";

import { randomBytes } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { BALE_CONFIG, sendMessage, TELEGRAM_CONFIG } from "@/modules/notifications/telegram-api";
import type { BotPlatform, BotPlatformConfig } from "@/modules/notifications/types";
import {
  buildSurveyInviteText,
  buildSurveyInvites,
  type InviteAppointment,
  type InviteLink,
  type SentInvite,
} from "./survey-invites-rules";

/**
 * ارسال خودکار لینک نظرسنجی پس از نوبت — کرون شب ۲۱:۰۰ و صبح ۹:۰۰ تهران.
 *
 * مسیر cron نشست ندارد، پس با کلاینت مدیریتی کار می‌کند (مثل یادآوری نوبت). توکن
 * مثل create_survey_link ساخته می‌شود ولی این‌جا نیازی به is_staff نیست؛ درج مستقیم
 * در surveys با onConflict انجام می‌شود تا اگر لینک از پنل ساخته شده بود، همان بماند.
 *
 * خطاها throw نمی‌شوند مگر خواندن پایگاه داده؛ ارسال ناموفق فقط لاگ می‌شود و دفعهٔ
 * بعد (مثلاً صبح) دوباره تلاش می‌شود، چون فقط ارسال موفق در survey_invites ثبت می‌شود.
 */

const PLATFORM_CONFIGS: Record<BotPlatform, BotPlatformConfig> = {
  telegram: TELEGRAM_CONFIG,
  bale: BALE_CONFIG,
};

const UNIQUE_VIOLATION = "23505";

const SITE_BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://clinic-project-psi.vercel.app"
).replace(/\/+$/, "");

const WINDOW_HOURS = 36;

export type SurveyInviteCounts = { sent: number; failed: number; skipped: number };

type Candidate = {
  id: string;
  ends_at: string;
  status: string;
  requester_mobile: string;
};

async function loadInput(now: Date): Promise<{
  appointments: InviteAppointment[];
  links: InviteLink[];
  sent: SentInvite[];
}> {
  const admin = createAdminClient();
  const from = new Date(now.getTime() - WINDOW_HOURS * 60 * 60 * 1000).toISOString();

  const { data: rows, error } = await admin
    .from("appointments")
    .select("id, ends_at, status, requester_mobile")
    .eq("status", "done")
    .gt("ends_at", from)
    .lte("ends_at", now.toISOString());
  if (error) throw new Error("خواندن نوبت‌های انجام‌شده برای نظرسنجی ناموفق بود.");
  const candidates: Candidate[] = rows ?? [];
  if (candidates.length === 0) {
    return { appointments: [], links: [], sent: [] };
  }

  const ids = candidates.map((row) => row.id);
  const mobiles = [...new Set(candidates.map((row) => row.requester_mobile))];

  const [surveyResult, linkResult, sentResult] = await Promise.all([
    admin.from("surveys").select("appointment_id, submitted_at").in("appointment_id", ids),
    admin.from("bot_links").select("platform, chat_id, mobile").in("mobile", mobiles),
    admin.from("survey_invites").select("appointment_id, platform").in("appointment_id", ids),
  ]);
  if (surveyResult.error || linkResult.error || sentResult.error) {
    throw new Error("خواندن دادهٔ ارسال نظرسنجی ناموفق بود.");
  }

  const submitted = new Map(
    (surveyResult.data ?? []).map((row) => [row.appointment_id, row.submitted_at]),
  );

  const links: InviteLink[] = [];
  for (const row of linkResult.data ?? []) {
    if (row.platform === "telegram" || row.platform === "bale") {
      links.push({ platform: row.platform, chatId: row.chat_id, mobile: row.mobile });
    }
  }

  const sent: SentInvite[] = [];
  for (const row of sentResult.data ?? []) {
    if (row.platform === "telegram" || row.platform === "bale") {
      sent.push({ appointmentId: row.appointment_id, platform: row.platform });
    }
  }

  return {
    appointments: candidates.map((row) => ({
      id: row.id,
      endsAt: row.ends_at,
      status: row.status,
      requesterMobile: row.requester_mobile,
      surveySubmittedAt: submitted.get(row.id) ?? null,
    })),
    links,
    sent,
  };
}

/** توکن لینک نظرسنجی؛ اگر از پنل ساخته شده همان برمی‌گردد */
async function ensureToken(appointmentId: string): Promise<string | null> {
  const admin = createAdminClient();
  const token = randomBytes(16).toString("hex");
  const { error } = await admin
    .from("surveys")
    .insert({ appointment_id: appointmentId, token })
    .select("token")
    .single();
  if (!error) return token;
  if (error.code !== UNIQUE_VIOLATION) {
    console.error("survey-invites: ساختن توکن ناموفق بود");
    return null;
  }
  const { data, error: readError } = await admin
    .from("surveys")
    .select("token")
    .eq("appointment_id", appointmentId)
    .maybeSingle();
  return readError || !data ? null : data.token;
}

export async function runSurveyInvites(now: Date = new Date()): Promise<SurveyInviteCounts> {
  const input = await loadInput(now);
  const invites = buildSurveyInvites({ now, ...input });

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const invite of invites) {
    const token = await ensureToken(invite.appointmentId);
    if (!token) {
      failed += 1;
      continue;
    }

    const result = await sendMessage(
      {
        chatId: invite.chatId,
        text: buildSurveyInviteText(invite.endsAt, `${SITE_BASE_URL}/nazar/${token}`),
      },
      PLATFORM_CONFIGS[invite.platform],
    );
    if (!result.ok) {
      // علت ممکن است «ربات تنظیم نشده» یا «شماره‌اش را لغو کرده» باشد؛ دفعهٔ بعد تلاش می‌شود.
      console.error(
        `survey-invites: ارسال ${invite.platform} ناموفق بود (${result.reason}${
          result.status ? ` ${result.status}` : ""
        })`,
      );
      failed += 1;
      continue;
    }

    const { error } = await createAdminClient()
      .from("survey_invites")
      .insert({ appointment_id: invite.appointmentId, platform: invite.platform });
    if (error && error.code !== UNIQUE_VIOLATION) {
      // پیام رفته ولی ثبت نشد؛ اجرای بعدی دوباره می‌فرستد. تعدادش کم است.
      console.error("survey-invites: ثبت ارسال ناموفق بود");
      skipped += 1;
      continue;
    }
    if (error) skipped += 1;
    else sent += 1;
  }

  return { sent, failed, skipped };
}
