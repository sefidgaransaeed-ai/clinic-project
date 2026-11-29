"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveUnansweredAnswer } from "../panel-actions";

/**
 * فرم درج پاسخ تأییدشده برای یک ردیف بی‌پاسخ.
 * پرسش از خود ردیف خوانده می‌شود؛ این فرم فقط پاسخ و کلیدواژهٔ اختیاری می‌گیرد.
 */
export function UnansweredAnswerForm({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState("");
  const [keywords, setKeywords] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 rounded-lg bg-[#262261] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#404099] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        پاسخ تأییدشده
      </button>
    );
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null);
    startTransition(async () => {
      const outcome = await saveUnansweredAnswer({ id, answer, keywords });
      setResult(outcome);
      if (outcome.ok) {
        setAnswer("");
        setKeywords("");
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={submit} className="w-full space-y-2 rounded-xl border border-black/10 p-3 dark:border-white/15">
      <label htmlFor={`answer-${id}`} className="block text-xs font-bold">
        پاسخ تأییدشده برای مراجع
      </label>
      <textarea
        id={`answer-${id}`}
        value={answer}
        onChange={(event) => setAnswer(event.target.value)}
        rows={3}
        required
        className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm leading-6 outline-none focus:border-[#262261] dark:border-white/20"
        placeholder="پاسخی که تأیید می‌کنید و از این به بعد چت‌بات می‌دهد"
      />
      <div>
        <label htmlFor={`keywords-${id}`} className="block text-xs font-bold">
          کلیدواژه‌ها (اختیاری، با ویرگول)
        </label>
        <input
          id={`keywords-${id}`}
          value={keywords}
          onChange={(event) => setKeywords(event.target.value)}
          className="mt-1 w-full rounded-lg border border-black/15 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-[#262261] dark:border-white/20"
          placeholder="اگر خالی بماند، از خود پرسش ساخته می‌شود"
        />
      </div>
      {result ? (
        <p
          role="status"
          className={`rounded-lg px-3 py-2 text-xs font-bold ${
            result.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
          }`}
        >
          {result.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-[#262261] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
        >
          {pending ? "در حال ذخیره…" : "ثبت پاسخ و خروج از صف"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={pending}
          className="rounded-lg border border-black/15 px-3 py-1.5 text-xs font-bold dark:border-white/20"
        >
          انصراف
        </button>
      </div>
    </form>
  );
}
