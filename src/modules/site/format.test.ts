import { describe, expect, it } from "vitest";
import { formatPhone, formatTime, toPersianDigits } from "./format";

const LRI = "\u2066";
const PDI = "\u2069";

describe("formatPhone", () => {
  it("موبایل را سه‌گروهی و با رقم فارسی می‌دهد", () => {
    expect(formatPhone("09380000000")).toBe(`${LRI}۰۹۳۸-۰۰۰-۰۰۰۰${PDI}`);
  });

  it("شمارهٔ ثابت را دوگروهی می‌دهد", () => {
    expect(formatPhone("02100000000")).toBe(`${LRI}۰۲۱-۰۰۰۰۰۰۰۰${PDI}`);
  });

  it("با نشانه‌های جداسازی دوجهته محصور است تا در متن راست‌چین برعکس نشود", () => {
    const value = formatPhone("09386925601");
    expect(value.startsWith(LRI)).toBe(true);
    expect(value.endsWith(PDI)).toBe(true);
    expect(value.slice(1, -1)).toBe("۰۹۳۸-۶۹۲-۵۶۰۱");
  });
});

describe("formatTime و toPersianDigits", () => {
  it("ساعت را با رقم فارسی و بدون ثانیه می‌دهد", () => {
    expect(formatTime("14:30:00")).toBe("۱۴:۳۰");
  });

  it("رقم لاتین را فارسی می‌کند", () => {
    expect(toPersianDigits("0123456789")).toBe("۰۱۲۳۴۵۶۷۸۹");
  });
});
