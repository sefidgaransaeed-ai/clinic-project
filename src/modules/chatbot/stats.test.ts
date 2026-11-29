import { describe, expect, it } from "vitest";
import { groupUnanswered, summarizeEvents } from "./stats";

describe("summarizeEvents", () => {
  it("نرخ پاسخ را فقط روی پرسش‌های اجرایی حساب می‌کند", () => {
    const summary = summarizeEvents([
      { outcome: "answered", question: "ساعت کاری" },
      { outcome: "answered", question: "آدرس" },
      { outcome: "none", question: "پارکینگ" },
      { outcome: "greeting", question: "سلام" },
      { outcome: "medical", question: "زانوم درد می‌کند" },
    ]);
    expect(summary).toEqual({
      total: 5,
      answered: 2,
      unanswered: 1,
      offTopic: 2,
      answerRate: 2 / 3,
    });
  });

  it("بدون پرسش اجرایی، نرخ null است نه صفر", () => {
    const summary = summarizeEvents([{ outcome: "greeting", question: "سلام" }]);
    expect(summary.answerRate).toBeNull();
  });

  it("رویداد بدون داده نادیده گرفته نمی‌شود ولی در هیچ دسته‌ای هم نیست", () => {
    const summary = summarizeEvents([{ outcome: "unknown", question: "x" }]);
    expect(summary.total).toBe(1);
    expect(summary.answerRate).toBeNull();
  });
});

describe("groupUnanswered", () => {
  it("پرسش‌های یکسان با تفاوت نیم‌فاصله و رقم را یکی می‌شمارد", () => {
    const groups = groupUnanswered([
      "ساعت کاری شنبه‌ها؟",
      "ساعت  کاری شنبه ها",
      "پارکینگ دارید؟",
      "ساعت کاری شنبه ها",
    ]);
    expect(groups[0]).toEqual({ question: "ساعت کاری شنبه‌ها؟", count: 3 });
    expect(groups[1]).toEqual({ question: "پارکینگ دارید؟", count: 1 });
  });

  it("حداکثر limit گروه برمی‌گرداند", () => {
    const groups = groupUnanswered(["الف", "ب", "ج"], 2);
    expect(groups).toHaveLength(2);
  });
});
