"use client";

import { useMemo, useState } from "react";
import { pendingPaymentAppointments, type NewPayment } from "../data";
import { tehranDayKey, tehranTime, toPersianDigits } from "../dates";
import type { Appointment, Option, Patient, Payment } from "../types";
import { MoneyInput } from "./money-input";
import type { SubmitOutcome } from "./payment-form";
import { card, field, primaryButton } from "./styles";

const STATUS_LABELS: Record<Appointment["status"], string> = {
  requested: "در انتظار تأیید",
  confirmed: "تأییدشده",
  arrived: "حاضر شد",
  done: "انجام شد",
  no_show: "غایب",
  cancelled: "لغو‌شده",
};

/**
 * «صف پرداخت امروز»: نوبت‌های امروز که وضعیتشان قابل پرداخت است و هنوز پرداختِ معتبر ندارند.
 * چرا: در فرم عادی برای هر مراجع باید جست‌وجو، انتخاب نوبت، مبلغ و روش تکرار شود؛
 * این‌جا نام و نوبت از پیش معلوم است و فقط مبلغ و دکمه می‌ماند.
 *
 * قواعد با فرم عادی یکی است: همان PAYABLE_STATUSES، پرداختِ معکوس‌شده یعنی هنوز پرداخت‌نشده،
 * و ثبت از همان action سرور (recordPayment) رد می‌شود.
 */
export function PaymentQueue({
  now,
  appointments,
  patients,
  payments,
  paymentMethods,
  onSubmit,
}: {
  now: Date;
  appointments: Appointment[];
  patients: Patient[];
  payments: Payment[];
  paymentMethods: Option[];
  onSubmit: (payment: NewPayment) => Promise<SubmitOutcome>;
}) {
  const today = tehranDayKey(now);
  const todayAppointments = useMemo(
    () => appointments.filter((appointment) => tehranDayKey(appointment.startsAt) === today),
    [appointments, today],
  );
  const queue = useMemo(
    () => pendingPaymentAppointments(appointments, payments, now),
    [appointments, payments, now],
  );

  const patientById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient])), [patients]);
  const methods = paymentMethods.filter((method) => method.isActive);
  const defaultMethod = methods[0]?.id ?? "";

  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  // روز بی‌نوبت: صفی برای نشان‌دادن نیست؛ فرم عادی همان بالاست.
  if (todayAppointments.length === 0) return null;

  const clearError = (id: string) =>
    setErrors((current) => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });

  async function submit(appointment: Appointment) {
    const amount = amounts[appointment.id] ?? null;
    if (!amount || amount <= 0) {
      setErrors((current) => ({ ...current, [appointment.id]: "مبلغ را بنویسید." }));
      return;
    }
    const methodId = chosen[appointment.id] || defaultMethod;
    if (!methodId) {
      setErrors((current) => ({ ...current, [appointment.id]: "روش پرداخت را انتخاب کنید." }));
      return;
    }
    setNotice("");
    clearError(appointment.id);
    setBusyId(appointment.id);
    const outcome = await onSubmit({
      patientId: appointment.patientId,
      appointmentId: appointment.id,
      amountToman: amount,
      paymentMethodId: methodId,
      paidAt: new Date().toISOString(),
      note: "",
    });
    setBusyId(null);
    if (!outcome.ok) {
      setErrors((current) => ({ ...current, [appointment.id]: outcome.message }));
      return;
    }
    setAmounts((current) => {
      const next = { ...current };
      delete next[appointment.id];
      return next;
    });
    setNotice("پرداخت ثبت شد و از صف خارج شد.");
  }

  const remaining = queue.length;

  return (
    <section aria-labelledby="payment-queue-title" className={card}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="payment-queue-title" className="text-lg font-black text-(--fin-navy)">
          صف پرداخت امروز
        </h2>
        <p className="text-sm text-(--fin-muted)">
          {remaining > 0
            ? `${toPersianDigits(String(remaining))} نوبت بی‌پرداخت؛ مبلغ را بنویسید و ثبت کنید.`
            : "همهٔ نوبت‌های امروز پرداخت شده‌اند."}
        </p>
      </div>

      <p
        role="status"
        aria-live="polite"
        className="empty:hidden mb-3 rounded-xl bg-(--fin-green-soft) px-3 py-2 text-sm font-bold text-(--fin-green)"
      >
        {notice}
      </p>

      {remaining > 0 ? (
        <ul className="space-y-2">
          {queue.map((appointment) => {
            const patient = patientById.get(appointment.patientId);
            const methodId = chosen[appointment.id] || defaultMethod;
            const amount = amounts[appointment.id] ?? null;
            const error = errors[appointment.id];
            return (
              <li
                key={appointment.id}
                className="grid items-start gap-3 rounded-xl border border-(--fin-grey) p-3 sm:grid-cols-[minmax(0,1fr)_9rem_8rem_auto] sm:items-end"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-(--fin-navy)">{patient?.fullName ?? "مراجع"}</p>
                  <p className="text-sm text-(--fin-muted)">
                    {toPersianDigits(tehranTime(appointment.startsAt))} · {STATUS_LABELS[appointment.status]}
                  </p>
                  {error ? <p className="mt-1 text-sm font-bold text-(--fin-red)">{error}</p> : null}
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor={`queue-method-${appointment.id}`}
                    className="mb-1 block text-xs text-(--fin-muted)"
                  >
                    روش پرداخت
                  </label>
                  <select
                    id={`queue-method-${appointment.id}`}
                    value={methodId}
                    onChange={(event) => {
                      setChosen((current) => ({ ...current, [appointment.id]: event.target.value }));
                      clearError(appointment.id);
                    }}
                    className={field}
                  >
                    {methods.length === 0 ? <option value="">روشی تعریف نشده</option> : null}
                    {methods.map((method) => (
                      <option key={method.id} value={method.id}>
                        {method.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <span className="mb-1 block text-xs text-(--fin-muted)">مبلغ</span>
                  <MoneyInput
                    compact
                    value={amount}
                    onChange={(value) => {
                      setAmounts((current) => ({ ...current, [appointment.id]: value }));
                      clearError(appointment.id);
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => submit(appointment)}
                  disabled={busyId !== null || !amount}
                  className={primaryButton}
                >
                  {busyId === appointment.id ? "در حال ثبت…" : "ثبت پرداخت"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
