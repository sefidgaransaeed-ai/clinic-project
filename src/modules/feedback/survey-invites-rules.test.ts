import { describe, expect, it } from "vitest";
import { buildSurveyInviteText, buildSurveyInvites } from "./survey-invites-rules";

// همهٔ داده‌ها ساختگی‌اند (CLAUDE.md بخش ۶)
const NOW = new Date("2026-11-30T17:30:00.000Z"); // ۳۰ آذر، ۲۱:۰۰ تهران

function appointment(overrides: Partial<Parameters<typeof setAppointment>[0]> = {}) {
  return setAppointment(overrides);
}

function setAppointment(overrides: {
  id?: string;
  endsAt?: string;
  status?: string;
  requesterMobile?: string;
  surveySubmittedAt?: string | null;
}) {
  return {
    id: overrides.id ?? "a1",
    endsAt: overrides.endsAt ?? "2026-11-30T12:15:00.000Z", // ۱۵:۴۵ تهران امروز
    status: overrides.status ?? "done",
    requesterMobile: overrides.requesterMobile ?? "09120000001",
    surveySubmittedAt: overrides.surveySubmittedAt ?? null,
  };
}

const LINK = { platform: "telegram" as const, chatId: "1001", mobile: "09120000001" };

describe("buildSurveyInvites", () => {
  it("نوبت انجام‌شدهٔ امروز با شمارهٔ وصل را انتخاب می‌کند", () => {
    const invites = buildSurveyInvites({ now: NOW, appointments: [appointment()], links: [LINK], sent: [] });
    expect(invites).toEqual([{ appointmentId: "a1", platform: "telegram", chatId: "1001", endsAt: new Date("2026-11-30T12:15:00.000Z") }]);
  });

  it("هم تلگرام و هم بله را می‌فرستد", () => {
    const bale = { platform: "bale" as const, chatId: "2002", mobile: "09120000001" };
    const invites = buildSurveyInvites({ now: NOW, appointments: [appointment()], links: [LINK, bale], sent: [] });
    expect(invites.map((invite) => invite.platform).sort()).toEqual(["bale", "telegram"]);
  });

  it("ارسال قبلی همان پیام‌رسان را رد می‌کند", () => {
    const invites = buildSurveyInvites({
      now: NOW,
      appointments: [appointment()],
      links: [LINK],
      sent: [{ appointmentId: "a1", platform: "telegram" }],
    });
    expect(invites).toEqual([]);
  });

  it("نوبت لغوشده، ناموجود، بی‌شمارهٔ وصل یا پاسخ‌داده نمی‌آید", () => {
    const invites = buildSurveyInvites({
      now: NOW,
      appointments: [
        appointment({ id: "cancelled", status: "cancelled" }),
        appointment({ id: "other-mobile", requesterMobile: "09120000002" }),
        appointment({ id: "answered", surveySubmittedAt: "2026-11-30T13:00:00.000Z" }),
      ],
      links: [LINK],
      sent: [],
    });
    expect(invites).toEqual([]);
  });

  it("نوبت قدیمی‌تر از ۳۶ ساعت و نوبتی که هنوز تمام نشده نمی‌آید", () => {
    const invites = buildSurveyInvites({
      now: NOW,
      appointments: [
        appointment({ id: "old", endsAt: "2026-11-29T04:00:00.000Z" }),
        appointment({ id: "future-end", endsAt: "2026-11-30T18:00:00.000Z" }),
      ],
      links: [LINK],
      sent: [],
    });
    expect(invites).toEqual([]);
  });

  it("موبایل با پیش‌شمارهٔ ۹۸ را هم تطبیق می‌دهد", () => {
    const invites = buildSurveyInvites({
      now: NOW,
      appointments: [appointment({ requesterMobile: "989120000001" })],
      links: [LINK],
      sent: [],
    });
    expect(invites).toHaveLength(1);
  });
});

describe("buildSurveyInviteText", () => {
  it("لینک و تاریخ شمسی را دارد و نام مراجع را ندارد", () => {
    const text = buildSurveyInviteText(new Date("2026-11-30T12:15:00.000Z"), "https://example.test/nazar/abc");
    expect(text).toContain("https://example.test/nazar/abc");
    expect(text).toContain("۹ آذر ۱۴۰۵");
    expect(text).not.toContain("۰۹۱۲");
  });
});
