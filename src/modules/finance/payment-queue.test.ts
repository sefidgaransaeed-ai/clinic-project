import { describe, expect, it } from "vitest";
import { pendingPaymentAppointments } from "./data";
import type { Appointment, Payment } from "./types";

// همهٔ داده‌ها ساختگی‌اند (CLAUDE.md بخش ۶)
const NOW = new Date("2026-11-29T10:00:00.000Z"); // یکشنبه ۸ آذر، ۱۳:۳۰ تهران

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: "a1",
    patientId: "p1",
    startsAt: "2026-11-29T11:30:00.000Z", // ۱۵:۰۰ تهران
    status: "confirmed",
    ...overrides,
  };
}

function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "pay1",
    patientId: "p1",
    appointmentId: "a1",
    amountToman: 500_000,
    paymentMethodId: "m1",
    insuranceTypeId: null,
    paidAt: "2026-11-29T09:00:00.000Z",
    recordedBy: "u1",
    reversesPaymentId: null,
    note: null,
    createdAt: "2026-11-29T09:00:00.000Z",
    ...overrides,
  };
}

describe("pendingPaymentAppointments — صف پرداخت امروز", () => {
  it("نوبت امروزِ بی‌پرداخت را برمی‌گرداند", () => {
    const list = pendingPaymentAppointments([appointment()], [], NOW);
    expect(list.map((item) => item.id)).toEqual(["a1"]);
  });

  it("نوبتی که پرداخت معتبر دارد نمی‌آید", () => {
    const list = pendingPaymentAppointments([appointment()], [payment()], NOW);
    expect(list).toEqual([]);
  });

  it("پرداختِ معکوس‌شده یعنی نوبت هنوز بی‌پرداخت است", () => {
    const payments = [
      payment(),
      payment({ id: "rev1", amountToman: -500_000, reversesPaymentId: "pay1", paidAt: "2026-11-29T09:30:00.000Z" }),
    ];
    const list = pendingPaymentAppointments([appointment()], payments, NOW);
    expect(list.map((item) => item.id)).toEqual(["a1"]);
  });

  it("نوبت روز دیگر، لغوشده و در انتظار تأیید نمی‌آید", () => {
    const list = pendingPaymentAppointments(
      [
        appointment({ id: "tomorrow", startsAt: "2026-11-30T08:00:00.000Z" }),
        appointment({ id: "cancelled", status: "cancelled" }),
        appointment({ id: "requested", status: "requested" }),
        appointment({ id: "today", startsAt: "2026-11-29T14:00:00.000Z" }),
      ],
      [],
      NOW,
    );
    expect(list.map((item) => item.id)).toEqual(["today"]);
  });

  it("به ترتیب ساعت مرتب است", () => {
    const list = pendingPaymentAppointments(
      [
        appointment({ id: "late", startsAt: "2026-11-29T15:00:00.000Z" }),
        appointment({ id: "early", startsAt: "2026-11-29T06:00:00.000Z" }),
      ],
      [],
      NOW,
    );
    expect(list.map((item) => item.id)).toEqual(["early", "late"]);
  });
});
