/**
 * محاسبهٔ عملکرد چت‌بات — فقط تابع خالص، بدون Supabase، تا آزمون‌پذیر باشد.
 *
 * «نرخ پاسخ» یعنی از پرسش‌هایی که پاسخ‌دادن به آن‌ها معنا داشت (پرسش اجرایی، نه سلام
 * و نه پرسش پزشکی) چند تا پاسخ گرفتند. سلام و پرسش پزشکی جدا شمرده می‌شوند تا نرخ را
 * مصنوعی بالا نبرند.
 */

export type ChatEventOutcome = "answered" | "greeting" | "medical" | "none";

export type ChatEventRow = {
  outcome: string;
  question: string;
};

export type ChatEventSummary = {
  total: number;
  answered: number;
  /** پرسش اجرایی که پاسخش پیدا نشد */
  unanswered: number;
  /** سلام یا پرسش پزشکی؛ پاسخ‌دادن به آن‌ها معنا ندارد */
  offTopic: number;
  /** answered / (answered + unanswered)؛ اگر پرسشی نبوده null */
  answerRate: number | null;
};

export function summarizeEvents(rows: readonly ChatEventRow[]): ChatEventSummary {
  let answered = 0;
  let unanswered = 0;
  let offTopic = 0;

  for (const row of rows) {
    switch (row.outcome) {
      case "answered":
        answered += 1;
        break;
      case "none":
        unanswered += 1;
        break;
      case "greeting":
      case "medical":
        offTopic += 1;
        break;
      default:
        break;
    }
  }

  const answerable = answered + unanswered;
  return {
    total: rows.length,
    answered,
    unanswered,
    offTopic,
    answerRate: answerable === 0 ? null : answered / answerable,
  };
}

export type UnansweredGroup = { question: string; count: number };

/** نرمال‌سازی سبک برای شمارش پرسش‌های یکسان؛ خودِ متن برای نمایش دست‌نخورده می‌ماند */
function questionKey(question: string): string {
  return question
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[‌‎‏]/g, " ")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * پرسش‌های بی‌پاسخِ تکراری را با هم می‌شمارد. ورودی باید جدیدترین‌ها اول باشد؛
 * متن نمایشی از اولین رخداد (جدیدترین) برداشته می‌شود.
 */
export function groupUnanswered(questions: readonly string[], limit = 5): UnansweredGroup[] {
  const groups = new Map<string, UnansweredGroup>();
  for (const question of questions) {
    const key = questionKey(question);
    if (!key) continue;
    const found = groups.get(key);
    if (found) found.count += 1;
    else groups.set(key, { question: question.trim(), count: 1 });
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
