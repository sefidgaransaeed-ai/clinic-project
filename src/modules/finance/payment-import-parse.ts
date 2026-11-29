import { normalizePersian } from "@/modules/chatbot/match";
import { reversalsByOriginal } from "./data";
import { parseJalaliDate, tehranDayKey, tehranLocalToIso, toLatinDigits } from "./dates";
import type { Option, Patient, Payment } from "./types";

/**
 * خواندن فایل اکسل پرداخت‌های دسته‌ای — فقط محاسبه، بدون xlsx و React، تا آزمون‌پذیر باشد.
 * فایل در کامپوننت به آرایهٔ سطرها تبدیل می‌شود و این‌جا هر سطر به یک پیش‌نویس پرداخت
 * با مراجع و روش تطبیق‌داده‌شده تبدیل می‌شود.
 *
 * ستون‌ها با سر‌ستاره شناسایی می‌شوند، نه با ترتیب: پزشک می‌تواند ستون‌ها را جابه‌جا کند.
 * تطبیق مراجع: کد ملی ← موبایل ← نام دقیق (نام تکراری یعنی «مبهم» و دستی انتخاب می‌شود).
 */

export const IMPORT_HEADERS = ["کد ملی", "نام", "موبایل", "مبلغ", "روش پرداخت", "تاریخ", "یادداشت"] as const;

export type ImportField = "nationalId" | "name" | "mobile" | "amount" | "method" | "date" | "note";

const FIELD_ALIASES: Record<ImportField, string[]> = {
  nationalId: ["کد ملی", "کدملی", "شماره ملی", "کد ملی بیمار"],
  name: ["نام", "نام و نام خانوادگی", "نام بیمار", "بیمار"],
  mobile: ["موبایل", "شماره موبایل", "شماره همراه", "شماره تماس", "تلفن", "شماره"],
  amount: ["مبلغ", "مبلغ تومان", "مبلغ به تومان", "مبلغ (تومان)", "amount"],
  method: ["روش پرداخت", "روش", "نحوه پرداخت", "method"],
  date: ["تاریخ", "تاریخ پرداخت", "تاریخ واریز", "date"],
  note: ["یادداشت", "توضیحات", "توضیح", "شرح", "note"],
};

/** «۱۴۰۵/۰۹/۰۸» یا «1405-09-08» → کلید روز میلادی؛ خالی یعنی امروز */
export function parseImportDate(text: string, today: string): { dayKey: string | null; empty: boolean } {
  const trimmed = text.trim();
  if (trimmed === "") return { dayKey: today, empty: true };
  const jalali = parseJalaliDate(trimmed);
  if (jalali) return { dayKey: jalali, empty: false };
  const latin = toLatinDigits(trimmed);
  const gregorian = latin.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (gregorian) {
    const [, y, m, d] = gregorian;
    const dayKey = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (!Number.isNaN(new Date(`${dayKey}T12:00:00+03:30`).getTime())) return { dayKey, empty: false };
  }
  return { dayKey: null, empty: false };
}

/** «۵۰۰,۰۰۰ تومان» → 500000؛ اگر رقم معتبری نبود null */
export function parseImportAmount(text: string): number | null {
  const latin = toLatinDigits(text).replace(/[٬,\s]/g, "");
  // ریال واحد دیگری است؛ تبدیل بی‌سروصدا خطرناک است، پس رد می‌شود.
  if (/ریال/.test(latin)) return null;
  const digits = latin.replace(/[^0-9]/g, "");
  if (digits === "") return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function headerKey(value: string): string {
  return normalizePersian(value).replace(/[\s()]+/g, "").toLowerCase();
}

export type ImportColumns = Partial<Record<ImportField, number>>;

/**
 * سطر سر‌ستون را پیدا می‌کند. اگر هیچ ستونی از «نام/مبلغ/کدملی/موبایل» پیدا نشود،
 * یعنی فایل قالب درست ندارد و null برمی‌گردد.
 */
export function findHeaderRow(rows: readonly unknown[][]): { index: number; columns: ImportColumns } | null {
  for (let index = 0; index < Math.min(rows.length, 10); index += 1) {
    const cells = rows[index].map((cell) => headerKey(String(cell ?? "")));
    if (cells.every((cell) => cell === "")) continue;
    const columns: ImportColumns = {};
    (Object.keys(FIELD_ALIASES) as ImportField[]).forEach((field) => {
      const aliases = FIELD_ALIASES[field].map(headerKey);
      const found = cells.findIndex((cell) => cell !== "" && aliases.some((alias) => cell === alias || cell.includes(alias)));
      if (found !== -1) columns[field] = found;
    });
    if (columns.name !== undefined || columns.nationalId !== undefined || columns.mobile !== undefined) {
      return { index, columns };
    }
  }
  return null;
}

export type ImportIssue = "badAmount" | "badDate" | "unmatched" | "ambiguous" | "duplicate";

export type ImportRow = {
  /** شمارهٔ سطر فایل، برای ارجاع در پیام خطا */
  line: number;
  name: string;
  nationalId: string;
  mobile: string;
  amountToman: number | null;
  /** متن روش در فایل؛ خالی یعنی پیش‌فرض */
  methodText: string;
  methodId: string | null;
  dateText: string;
  note: string;
  patientId: string | null;
  paidAt: string | null;
  issues: ImportIssue[];
};

export type ParseResult =
  | { ok: false; message: string }
  | { ok: true; rows: ImportRow[]; skipped: number };

function digitsOnly(value: string): string {
  return toLatinDigits(value).replace(/\D/g, "");
}

/** موبایل با ۰۹، ۹۸ یا بدون پیش‌شماره در فایل‌ها دیده می‌شود؛ همه به شکل ۹۱۲… درمی‌آیند */
export function normalizeMobileForMatch(value: string): string {
  let digits = digitsOnly(value);
  if (digits.startsWith("0098")) digits = digits.slice(4);
  else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("9")) digits = `0${digits}`;
  return digits;
}

function nameKey(value: string): string {
  return normalizePersian(value).replace(/\s+/g, " ").trim();
}

export function parseImportRows(
  rows: readonly unknown[][],
  ctx: {
    patients: readonly Patient[];
    payments: readonly Payment[];
    methods: readonly Option[];
    now: Date;
  },
): ParseResult {
  const header = findHeaderRow(rows);
  if (!header) {
    return {
      ok: false,
      message: `ردیف سرستون پیدا نشد. ستون‌های «نام»، «کد ملی/موبایل» و «مبلغ» را اضافه کنید (الگوی فایل را دانلود کنید).`,
    };
  }

  const today = tehranDayKey(ctx.now);
  const reversals = reversalsByOriginal([...ctx.payments]);
  const paidKeys = new Set(
    ctx.payments
      .filter((payment) => payment.amountToman > 0 && !reversals.has(payment.id))
      .map((payment) => `${payment.patientId}|${payment.amountToman}|${tehranDayKey(payment.paidAt)}`),
  );
  const methods = ctx.methods.filter((method) => method.isActive);
  const methodByName = new Map(methods.map((method) => [nameKey(method.name), method.id]));

  const byNationalId = new Map<string, Patient[]>();
  const byMobile = new Map<string, Patient[]>();
  const byName = new Map<string, Patient[]>();
  for (const patient of ctx.patients) {
    if (patient.nationalId) {
      const key = digitsOnly(patient.nationalId);
      byNationalId.set(key, [...(byNationalId.get(key) ?? []), patient]);
    }
    if (patient.mobile) {
      const key = normalizeMobileForMatch(patient.mobile);
      if (key) byMobile.set(key, [...(byMobile.get(key) ?? []), patient]);
    }
    const key = nameKey(patient.fullName);
    byName.set(key, [...(byName.get(key) ?? []), patient]);
  }

  const cell = (row: readonly unknown[], field: ImportField) => {
    const column = header.columns[field];
    if (column === undefined) return "";
    return String(row[column] ?? "").trim();
  };

  const parsed: ImportRow[] = [];
  let skipped = 0;

  for (let index = header.index + 1; index < rows.length; index += 1) {
    const row = rows[index];
    const name = cell(row, "name");
    const nationalId = digitsOnly(cell(row, "nationalId"));
    const mobile = cell(row, "mobile");
    const amountText = cell(row, "amount");
    // سطر کاملاً خالی (یا فقط جداکننده) نادیده گرفته می‌شود
    if (!name && !nationalId && !mobile && !amountText) {
      skipped += 1;
      continue;
    }

    const issues: ImportIssue[] = [];
    const amountToman = parseImportAmount(amountText);
    if (amountToman === null) issues.push("badAmount");

    const date = parseImportDate(cell(row, "date"), today);
    if (date.dayKey === null) issues.push("badDate");
    const paidAt = date.dayKey ? (date.empty ? ctx.now.toISOString() : tehranLocalToIso(date.dayKey, "12:00")) : null;

    // تطبیق مراجع: کد ملی، بعد موبایل، بعد نام دقیق و یکتا
    let matches: Patient[] = [];
    if (nationalId.length >= 8) matches = byNationalId.get(nationalId) ?? [];
    if (matches.length === 0 && mobile) matches = byMobile.get(normalizeMobileForMatch(mobile)) ?? [];
    if (matches.length === 0 && name) matches = byName.get(nameKey(name)) ?? [];
    const patient = matches.length === 1 ? matches[0] : null;
    if (!patient) issues.push(matches.length > 1 ? "ambiguous" : "unmatched");

    const methodKey = nameKey(cell(row, "method"));
    const methodId = methodKey ? methodByName.get(methodKey) ?? null : null;

    if (patient && amountToman !== null && date.dayKey) {
      const key = `${patient.id}|${amountToman}|${date.dayKey}`;
      if (paidKeys.has(key)) issues.push("duplicate");
      else paidKeys.add(key);
    }

    parsed.push({
      line: index + 1,
      name,
      nationalId,
      mobile,
      amountToman,
      methodText: cell(row, "method"),
      methodId,
      dateText: cell(row, "date"),
      note: cell(row, "note"),
      patientId: patient?.id ?? null,
      paidAt,
      issues,
    });
  }

  if (parsed.length === 0) return { ok: false, message: "در فایل هیچ سطر پرداختی پیدا نشد." };
  return { ok: true, rows: parsed, skipped };
}
