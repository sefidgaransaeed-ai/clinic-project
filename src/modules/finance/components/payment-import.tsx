"use client";

import { useMemo, useRef, useState } from "react";
import type { NewPayment } from "../data";
import { dayKeyToJalali, tehranDayKey, toPersianDigits } from "../dates";
import {
  IMPORT_HEADERS,
  parseImportRows,
  type ImportIssue,
  type ImportRow,
} from "../payment-import-parse";
import type { Option, Patient, Payment } from "../types";
import { MoneyInput } from "./money-input";
import type { SubmitOutcome } from "./payment-form";
import { card, field, primaryButton, secondaryButton } from "./styles";

const ISSUE_LABELS: Record<ImportIssue, string> = {
  badAmount: "مبلغ نامعتبر",
  badDate: "تاریخ نامعتبر",
  unmatched: "مراجع پیدا نشد",
  ambiguous: "مراجع مبهم",
  duplicate: "احتمال تکراری",
};

/**
 * ورود دستهٔ پرداخت‌ها از فایل اکسل (xlsx/xls/csv).
 * چرا: ثبت روزهای شلوغ یا واریزهای قبلی یکی‌یکی سخت است؛ فایل را می‌خوانیم، هر سطر را با
 * مراجع تطبیق می‌دهیم، پیش‌نمایش نشان می‌دهیم و بعد از تأیید پزشک، همه را با همان
 * action سرور (recordPayment) ثبت می‌کنیم. تا تأیید نشود هیچ ردیفی ثبت نمی‌شود.
 *
 * تطبیق و اعتبارسنجی داده در payment-import-parse.ts است (با آزمون)؛ این فایل فقط رابط است.
 */
export function PaymentImport({
  patients,
  payments,
  paymentMethods,
  now,
  onSubmit,
}: {
  patients: Patient[];
  payments: Payment[];
  paymentMethods: Option[];
  now: Date;
  onSubmit: (payment: NewPayment) => Promise<SubmitOutcome>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // انتخاب دستی مراجع و روش برای هر سطر (کلید: شماره سطر فایل)
  const [patientPicks, setPatientPicks] = useState<Record<number, string>>({});
  const [methodPicks, setMethodPicks] = useState<Record<number, string>>({});
  const [amountPicks, setAmountPicks] = useState<Record<number, number | null>>({});

  const methods = paymentMethods.filter((method) => method.isActive);
  const defaultMethod = methods[0]?.id ?? "";
  const sortedPatients = useMemo(
    () => [...patients].sort((a, b) => a.fullName.localeCompare(b.fullName, "fa")),
    [patients],
  );

  function reset() {
    setRows(null);
    setSkipped(0);
    setPatientPicks({});
    setMethodPicks({});
    setAmountPicks({});
    setNotice("");
  }

  async function downloadTemplate() {
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.aoa_to_sheet([
      [...IMPORT_HEADERS],
      ["00100000001", "نام نمونه", "09120000001", "500000", methods[0]?.name ?? "", dayKeyToJalali(tehranDayKey(now)), "توضیح نمونه"],
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "پرداخت‌ها");
    XLSX.writeFile(book, "قالب-پرداخت.xlsx");
  }

  async function handleFile(file: File) {
    setMessage("");
    setNotice("");
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const book = XLSX.read(buffer, { type: "array" });
      const sheet = book.Sheets[book.SheetNames[0]];
      if (!sheet) {
        setMessage("فایل هیچ برگه‌ای ندارد.");
        return;
      }
      const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
      const parsed = parseImportRows(sheetRows, { patients, payments, methods, now });
      if (!parsed.ok) {
        setMessage(parsed.message);
        setRows(null);
        return;
      }
      setRows(parsed.rows);
      setSkipped(parsed.skipped);
      setPatientPicks({});
      setMethodPicks({});
      setAmountPicks({});
    } catch {
      setMessage("فایل خوانده نشد. مطمئن شوید فایل اکسل سالم است و دوباره انتخاب کنید.");
      setRows(null);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function rowPatient(row: ImportRow): string {
    return patientPicks[row.line] ?? row.patientId ?? "";
  }

  function rowMethod(row: ImportRow): string {
    return methodPicks[row.line] ?? row.methodId ?? defaultMethod;
  }

  function rowAmount(row: ImportRow): number | null {
    return row.line in amountPicks ? amountPicks[row.line] : row.amountToman;
  }

  function rowBlocked(row: ImportRow): string | null {
    if (row.issues.includes("badDate")) return "تاریخ درست نیست؛ در فایل اصلاح کنید.";
    if (row.issues.includes("duplicate")) return "پرداخت مشابه امروز ثبت شده؛ احتمال تکرار.";
    if (!rowPatient(row)) return "مراجع را انتخاب کنید.";
    if (!rowAmount(row)) return "مبلغ را بنویسید.";
    if (!rowMethod(row)) return "روش پرداخت را انتخاب کنید.";
    return null;
  }

  /** برچسب‌ها از وضعیت فعلی سطر ساخته می‌شوند تا بعد از اصلاح دستی هم درست بمانند */
  function rowIssues(row: ImportRow): ImportIssue[] {
    const list: ImportIssue[] = [];
    if (row.issues.includes("badDate")) list.push("badDate");
    if (row.issues.includes("duplicate")) list.push("duplicate");
    if (!rowAmount(row)) list.push("badAmount");
    if (!rowPatient(row)) list.push(row.issues.includes("ambiguous") ? "ambiguous" : "unmatched");
    return list;
  }

  const readyRows = (rows ?? []).filter((row) => rowBlocked(row) === null);

  async function submitAll() {
    if (!rows || readyRows.length === 0) return;
    setBusy(true);
    setMessage("");
    setNotice("");
    const failed = new Map<number, string>();
    let done = 0;
    for (const row of readyRows) {
      const outcome = await onSubmit({
        patientId: rowPatient(row),
        appointmentId: null,
        amountToman: rowAmount(row),
        paymentMethodId: rowMethod(row),
        paidAt: row.paidAt,
        note: row.note,
      });
      if (outcome.ok) done += 1;
      else failed.set(row.line, outcome.message);
    }
    setBusy(false);
    if (failed.size === 0) {
      setNotice(`${toPersianDigits(String(done))} پرداخت ثبت شد.`);
      reset();
      return;
    }
    setRows((current) => (current ?? []).filter((row) => failed.has(row.line)));
    setNotice("");
    setMessage(`${toPersianDigits(String(done))} پرداخت ثبت شد؛ ${toPersianDigits(String(failed.size))} ردیف ثبت نشد.`);
  }

  return (
    <section aria-labelledby="payment-import-title" className={card}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="payment-import-title" className="text-lg font-black text-(--fin-navy)">
          ثبت گروهی از فایل اکسل
        </h2>
        <button type="button" onClick={downloadTemplate} className={secondaryButton}>
          دانلود قالب فایل
        </button>
      </div>
      <p className="text-sm text-(--fin-muted)">
        ستون‌ها: کد ملی، نام، موبایل، مبلغ، روش پرداخت، تاریخ (شمسی، اختیاری)، یادداشت. ترتیب ستون‌ها مهم نیست؛
        سرستون‌ها با همین نام‌ها باید باشند. تطبیق مراجع اول با کد ملی، بعد موبایل و بعد نام دقیق انجام می‌شود.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="sr-only"
          id="payment-import-file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className={primaryButton}
        >
          {busy ? "در حال خواندن…" : rows ? "انتخاب فایل دیگر" : "انتخاب فایل اکسل"}
        </button>
        {rows ? (
          <button type="button" onClick={reset} className={secondaryButton} disabled={busy}>
            پاک‌کردن فایل
          </button>
        ) : null}
        {rows && skipped > 0 ? (
          <span className="text-xs text-(--fin-muted)">{toPersianDigits(String(skipped))} سطر خالی نادیده گرفته شد.</span>
        ) : null}
      </div>

      {message ? (
        <p role="alert" className="mt-3 rounded-xl bg-(--fin-red-soft) px-3 py-2 text-sm font-bold text-(--fin-red)">
          {message}
        </p>
      ) : null}
      {notice ? (
        <p role="status" aria-live="polite" className="mt-3 rounded-xl bg-(--fin-green-soft) px-3 py-2 text-sm font-bold text-(--fin-green)">
          {notice}
        </p>
      ) : null}

      {rows ? (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-(--fin-navy)">
              {toPersianDigits(String(rows.length))} سطر خوانده شد؛ {toPersianDigits(String(readyRows.length))} آمادهٔ ثبت.
            </p>
            <button
              type="button"
              onClick={submitAll}
              disabled={busy || readyRows.length === 0}
              className={primaryButton}
            >
              {busy ? "در حال ثبت…" : `ثبت ${toPersianDigits(String(readyRows.length))} ردیف آماده`}
            </button>
          </div>

          <ul className="space-y-2">
            {rows.map((row) => {
              const blocked = rowBlocked(row);
              const bad = rowIssues(row);
              return (
                <li
                  key={row.line}
                  className="grid items-start gap-2 rounded-xl border border-(--fin-grey) p-3 lg:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_7.5rem_9rem_auto] lg:items-end"
                >
                  <span className="text-sm font-bold text-(--fin-muted)">سطر {toPersianDigits(String(row.line))}</span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-(--fin-navy)">{row.name || "—"}</p>
                    <p className="text-xs text-(--fin-muted)">
                      {row.nationalId || row.mobile || "بدون شناسه"}
                    </p>
                    {bad.length > 0 ? (
                      <p className={`mt-1 text-xs font-bold ${blocked ? "text-(--fin-red)" : "text-(--fin-muted)"}`}>
                        {bad.map((issue) => ISSUE_LABELS[issue]).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`import-patient-${row.line}`} className="mb-1 block text-xs text-(--fin-muted)">
                      مراجع
                    </label>
                    <select
                      id={`import-patient-${row.line}`}
                      value={rowPatient(row)}
                      onChange={(event) =>
                        setPatientPicks((current) => ({ ...current, [row.line]: event.target.value }))
                      }
                      className={field}
                    >
                      <option value="">انتخاب مراجع</option>
                      {sortedPatients.map((patient) => (
                        <option key={patient.id} value={patient.id}>
                          {patient.fullName}
                          {patient.mobile ? ` · ${patient.mobile}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block text-xs text-(--fin-muted)">مبلغ</span>
                    <MoneyInput
                      compact
                      value={rowAmount(row)}
                      onChange={(value) => setAmountPicks((current) => ({ ...current, [row.line]: value }))}
                      error={row.issues.includes("badAmount") && !rowAmount(row) ? "مبلغ نامعتبر" : undefined}
                    />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`import-method-${row.line}`} className="mb-1 block text-xs text-(--fin-muted)">
                      روش
                    </label>
                    <select
                      id={`import-method-${row.line}`}
                      value={rowMethod(row)}
                      onChange={(event) =>
                        setMethodPicks((current) => ({ ...current, [row.line]: event.target.value }))
                      }
                      className={field}
                    >
                      {methods.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="text-xs text-(--fin-muted)">
                    <p>{row.paidAt ? dayKeyToJalali(tehranDayKey(row.paidAt)) : "تاریخ نامعتبر"}</p>
                    <p className={blocked ? "mt-1 font-bold text-(--fin-red)" : "mt-1 font-bold text-(--fin-green)"}>
                      {blocked ?? "آماده"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
