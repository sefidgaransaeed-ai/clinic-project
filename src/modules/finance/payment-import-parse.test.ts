import { describe, expect, it } from "vitest";
import {
  findHeaderRow,
  parseImportAmount,
  parseImportDate,
  parseImportRows,
  normalizeMobileForMatch,
} from "./payment-import-parse";
import type { Option, Patient, Payment } from "./types";

// همهٔ داده‌ها ساختگی‌اند (CLAUDE.md بخش ۶)
const NOW = new Date("2026-11-29T10:00:00.000Z"); // یکشنبه ۸ آذر
const TODAY = "2026-11-29";

const PATIENTS: Patient[] = [
  { id: "p1", fullName: "زهرا احمدی", mobile: "09120000001", nationalId: "0010000001", insuranceTypeId: null },
  { id: "p2", fullName: "محمد رضایی", mobile: "09120000002", nationalId: "0010000002", insuranceTypeId: null },
  { id: "p3", fullName: "کیان رضایی", mobile: null, nationalId: null, insuranceTypeId: null },
  { id: "p4", fullName: "کیان رضایی", mobile: null, nationalId: null, insuranceTypeId: null },
];

const METHODS: Option[] = [
  { id: "m1", name: "کارت‌خوان", isActive: true },
  { id: "m2", name: "نقدی", isActive: true },
  { id: "m3", name: "قدیمی", isActive: false },
];

function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "pay1",
    patientId: "p1",
    appointmentId: null,
    amountToman: 500_000,
    paymentMethodId: "m1",
    insuranceTypeId: null,
    paidAt: "2026-11-29T08:00:00.000Z",
    recordedBy: "u1",
    reversesPaymentId: null,
    note: null,
    createdAt: "2026-11-29T08:00:00.000Z",
    ...overrides,
  };
}

describe("parseImportAmount", () => {
  it("رقم فارسی، جداکننده و واژهٔ تومان را می‌پذیرد", () => {
    expect(parseImportAmount("۵۰۰,۰۰۰ تومان")).toBe(500_000);
    expect(parseImportAmount("500000")).toBe(500_000);
    expect(parseImportAmount("۱٬۲۰۰٬۰۰۰")).toBe(1_200_000);
  });

  it("مبلغ نامعتبر یا ریالی را رد می‌کند", () => {
    expect(parseImportAmount("")).toBeNull();
    expect(parseImportAmount("الف")).toBeNull();
    expect(parseImportAmount("۵٬۰۰۰ ریال")).toBeNull();
    expect(parseImportAmount("0")).toBeNull();
  });
});

describe("parseImportDate", () => {
  it("تاریخ شمسی و میلادی را به کلید روز برمی‌گرداند", () => {
    expect(parseImportDate("۱۴۰۵/۰۹/۰۸", TODAY)).toEqual({ dayKey: "2026-11-29", empty: false });
    expect(parseImportDate("2026-11-29", TODAY)).toEqual({ dayKey: "2026-11-29", empty: false });
  });

  it("خالی یعنی امروز و نامعتبر یعنی خطا", () => {
    expect(parseImportDate("", TODAY)).toEqual({ dayKey: TODAY, empty: true });
    expect(parseImportDate("۱۴۰۵/۱۳/۴۰", TODAY).dayKey).toBeNull();
  });
});

describe("normalizeMobileForMatch", () => {
  it("پیش‌شمارهٔ کشور و صفر ابتدایی را یکی می‌کند", () => {
    expect(normalizeMobileForMatch("989120000001")).toBe("09120000001");
    expect(normalizeMobileForMatch("+98 912 000 0001")).toBe("09120000001");
    expect(normalizeMobileForMatch("۰۹۱۲۰۰۰۰۰۰۱")).toBe("09120000001");
  });
});

describe("findHeaderRow", () => {
  it("ستون‌ها را با نام پیدا می‌کند، حتی با ترتیب دیگر", () => {
    const rows = [
      ["این یک توضیح است"],
      ["مبلغ (تومان)", "نام و نام خانوادگی", "کد ملی", "روش"],
      ["۵۰۰۰۰۰", "زهرا احمدی", "0010000001", "نقدی"],
    ];
    const header = findHeaderRow(rows);
    expect(header?.index).toBe(1);
    expect(header?.columns.amount).toBe(0);
    expect(header?.columns.name).toBe(1);
    expect(header?.columns.nationalId).toBe(2);
    expect(header?.columns.method).toBe(3);
  });

  it("فایل بدون سرستون را رد می‌کند", () => {
    expect(findHeaderRow([["الف", "ب"], ["ج", "د"]])).toBeNull();
  });
});

describe("parseImportRows", () => {
  const ctx = { patients: PATIENTS, payments: [payment()], methods: METHODS, now: NOW };

  it("با کد ملی، موبایل و نام تطبیق می‌دهد و روش را از نام پیدا می‌کند", () => {
    const rows = [
      ["کد ملی", "نام", "موبایل", "مبلغ", "روش پرداخت", "تاریخ", "یادداشت"],
      ["0010000002", "هرچه", "", "۲۰۰,۰۰۰", "نقدی", "", ""],
      ["", "", "9120000001", "۳۰۰۰۰۰", "", "", "قبلی"],
      ["", "کیان رضایی", "", "۱۰۰۰۰۰", "کارت‌خوان", "۱۴۰۵/۰۹/۰۷", ""],
    ];
    const result = parseImportRows(rows, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0].patientId).toBe("p2");
    expect(result.rows[0].methodId).toBe("m2");
    expect(result.rows[1].patientId).toBe("p1");
    expect(result.rows[2].issues).toContain("ambiguous");
  });

  it("پرداخت مشابه همان روز را «تکراری» علامت می‌زند", () => {
    const rows = [
      ["کد ملی", "مبلغ", "تاریخ"],
      ["0010000001", "۵۰۰,۰۰۰", "۱۴۰۵/۰۹/۰۸"],
    ];
    const result = parseImportRows(rows, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0].issues).toContain("duplicate");
  });

  it("سطر بدون مراجع، مبلغ نامعتبر یا تاریخ نامعتبر را خطا می‌دهد", () => {
    const rows = [
      ["کد ملی", "نام", "مبلغ", "تاریخ"],
      ["", "ناشناس", "abc", "۱۴۰۵/۱۳/۴۰"],
    ];
    const result = parseImportRows(rows, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0].issues).toEqual(expect.arrayContaining(["badAmount", "badDate", "unmatched"]));
  });

  it("سطرهای خالی نادیده گرفته می‌شوند", () => {
    const rows = [
      ["نام", "مبلغ"],
      ["", ""],
      ["زهرا احمدی", "۱۰۰۰۰۰"],
    ];
    const result = parseImportRows(rows, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(1);
    expect(result.skipped).toBe(1);
  });

  it("تاریخ خالی یعنی امروز", () => {
    const rows = [
      ["کد ملی", "مبلغ"],
      ["0010000002", "۹۰,۰۰۰"],
    ];
    const result = parseImportRows(rows, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0].paidAt).toBe(NOW.toISOString());
  });
});
