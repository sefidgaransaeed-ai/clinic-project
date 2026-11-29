import { describe, expect, it } from "vitest";
import { buildStaffAlertSubject, buildStaffAlertText } from "./staff-alert-text";

// همهٔ داده‌ها ساختگی‌اند (CLAUDE.md بخش ۶)
const input = {
  patientName: "زهرا احمدی",
  mobile: "09120000001",
  startsAt: "2026-12-01T13:30:00.000Z", // سه‌شنبه ۱۰ آذر، ۱۷:۰۰ تهران
  clinicName: "مطب مرزداران",
  panelUrl: "https://example.test/panel/appointments",
};

describe("buildStaffAlertText", () => {
  it("نام، شماره، زمان شمسی، مطب و لینک پنل را دارد", () => {
    const text = buildStaffAlertText(input);
    expect(text).toContain("زهرا احمدی");
    expect(text).toContain("۰۹۱۲-۰۰۰-۰۰۰۱");
    expect(text).toContain("۱۰ آذر ۱۴۰۵");
    expect(text).toContain("مطب مرزداران");
    expect(text).toContain(input.panelUrl);
  });

  it("شماره در پیام با جداسازی دوجهته می‌آید تا برعکس نشود", () => {
    const text = buildStaffAlertText(input);
    expect(text).toContain("⁦");
    expect(text).toContain("⁩");
  });

  it("بدون مطب، خط مطب نمی‌آید", () => {
    const text = buildStaffAlertText({ ...input, clinicName: null });
    expect(text).not.toContain("مطب:");
  });
});

describe("buildStaffAlertSubject", () => {
  it("نام مراجع در موضوع ایمیل هست", () => {
    expect(buildStaffAlertSubject(input)).toBe("نوبت تازه از سایت — زهرا احمدی");
  });
});
