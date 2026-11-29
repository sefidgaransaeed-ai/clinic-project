"use server";

import { updateTag } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PUBLIC_INFO_TAG } from "@/modules/site/data";
import { contentWords } from "./match";

/**
 * اکشن پنل: پرسش بی‌پاسخ را با پاسخ تأییدشدهٔ پزشک به پرسش‌های پرتکرار اضافه می‌کند
 * و ردیف را «رسیدگی‌شده» می‌کند (بازنگری H-7، سند 0014).
 *
 * مشارکت در دانش فقط با نشست پزشک انجام می‌شود چون سیاست RLS درج faq_items را
 * فقط به پزشک می‌دهد؛ منشی فهرست را می‌بیند ولی دکمهٔ پاسخ را ندارد.
 * پرسش از خودِ پایگاه داده خوانده می‌شود، نه از ورودی مرورگر، تا متن قابل جعل نباشد.
 */

const MAX_ANSWER_LENGTH = 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveAnswerResult = { ok: true; message: string } | { ok: false; message: string };

/** کلیدواژهٔ دستی (با ویرگول جدا شده) یا ساخت خودکار از واژه‌های خود پرسش */
function parseKeywords(raw: string, question: string): string[] {
  const manual = raw
    .split(/[،,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const list = manual.length > 0 ? manual : contentWords(question).slice(0, 6);
  return [...new Set(list)].slice(0, 12);
}

export async function saveUnansweredAnswer(input: {
  id: unknown;
  answer: unknown;
  keywords?: unknown;
}): Promise<SaveAnswerResult> {
  await requireRole(["doctor"]);

  const id = typeof input.id === "string" ? input.id : "";
  const answer = typeof input.answer === "string" ? input.answer.trim() : "";
  const keywordsText = typeof input.keywords === "string" ? input.keywords : "";

  if (!UUID_PATTERN.test(id)) {
    return { ok: false, message: "ردیف پرسش شناسایی نشد؛ صفحه را تازه کنید." };
  }
  if (answer.length < 3) {
    return { ok: false, message: "پاسخ را بنویسید." };
  }
  if (answer.length > MAX_ANSWER_LENGTH) {
    return { ok: false, message: `پاسخ حداکثر ${MAX_ANSWER_LENGTH} حرف می‌تواند باشد.` };
  }

  const supabase = await createClient();

  const { data: row, error: rowError } = await supabase
    .from("chatbot_unanswered")
    .select("id, question, resolved_at")
    .eq("id", id)
    .maybeSingle();
  if (rowError || !row) {
    return { ok: false, message: "پرسش پیدا نشد." };
  }
  if (row.resolved_at) {
    return { ok: false, message: "این پرسش قبلاً پاسخ داده شده است؛ فهرست را تازه کنید." };
  }

  const { data: last } = await supabase
    .from("faq_items")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: created, error: insertError } = await supabase
    .from("faq_items")
    .insert({
      question: row.question,
      answer,
      keywords: parseKeywords(keywordsText, row.question),
      sort_order: (last?.sort_order ?? 0) + 1,
      is_active: true,
    })
    .select("id")
    .single();
  if (insertError || !created) {
    return { ok: false, message: "افزودن به پرسش‌های پرتکرار ناموفق بود؛ دوباره تلاش کنید." };
  }

  const { error: resolveError } = await supabase
    .from("chatbot_unanswered")
    .update({ resolved_at: new Date().toISOString(), faq_item_id: created.id })
    .eq("id", id)
    .is("resolved_at", null);
  if (resolveError) {
    return { ok: false, message: "پرسش به دانش اضافه شد، ولی علامت رسیدگی ثبت نشد." };
  }

  // سایت و ویجت همان لحظه پاسخ تازه را ببینند
  updateTag(PUBLIC_INFO_TAG);
  return { ok: true, message: "به دانش چت‌بات اضافه شد؛ از این به بعد پاسخ داده می‌شود." };
}
