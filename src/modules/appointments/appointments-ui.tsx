"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  bookManualAppointment,
  changeAppointmentStatus,
  confirmRequest,
  correctNationalId,
  rejectRequest,
  renameAppointment,
  restoreRequest,
  type ConfirmRequestInput,
  type RequestActionResult,
} from "./actions";
import { DB_WRITE_FAILED_MESSAGE } from "./db-errors";
import {
  checkManualPatient,
  checkManualSlot,
  getAllRequests,
  getApprovedRequests,
  getCalendarAppointments,
  getCancelledRequests,
  getDayAppointments,
  getExistingPatientFieldErrors,
  getPatientFieldErrors,
  getRequestedAppointments,
  getSelectableStatuses,
  isAppointmentStatusLocked,
  PAST_EDIT_LOCKED_MESSAGE,
  searchAllAppointments,
  type ManualPatientCheck,
  type PatientFieldErrors,
} from "./data";
import {
  addDays,
  appointmentDateKey,
  appointmentLocalTime,
  calculateAge,
  formatAppointmentTime,
  formatGregorianDayLabel,
  formatJalaliDayLabel,
  formatJalaliLongDate,
  formatJalaliShortDate,
  formatJalaliWeek,
  getTehranDateKey,
  getWeekDates,
  getWeekStart,
  getWeekday,
  JALALI_MONTH_NAMES,
} from "./date";
import {
  getCalendarSlotTimes,
  getManualSlotWarning,
  getManualStartOptions,
  pickInitialStartTime,
  type ManualSlotWarning,
} from "./manual-slots";
import { getSuggestedContactMobile, searchPatients, suggestPatients } from "./panel-patient-search";
import { PatientNameCombobox } from "./patient-name-combobox";
import { formatPhone } from "@/modules/site/format";
import {
  GENDER_OPTIONS,
  getBirthDayCount,
  getBirthYearOptions,
  splitBirthDate,
  updateBirthDatePart,
  validateBirthDate,
  validateRequesterMobile,
} from "./patient-validation";
import { hasSearchQuery } from "./search";
import { getStatusLabel, statusLabels } from "./status-labels";
import {
  appointmentRange,
  findClosure,
  getSlotCoverage,
  getWorkingWindow,
  MANUAL_DURATION_OPTIONS,
  MANUAL_FIRST_START_MINUTES,
  minutesToTime,
  timeToMinutes,
  type SlotCoverage,
} from "./slots";
import type {
  AppointmentSource,
  AppointmentStatus,
  AppointmentWithPatient,
  AppointmentSnapshot,
  CancelReason,
  NewPatientInput,
  PanelSnapshot,
  Patient,
  PatientExtrasInput,
} from "./types";

const statusStyles: Record<AppointmentStatus, string> = {
  requested: "border-amber-200 bg-amber-50 text-amber-800",
  confirmed: "border-sky-200 bg-sky-50 text-sky-800",
  arrived: "border-violet-200 bg-violet-50 text-violet-800",
  done: "border-emerald-200 bg-emerald-50 text-emerald-800",
  no_show: "border-rose-200 bg-rose-50 text-rose-800",
  cancelled: "border-slate-200 bg-slate-100 text-slate-700",
};

const sourceLabels: Record<AppointmentSource, string> = {
  panel: "ثبت دستی",
  site: "درخواست از سایت",
};

/** ساعتی که پنجرهٔ ثبت دستی برای روز تعطیل یا غیرکاری باز می‌شود (اولین ساعت آزاد جایش را می‌گیرد). */
const OFF_DAY_START_TIME = minutesToTime(MANUAL_FIRST_START_MINUTES);

const NAME_SUGGESTION_HINT = "با نوشتن ۲ حرف اول نام، یا ۳ رقم اول کد ملی یا شمارهٔ مراجع، مراجع‌های ثبت‌شده پیشنهاد می‌شوند.";
const PICKED_PATIENT_HINT = "مراجع ثبت‌شده انتخاب شد. اگر نام، کد ملی یا شمارهٔ شخصی مراجع را عوض کنید، این انتخاب لغو می‌شود.";
const CONTACT_FROM_PATIENT_HINT = "شمارهٔ تماس از اطلاعات ثبت‌شدهٔ مراجع پر شد. اگر شمارهٔ دیگری مناسب‌تر است عوضش کنید.";
/** پس از پرشدنِ شمارهٔ تماس هنوز نوبتی ثبت نشده؛ منشی ویرایشش می‌کند و دوباره دکمهٔ ثبت را می‌زند. */
const CONTACT_FROM_PATIENT_RETRY_HINT = "شمارهٔ تماس از پروندهٔ مراجع پر شد. اگر شمارهٔ دیگری مناسب‌تر است عوضش کنید، سپس دوباره دکمهٔ ثبت را بزنید.";

/** مقدارِ تاریخ تولد یا جنس که از پروندهٔ مراجعِ انتخاب‌شده آمده؛ فقط‌خواندنی است و بازنویسی نمی‌شود. */
const RECORDED_VALUE_NOTE = "این مقدار در پرونده ثبت شده است.";

const durationLabels: Record<(typeof MANUAL_DURATION_OPTIONS)[number], string> = {
  15: "۱۵ دقیقه",
  30: "۳۰ دقیقه",
  45: "۴۵ دقیقه",
  60: "۶۰ دقیقه",
};

/**
 * ردیف‌هایی که سرور فرستاده در state محلی نگه داشته می‌شوند. اگر سرور ردیف‌های تازه فرستاد
 * (مثلاً با بازگشت به صفحه)، state از نو با همان‌ها ساخته می‌شود و نسخهٔ قدیمی را نگه نمی‌دارد.
 * ثبت‌ها که به پایگاه داده وصل شوند (برش ب) همین state را به‌روز می‌کنند.
 */
export function useServerRows<T>(fromServer: T) {
  const [state, setState] = useState({ source: fromServer, rows: fromServer });
  const isCurrent = state.source === fromServer;
  if (!isCurrent) {
    setState({ source: fromServer, rows: fromServer });
  }
  return [isCurrent ? state.rows : fromServer, (rows: T) => setState({ source: fromServer, rows })] as const;
}

/** صفحه‌ای که ردیف‌هایش را نتوانست بخواند: پیام فارسی، بدون جدول خالی که گمراه کند. */
export function PanelLoadFailed({ title, message }: { title: string; message: string }) {
  return (
    <PanelShell title={title} description="فهرست از پایگاه داده خوانده نشد.">
      <Notice message={message} ok={false} />
    </PanelShell>
  );
}

export function StatusBadge({ status, cancelReason }: { status: AppointmentStatus; cancelReason: CancelReason | null }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${statusStyles[status]}`}>
      {getStatusLabel(status, cancelReason)}
    </span>
  );
}

export function PanelShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const links = [
    { href: "/panel/today", label: "نوبت‌های امروز" },
    { href: "/panel/requests", label: "درخواست‌ها" },
    { href: "/panel/appointments", label: "تقویم هفتگی" },
    { href: "/panel/patients", label: "مراجعان" },
  ];

  return (
    <main dir="rtl" className="appointments-theme min-h-screen bg-slate-50 px-4 py-6 text-right text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="rounded-3xl bg-[#262261] px-5 py-6 text-white shadow-sm sm:px-8">
          <p className="text-base font-medium text-[#fde5c8]">پنل نوبت‌های مطب</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{title}</h1>
              <p className="mt-2 max-w-2xl text-base leading-6 text-slate-300">{description}</p>
            </div>
            <span className="w-fit rounded-full bg-white/10 px-3 py-1.5 text-base font-medium text-slate-200">
              خواندن از پایگاه داده · ثبت هنوز وصل نیست
            </span>
          </div>
        </header>

        <nav aria-label="بخش‌های نوبت" className="mt-4 grid grid-cols-4 gap-2 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200">
          {links.map((link) => {
            // صفحهٔ هر مراجع (/panel/patients/…) هم زیرمجموعهٔ «مراجعان» است.
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center rounded-xl px-2 text-center text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  active ? "bg-sky-700 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

export function Notice({ message, ok = true }: { message: string; ok?: boolean }) {
  if (!message) {
    return null;
  }

  return (
    <p
      role={ok ? undefined : "alert"}
      aria-live={ok ? "polite" : undefined}
      className={`mb-4 rounded-xl border px-4 py-3 text-base font-medium ${
        ok ? "border-sky-200 bg-sky-50 text-sky-900" : "border-rose-200 bg-rose-50 text-rose-900"
      }`}
    >
      {message}
    </p>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-sm">
      <h2 className="font-bold text-slate-800">{title}</h2>
      <p className="mt-2 text-base leading-6 text-slate-500">{description}</p>
    </div>
  );
}

const dayDescription = "تا ۷ روز پس از نوبت می‌توانید وضعیت را تغییر دهید.";

/** فقط تاریخ ISO معتبر (مثل ۲۰۲۶-۱۰-۲۲) پذیرفته می‌شود؛ هر چیز دیگر یعنی «امروز». */
function isDateKey(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}

export function TodayAppointmentsView({ initialSnapshot }: { initialSnapshot: PanelSnapshot }) {
  return (
    <Suspense
      fallback={
        <PanelShell title="نوبت‌های امروز" description={dayDescription}>
          <EmptyState title="در حال آماده‌سازی فهرست" description="نوبت‌های امروز در حال بارگذاری است." />
        </PanelShell>
      }
    >
      <DayAppointmentsView initialSnapshot={initialSnapshot} />
    </Suspense>
  );
}

/** فهرست نوبت‌های یک روز: پیش‌فرض امروز، یا روز `?date=` و برجسته‌کردن نوبت `?appointment=`. */
function DayAppointmentsView({ initialSnapshot }: { initialSnapshot: PanelSnapshot }) {
  const [snapshot] = useServerRows(initialSnapshot);
  const today = snapshot.today;
  const searchParams = useSearchParams();
  const requestedDate = searchParams.get("date");
  const highlightId = searchParams.get("appointment");
  const explicitDate = isDateKey(requestedDate) ? requestedDate : null;
  const dateKey = explicitDate ?? today;
  const isToday = explicitDate === null || explicitDate === today;
  const appointments = dateKey ? getDayAppointments(snapshot, dateKey) : [];
  const highlightFound = appointments.some((appointment) => appointment.id === highlightId);
  const router = useRouter();
  const [notice, setNotice] = useState({ message: "", ok: true });
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const isSearching = hasSearchQuery(searchQuery);
  const searchResults = useMemo(() => searchAllAppointments(snapshot, searchQuery), [snapshot, searchQuery]);

  useEffect(() => {
    if (highlightFound) {
      document.getElementById(`appointment-${highlightId}`)?.scrollIntoView({ block: "center" });
    }
  }, [highlightFound, highlightId]);

  async function changeStatus(appointmentId: string, status: AppointmentStatus) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await changeAppointmentStatus(appointmentId, status);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok) {
        router.refresh();
      }
    } catch {
      setNotice({ ok: false, message: DB_WRITE_FAILED_MESSAGE });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PanelShell title={isToday ? "نوبت‌های امروز" : "نوبت‌های این روز"} description={dayDescription}>
      <AppointmentSearchBox value={searchQuery} onChange={setSearchQuery} />
      {isSearching ? <AppointmentSearchResults results={searchResults} onSelect={() => setSearchQuery("")} /> : null}

      <section aria-labelledby="today-heading" hidden={isSearching}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-sky-800">{dateKey ? formatJalaliShortDate(dateKey) : "در حال آماده‌سازی تاریخ…"}</p>
            <h2 id="today-heading" className="mt-1 text-xl font-black text-slate-900">
              {appointments.length} نوبت در برنامه
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isToday ? null : (
              <Link
                href="/panel/today"
                className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
              >
                بازگشت به امروز
              </Link>
            )}
            <span className="rounded-full bg-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700">هر بازه: ۱۵ دقیقه</span>
          </div>
        </div>

        <Notice message={notice.message} ok={notice.ok} />

        {appointments.length === 0 ? (
          <EmptyState
            title={isToday ? "نوبتی برای امروز ثبت نشده است" : "نوبتی برای این روز ثبت نشده است"}
            description="پس از ثبت یا تأیید نوبت، فهرست روز در همین بخش دیده می‌شود."
          />
        ) : (
          <div className="space-y-3">
            {appointments.map((appointment) => {
              const isLinked = appointment.patient_id !== null;
              const isLocked = isAppointmentStatusLocked(appointment, today);
              const lockedMessageId = `status-locked-${appointment.id}`;
              return (
                <article
                  key={appointment.id}
                  id={`appointment-${appointment.id}`}
                  className={`rounded-2xl bg-white p-4 shadow-sm sm:p-5 ${
                    appointment.id === highlightId ? "ring-2 ring-sky-600" : "ring-1 ring-slate-200"
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="min-w-16 rounded-xl bg-slate-100 px-2 py-2 text-center text-sm font-black text-slate-800">
                        {formatAppointmentTime(appointment.starts_at)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate font-bold text-slate-900">{appointment.requester_name}</h3>
                          <StatusBadge status={appointment.status} cancelReason={appointment.cancel_reason} />
                        </div>
                        <p className="mt-1 text-sm text-slate-600">
                          {formatPhone(appointment.requester_mobile)}
                        </p>
                        {appointment.note ? <p className="mt-2 text-sm text-slate-500">{appointment.note}</p> : null}
                      </div>
                    </div>

                    {isLinked ? (
                      <div className="flex flex-col gap-2 sm:items-end">
                        <div
                          role="group"
                          aria-label={`وضعیت نوبت ${appointment.requester_name}`}
                          aria-describedby={isLocked ? lockedMessageId : undefined}
                          className="flex flex-wrap gap-2 sm:justify-end"
                        >
                          {getSelectableStatuses().map((status) => {
                            const current = appointment.status === status;
                            return (
                              <button
                                key={status}
                                type="button"
                                aria-pressed={current}
                                disabled={isLocked}
                                onClick={() => {
                                  if (!current) {
                                    void changeStatus(appointment.id, status);
                                  }
                                }}
                                className={`min-h-11 rounded-xl border px-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                                  current
                                    ? `${statusStyles[status]} cursor-default ring-2 ring-current`
                                    : isLocked
                                      ? "border-slate-300 bg-white text-slate-700 opacity-50"
                                      : "border-slate-300 bg-white text-slate-700 hover:border-sky-400 hover:bg-sky-50"
                                } ${isLocked ? "cursor-not-allowed" : ""}`}
                              >
                                {statusLabels[status]}
                              </button>
                            );
                          })}
                        </div>
                        {isLocked ? (
                          <p id={lockedMessageId} className="max-w-md text-sm leading-6 text-slate-600">
                            {PAST_EDIT_LOCKED_MESSAGE}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <Link
                        href="/panel/requests"
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-sm font-bold text-sky-800 transition-colors hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                      >
                        بررسی در «درخواست‌ها»
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </PanelShell>
  );
}

const requestsDescription = "پیش از تأیید، هر درخواست باید به یک مراجع وصل شود.";

export function RequestsAppointmentsView({ initialSnapshot }: { initialSnapshot: PanelSnapshot }) {
  return (
    <Suspense
      fallback={
        <PanelShell title="درخواست‌های نوبت" description={requestsDescription}>
          <EmptyState title="در حال آماده‌سازی فهرست" description="درخواست‌ها در حال بارگذاری است." />
        </PanelShell>
      }
    >
      <RequestsView initialSnapshot={initialSnapshot} />
    </Suspense>
  );
}

/** فهرست درخواست‌ها؛ با `?appointment=` همان درخواست را برجسته می‌کند (مقصد نتیجه‌های جست‌وجو). */
function RequestsView({ initialSnapshot }: { initialSnapshot: PanelSnapshot }) {
  const [snapshot] = useServerRows(initialSnapshot);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("appointment");
  const pendingRequests = getRequestedAppointments(snapshot);
  const approvedRequests = getApprovedRequests(snapshot);
  const cancelledRequests = getCancelledRequests(snapshot);
  const allRequests = getAllRequests(snapshot);
  const highlightFound = allRequests.some((appointment) => appointment.id === highlightId);
  const [filter, setFilter] = useState<"all" | "requested" | "confirmed" | "cancelled">("all");
  // شیء است نه رشته، تا پیامِ هم‌متنِ پشت‌سرهم هم دوباره به نمایش برسد.
  const [notice, setNoticeState] = useState({ message: "" });
  const setNotice = (message: string) => setNoticeState({ message });
  const noticeRef = useRef<HTMLDivElement>(null);
  const [cardError, setCardError] = useState<{ id: string; message: string; nationalIdConflict?: boolean } | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<AppointmentWithPatient | null>(null);
  const [correctingRequest, setCorrectingRequest] = useState<AppointmentWithPatient | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const isSearching = hasSearchQuery(searchQuery);
  const searchResults = useMemo(() => searchAllAppointments(snapshot, searchQuery), [snapshot, searchQuery]);

  const requests = {
    all: allRequests,
    requested: pendingRequests,
    confirmed: approvedRequests,
    cancelled: cancelledRequests,
  }[filter];
  const filters = [
    { value: "all", label: "همه", count: allRequests.length },
    { value: "requested", label: "در انتظار", count: pendingRequests.length },
    { value: "confirmed", label: "تأییدشده", count: approvedRequests.length },
    { value: "cancelled", label: "ردشده / لغوشده", count: cancelledRequests.length },
  ] as const;
  const emptyState =
    filter === "cancelled"
      ? { title: "درخواست ردشده یا لغوشده‌ای وجود ندارد", description: "درخواست‌هایی که رد کنید اینجا می‌مانند و می‌توانید آن‌ها را برگردانید." }
      : filter === "confirmed"
        ? { title: "درخواست تأییدشده‌ای وجود ندارد", description: "درخواست‌هایی که تأیید کنید اینجا می‌مانند." }
        : { title: "درخواستی در انتظار نیست", description: "درخواست‌های ثبت‌شده از سایت در این بخش نمایش داده می‌شوند." };

  useEffect(() => {
    if (highlightFound) {
      document.getElementById(`request-${highlightId}`)?.scrollIntoView({ block: "center" });
    }
  }, [highlightFound, highlightId]);

  // پیام بالای فهرست است و با زدنِ دکمهٔ یک کارتِ پایین از دید بیرون می‌ماند؛ پس صفحه را به آن می‌بریم.
  useEffect(() => {
    if (notice.message) {
      noticeRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [notice]);

  async function perform(action: () => Promise<RequestActionResult>): Promise<RequestActionResult> {
    try {
      return await action();
    } catch {
      return { ok: false, message: DB_WRITE_FAILED_MESSAGE };
    }
  }

  // دکمه‌های کارت: خطا کنار خودِ کارت نشان داده می‌شود، چون بالای فهرست ممکن است از دید بیرون باشد.
  async function runOnCard(appointmentId: string, action: () => Promise<RequestActionResult>) {
    if (busy) {
      return;
    }
    setBusy(true);
    const result = await perform(action);
    setBusy(false);
    if (result.ok) {
      setCardError(null);
      setNotice(result.message);
      router.refresh();
    } else {
      setCardError({ id: appointmentId, message: result.message, nationalIdConflict: result.nationalIdConflict });
      setNotice("");
    }
  }

  // پنجره‌ها: پیام خطا را برمی‌گردانند تا پنجره باز بماند؛ `null` یعنی کار تمام شد و پنجره بسته می‌شود.
  async function runInDialog(action: () => Promise<RequestActionResult>, onDone: () => void): Promise<string | null> {
    if (busy) {
      return null;
    }
    setBusy(true);
    const result = await perform(action);
    setBusy(false);
    if (!result.ok) {
      return result.message;
    }
    setCardError(null);
    setNotice(result.message);
    onDone();
    router.refresh();
    return null;
  }

  return (
    <PanelShell title="درخواست‌های نوبت" description={requestsDescription}>
      <AppointmentSearchBox value={searchQuery} onChange={setSearchQuery} />
      {isSearching ? <AppointmentSearchResults results={searchResults} onSelect={() => setSearchQuery("")} /> : null}

      <section aria-labelledby="requests-heading" hidden={isSearching}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-amber-800">در انتظار بررسی منشی</p>
            <h2 id="requests-heading" className="mt-1 text-xl font-black text-slate-900">
              {pendingRequests.length} درخواست جدید
            </h2>
          </div>
          <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900">تأیید، نوبت را قطعی می‌کند</span>
        </div>

        <div role="group" aria-label="فیلتر درخواست‌ها" className="mb-4 flex flex-wrap gap-2">
          {filters.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.value)}
                className={`min-h-11 rounded-full px-4 text-sm font-bold ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  active ? "bg-sky-700 text-white ring-sky-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-100"
                }`}
              >
                {item.label} ({item.count})
              </button>
            );
          })}
        </div>

        <div ref={noticeRef}>
          <Notice message={notice.message} />
        </div>

        {requests.length === 0 ? (
          <EmptyState title={emptyState.title} description={emptyState.description} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {requests.map((appointment) => (
              <article
                key={appointment.id}
                id={`request-${appointment.id}`}
                className={`rounded-2xl p-5 ${appointment.id === highlightId ? "ring-2 ring-sky-600" : "ring-1 ring-slate-200"} ${appointment.status === "cancelled" ? "bg-slate-100" : "bg-white shadow-sm"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900">{appointment.requester_name}</h3>
                    <p className="mt-1 text-sm text-slate-600" dir="ltr">
                      {appointment.requester_mobile}
                    </p>
                  </div>
                  <StatusBadge status={appointment.status} cancelReason={appointment.cancel_reason} />
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm">
                  <div>
                    <dt className="text-slate-500">{appointment.status === "requested" ? "زمان پیشنهادی" : "ساعت نوبت"}</dt>
                    <dd className="mt-1 font-bold text-slate-800">{formatAppointmentTime(appointment.starts_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{appointment.status === "requested" ? "تاریخ" : "روز نوبت"}</dt>
                    <dd className="mt-1 font-bold text-slate-800">{formatJalaliShortDate(appointmentDateKey(appointment.starts_at))}</dd>
                  </div>
                  {appointment.patient ? (
                    <div className="col-span-2">
                      <dt className="text-slate-500">مراجع وصل‌شده</dt>
                      <dd className="mt-1 font-bold text-slate-800">{appointment.patient.full_name}</dd>
                    </div>
                  ) : null}
                </dl>
                {cardError?.id === appointment.id ? (
                  <div className="mt-5 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">
                    <p role="alert">{cardError.message}</p>
                    {cardError.nationalIdConflict ? (
                      <button
                        type="button"
                        onClick={() => setCorrectingRequest(appointment)}
                        className="mt-2 min-h-11 w-full rounded-xl border border-rose-300 bg-white px-3 text-sm font-bold text-rose-800 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
                      >
                        اصلاح کد ملی
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {appointment.status === "cancelled" && appointment.patient_id === null ? (
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => void runOnCard(appointment.id, () => restoreRequest(appointment.id))}
                      className="min-h-11 w-full rounded-xl border border-sky-200 bg-white px-3 text-sm font-bold text-sky-800 transition-colors hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                    >
                      بازگرداندن
                    </button>
                  </div>
                ) : appointment.status !== "requested" ? (
                  <div className="mt-5">
                    <Link
                      href={`/panel/today?date=${appointmentDateKey(appointment.starts_at)}&appointment=${appointment.id}`}
                      className="flex min-h-11 w-full items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-sm font-bold text-sky-800 transition-colors hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                    >
                      رفتن به نوبت
                    </Link>
                  </div>
                ) : (
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void runOnCard(appointment.id, () => confirmRequest({ appointmentId: appointment.id }))}
                      className="min-h-11 rounded-xl bg-sky-700 px-3 text-sm font-bold text-white transition-colors hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                    >
                      تأیید درخواست
                    </button>
                    <button
                      type="button"
                      onClick={() => void runOnCard(appointment.id, () => rejectRequest(appointment.id))}
                      className="min-h-11 rounded-xl border border-rose-200 bg-white px-3 text-sm font-bold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
                    >
                      رد درخواست
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {selectedRequest ? (
        <ConfirmRequestDialog
          appointment={selectedRequest}
          snapshot={snapshot}
          onConfirm={(choice) =>
            runInDialog(
              () => confirmRequest({ appointmentId: selectedRequest.id, ...choice }),
              () => setSelectedRequest(null),
            )
          }
          onClose={() => setSelectedRequest(null)}
        />
      ) : null}

      {correctingRequest ? (
        <CorrectNationalIdDialog
          appointment={correctingRequest}
          onSubmit={(nationalId) =>
            runInDialog(
              () => correctNationalId(correctingRequest.id, nationalId),
              () => setCorrectingRequest(null),
            )
          }
          onClose={() => setCorrectingRequest(null)}
        />
      ) : null}
    </PanelShell>
  );
}

function ConfirmRequestDialog({
  appointment,
  snapshot,
  onConfirm,
  onClose,
}: {
  appointment: AppointmentWithPatient;
  snapshot: AppointmentSnapshot;
  /** پیام خطا را برمی‌گرداند تا پنجره باز بماند؛ `null` یعنی تأیید شد و والد پنجره را می‌بندد. */
  onConfirm: (choice: Pick<ConfirmRequestInput, "patientId" | "newPatient">) => Promise<string | null>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [query, setQuery] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<PatientFieldErrors>({});
  const [newPatient, setNewPatient] = useState<NewPatientInput>({
    full_name: appointment.requester_name,
    // «شمارهٔ تماس این نوبت» در درخواستِ «برای شخص دیگر» مال خودِ مراجع نیست، پس پیش‌پر نمی‌شود.
    mobile: appointment.requested_for_self ? appointment.requester_mobile : "",
    national_id: appointment.requester_national_id ?? "",
    birth_date: "",
    gender: "",
  });
  const matches = useMemo(() => searchPatients(snapshot, query), [query, snapshot]);

  function changeNewPatient(next: NewPatientInput, field: keyof NewPatientInput) {
    setNewPatient(next);
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "new") {
      const errors = getPatientFieldErrors(newPatient);
      if (Object.keys(errors).length > 0) {
        setError("");
        setFieldErrors(errors);
        focusFirstInvalidField(errors, "new-patient");
        return;
      }
    } else if (!selectedPatientId) {
      setError("مراجعی انتخاب نشده است. یکی را از فهرست انتخاب کنید یا «ثبت مراجع جدید» را بزنید.");
      return;
    }
    setError("");
    const message = await onConfirm(mode === "existing" ? { patientId: selectedPatientId } : { newPatient });
    if (message) {
      setError(message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-950/50 p-0 sm:items-center sm:justify-center sm:p-6" role="presentation">
      <section aria-modal="true" aria-labelledby="confirm-request-title" role="dialog" className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-sky-800">تأیید درخواست</p>
            <h2 id="confirm-request-title" className="mt-1 text-xl font-black text-slate-900">{appointment.requester_name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="بستن پنجره" className="min-h-11 min-w-11 rounded-xl border border-slate-200 text-lg font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
            ×
          </button>
        </div>

        <form className="mt-6" onSubmit={submit} noValidate>
          <fieldset>
            <legend className="text-sm font-bold text-slate-800">انتخاب مراجع</legend>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMode("existing")} className={`min-h-11 rounded-xl border px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${mode === "existing" ? "border-sky-700 bg-sky-700 text-white" : "border-slate-200 text-slate-700"}`}>
                مراجع موجود
              </button>
              <button type="button" onClick={() => setMode("new")} className={`min-h-11 rounded-xl border px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${mode === "new" ? "border-sky-700 bg-sky-700 text-white" : "border-slate-200 text-slate-700"}`}>
                ثبت مراجع جدید
              </button>
            </div>
          </fieldset>

          {mode === "existing" ? (
            <div className="mt-5">
              <label htmlFor="patient-search" className="text-sm font-bold text-slate-800">جست‌وجو با نام، شماره یا کد ملی</label>
              <input id="patient-search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="نام، شماره یا کد ملی" className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100" />
              <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
                {matches.map((patient) => (
                  <label key={patient.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${selectedPatientId === patient.id ? "border-sky-600 bg-sky-50" : "border-slate-200 hover:border-slate-300"}`}>
                    <span>
                      <span className="block text-sm font-bold text-slate-900">{patient.full_name}</span>
                      <span className="mt-1 block text-xs text-slate-500" dir="ltr">{patient.mobile ? `${patient.mobile} · ` : ""}{patient.national_id}</span>
                    </span>
                    <input type="radio" name="patient" value={patient.id} checked={selectedPatientId === patient.id} onChange={() => setSelectedPatientId(patient.id)} className="h-4 w-4 accent-sky-700" />
                  </label>
                ))}
                {matches.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">
                    مراجعی با این مشخصات پیدا نشد. «ثبت مراجع جدید» را بزنید.
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="mt-5 grid gap-4">
              <Field label="نام و نام خانوادگی" id="new-patient-name" value={newPatient.full_name} onChange={(value) => changeNewPatient({ ...newPatient, full_name: value }, "full_name")} error={fieldErrors.full_name} autoFocus />
              <Field label="شمارهٔ شخصی مراجع (اختیاری؛ ۱۱ رقم، شروع با ۰۹)" id="new-patient-mobile" value={newPatient.mobile} onChange={(value) => changeNewPatient({ ...newPatient, mobile: value }, "mobile")} error={fieldErrors.mobile} inputMode="numeric" optional />
              <Field label="کد ملی (۱۰ رقم)" id="new-patient-national-id" value={newPatient.national_id} onChange={(value) => changeNewPatient({ ...newPatient, national_id: value }, "national_id")} error={fieldErrors.national_id} inputMode="numeric" />
              <BirthDateField id="new-patient-birth-date" value={newPatient.birth_date} onChange={(value) => changeNewPatient({ ...newPatient, birth_date: value }, "birth_date")} error={fieldErrors.birth_date} />
              <GenderSelect id="new-patient-gender" value={newPatient.gender} onChange={(value) => changeNewPatient({ ...newPatient, gender: value }, "gender")} error={fieldErrors.gender} />
            </div>
          )}

          {error ? <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{error}</p> : null}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">انصراف</button>
            <button type="submit" className="min-h-11 rounded-xl bg-sky-700 px-4 text-sm font-bold text-white hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">تأیید و ثبت نوبت</button>
          </div>
        </form>
      </section>
    </div>
  );
}

/** منشی کد ملی درست را وارد می‌کند و همان تأیید خودکار با کد تازه دوباره اجرا می‌شود. */
function CorrectNationalIdDialog({
  appointment,
  onSubmit,
  onClose,
}: {
  appointment: AppointmentWithPatient;
  /** پیام خطا را برمی‌گرداند تا پنجره باز بماند؛ `null` یعنی کار تمام شد. */
  onSubmit: (nationalId: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [nationalId, setNationalId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = await onSubmit(nationalId);
    if (message) {
      setError(message);
      document.getElementById("correct-national-id")?.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-950/50 p-0 sm:items-center sm:justify-center sm:p-6" role="presentation">
      <section aria-modal="true" aria-labelledby="correct-national-id-title" role="dialog" className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-sky-800">اصلاح کد ملی</p>
            <h2 id="correct-national-id-title" className="mt-1 text-xl font-black text-slate-900">{appointment.requester_name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="بستن پنجره" className="min-h-11 min-w-11 rounded-xl border border-slate-200 text-lg font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
            ×
          </button>
        </div>

        <form className="mt-6" onSubmit={submit} noValidate>
          <p className="mb-4 text-base leading-7 text-slate-700">کد ملی درست را از مراجع بگیرید و وارد کنید. درخواست با همین کد دوباره بررسی می‌شود.</p>
          <Field
            label="کد ملی درست (۱۰ رقم)"
            id="correct-national-id"
            value={nationalId}
            onChange={(value) => {
              setNationalId(value);
              setError("");
            }}
            error={error}
            inputMode="numeric"
            autoFocus
          />
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">انصراف</button>
            <button type="submit" className="min-h-11 rounded-xl bg-sky-700 px-4 text-sm font-bold text-white hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">ثبت و تأیید درخواست</button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function Field({
  label,
  id,
  value,
  onChange,
  inputMode,
  autoFocus = false,
  optional = false,
  error,
  hint,
  readOnly = false,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: "numeric";
  autoFocus?: boolean;
  optional?: boolean;
  error?: string;
  /** توضیح ثابت زیر فیلد. */
  hint?: string;
  /** مقدار نمایش داده می‌شود ولی قابل تغییر نیست. */
  readOnly?: boolean;
}) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-base font-bold text-slate-800">
        {label}
        <input id={id} required={!optional} autoFocus={autoFocus} value={value} onChange={(event) => onChange(event.target.value)} inputMode={inputMode} readOnly={readOnly} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={`mt-2 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100 ${readOnly ? "bg-slate-100 text-slate-700" : "bg-white"}`} />
      </label>
      {hint ? <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">{hint}</p> : null}
      {error ? <p id={`${id}-error`} className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
    </div>
  );
}

/** رقم فارسی بدون جداکنندهٔ هزارگان؛ «۱۴۰۵» نه «۱٬۴۰۵». */
const persianNumber = new Intl.NumberFormat("fa-IR", { useGrouping: false });

const birthDateSelectClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100";

/** سن (که هرگز ذخیره نمی‌شود) زیر فیلد تاریخ تولد؛ بدون سن چیزی نشان داده نمی‌شود. */
function AgeLine({ age }: { age: number | null }) {
  return (
    <p role="status" className="mt-1 text-sm text-slate-600 empty:hidden">
      {age === null ? null : `سن: ${persianNumber.format(age)} سال`}
    </p>
  );
}

/**
 * تاریخ تولد شمسی با سه لیست در یک ردیف: روز (راست)، ماه، سال (چپ). `value` همان «روز/ماه/سال» ساخته‌شده است
 * (خالی یعنی هر سه خالی). `recordedDate` تاریخ میلادیِ ثبت‌شده در پروندهٔ مراجع است؛ اگر باشد فقط متن ساده
 * نشان داده می‌شود و تغییر نمی‌کند.
 */
export function BirthDateField({
  id,
  value,
  onChange,
  error,
  recordedDate = null,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  recordedDate?: string | null;
}) {
  const todayKey = getTehranDateKey(new Date());
  const parsed = recordedDate ? null : validateBirthDate(value, todayKey);
  const birthKey = recordedDate ?? (parsed?.ok ? parsed.value : null);
  const age = birthKey ? calculateAge(birthKey, todayKey) : null;

  if (recordedDate) {
    return (
      <div>
        <p className="text-base font-bold text-slate-800">تاریخ تولد</p>
        <p className="mt-2 flex min-h-11 items-center rounded-xl bg-slate-100 px-3 text-base text-slate-700">{formatJalaliLongDate(recordedDate)}</p>
        <p className="mt-1 text-sm text-slate-600">{RECORDED_VALUE_NOTE}</p>
        <AgeLine age={age} />
      </div>
    );
  }

  const parts = splitBirthDate(value);
  const dayCount = getBirthDayCount(parts.month, parts.year);
  const hasAnyPart = parts.day !== "" || parts.month !== "" || parts.year !== "";
  const invalid = error ? true : undefined;
  const describedBy = error ? `${id}-error` : undefined;

  function clear() {
    onChange("");
    document.getElementById(id)?.focus();
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <div className="flex items-center justify-between gap-3">
        <span id={`${id}-label`} className="text-base font-bold text-slate-800">تاریخ تولد (اختیاری)</span>
        <button
          type="button"
          onClick={clear}
          disabled={!hasAnyPart}
          className={`-my-2 min-h-11 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
            hasAnyPart ? "cursor-pointer text-sky-800 underline hover:bg-sky-50 hover:text-sky-900" : "cursor-default text-slate-400"
          }`}
        >
          پاک کردن
        </button>
      </div>
      <div dir="rtl" className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.2fr)] gap-2">
        <select id={id} aria-label="روز تولد" value={parts.day} onChange={(event) => onChange(updateBirthDatePart(value, "day", event.target.value))} aria-invalid={invalid} aria-describedby={describedBy} className={birthDateSelectClass}>
          <option value="">روز</option>
          {Array.from({ length: dayCount }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{persianNumber.format(day)}</option>)}
        </select>
        <select id={`${id}-month`} aria-label="ماه تولد" value={parts.month} onChange={(event) => onChange(updateBirthDatePart(value, "month", event.target.value))} aria-invalid={invalid} aria-describedby={describedBy} className={birthDateSelectClass}>
          <option value="">ماه</option>
          {JALALI_MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
        </select>
        <select id={`${id}-year`} aria-label="سال تولد" value={parts.year} onChange={(event) => onChange(updateBirthDatePart(value, "year", event.target.value))} aria-invalid={invalid} aria-describedby={describedBy} className={birthDateSelectClass}>
          <option value="">سال</option>
          {getBirthYearOptions(todayKey).map((year) => <option key={year} value={year}>{persianNumber.format(year)}</option>)}
        </select>
      </div>
      <AgeLine age={age} />
      {error ? <p id={`${id}-error`} className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
    </div>
  );
}

/** جنس: خالی (پیش‌فرض)، زن یا مرد؛ با برگرداندن به «انتخاب نشده» پاک می‌شود. `locked` یعنی مقدار از پرونده آمده و تغییر نمی‌کند. */
export function GenderSelect({
  id,
  value,
  onChange,
  error,
  locked = false,
}: {
  id: string;
  value: NewPatientInput["gender"];
  onChange: (value: NewPatientInput["gender"]) => void;
  error?: string;
  locked?: boolean;
}) {
  if (locked) {
    const label = GENDER_OPTIONS.find((option) => option.value === value)?.label ?? "";
    return <Field label="جنس (اختیاری)" id={id} value={label} onChange={() => undefined} hint={RECORDED_VALUE_NOTE} optional readOnly />;
  }
  return (
    <div>
      <label htmlFor={id} className="block text-base font-bold text-slate-800">
        جنس (اختیاری)
        <select id={id} value={value} onChange={(event) => onChange(event.target.value as NewPatientInput["gender"])} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100">
          <option value="">انتخاب نشده</option>
          {GENDER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {error ? <p id={`${id}-error`} className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
    </div>
  );
}

const patientFieldIdSuffixes: Record<keyof NewPatientInput, string> = {
  full_name: "name",
  mobile: "mobile",
  national_id: "national-id",
  birth_date: "birth-date",
  gender: "gender",
};

/** پس از ثبت ناموفق، نشانگر را به اولین فیلد دارای خطا می‌برد؛ شناسهٔ فیلدها `${idPrefix}-name|mobile|national-id|birth-date|gender` است. */
function focusFirstInvalidField(errors: PatientFieldErrors, idPrefix: string) {
  const field = (["full_name", "mobile", "national_id", "birth_date", "gender"] as const).find((name) => errors[name]);
  if (field) {
    document.getElementById(`${idPrefix}-${patientFieldIdSuffixes[field]}`)?.focus();
  }
}

/** مراجعِ موجود در پرونده تاریخ تولد یا جنس دارد و منشی هم مقدارِ دیگری تایپ کرده است؛ آن مقدار جای پرونده را نمی‌گیرد. */
function hasTypedValueNotSaved(typed: NewPatientInput, existing: Patient) {
  return (typed.birth_date.trim() !== "" && existing.birth_date !== null) || (typed.gender !== "" && existing.gender !== null);
}

/** جعبهٔ جست‌وجوی مشترکِ «تقویم هفتگی» و «درخواست‌ها»؛ ذره‌بین نشانهٔ کار جعبه است و × فقط وقتی متنی هست دیده می‌شود. */
function AppointmentSearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  function clear() {
    onChange("");
    // دکمهٔ × با خالی‌شدن متن ناپدید می‌شود؛ نشانگر به جعبه برمی‌گردد تا کاربر صفحه‌کلید گم نشود.
    inputRef.current?.focus();
  }

  return (
    <div role="search" className="relative mb-4">
      <label htmlFor="appointment-search" className="sr-only">جست‌وجو در همهٔ نوبت‌ها</label>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-slate-500">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={inputRef}
        id="appointment-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="جستجو: نام، شماره یا کد ملی"
        autoComplete="off"
        enterKeyHint="search"
        className="min-h-11 w-full rounded-xl border border-slate-300 bg-white ps-11 pe-11 text-base outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value ? (
        <button type="button" onClick={clear} aria-label="پاک کردن" className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

/** درخواستِ هنوز وصل‌نشده (در انتظار یا ردشده) در «درخواست‌ها» دیده می‌شود، بقیه در فهرست روزِ خودشان. */
function appointmentSearchHref(appointment: AppointmentWithPatient) {
  if (appointment.patient_id === null) {
    return `/panel/requests?appointment=${appointment.id}`;
  }
  return `/panel/today?date=${appointmentDateKey(appointment.starts_at)}&appointment=${appointment.id}`;
}

/** نتیجه‌ای که در همین صفحه باز می‌شود و فقط پارامترهای نشانی عوض می‌شوند، نه خودِ صفحه. */
function opensOnCurrentPage(appointment: AppointmentWithPatient, pathname: string) {
  return appointmentSearchHref(appointment).startsWith(`${pathname}?`);
}

/** `onSelect` فقط برای نتیجه‌ای صدا زده می‌شود که در همین صفحه باز می‌شود؛ جست‌وجو با آن بسته می‌شود تا کارتِ برجسته دیده شود. */
function AppointmentSearchResults({ results, onSelect }: { results: AppointmentWithPatient[]; onSelect?: () => void }) {
  const pathname = usePathname();

  if (results.length === 0) {
    return (
      <div role="status">
        <EmptyState title="مراجعی یا نوبتی با این مشخصات پیدا نشد." description="املای نام یا ارقام را بررسی کنید." />
      </div>
    );
  }

  return (
    <section aria-labelledby="search-results-heading">
      <div className="mb-3">
        <h2 id="search-results-heading" aria-live="polite" className="text-xl font-black text-slate-900">
          {results.length} نوبت پیدا شد
        </h2>
        <p className="mt-1 text-sm text-slate-600">جدیدترین نوبت اول. روی هر مورد بزنید تا در همان روز یا در «درخواست‌ها» باز شود.</p>
      </div>
      <ul className="space-y-3">
        {results.map((appointment) => (
          <li key={appointment.id}>
            <Link
              href={appointmentSearchHref(appointment)}
              onClick={opensOnCurrentPage(appointment, pathname) ? onSelect : undefined}
              className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition-colors hover:ring-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 sm:flex-row sm:items-center sm:justify-between sm:p-5"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900">{appointment.patient?.full_name ?? appointment.requester_name}</span>
                  <StatusBadge status={appointment.status} cancelReason={appointment.cancel_reason} />
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                    {sourceLabels[appointment.source]}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {formatPhone(appointment.patient?.mobile ?? appointment.requester_mobile)}
                </p>
              </div>
              <p className="text-sm font-medium text-slate-700">
                {formatJalaliShortDate(appointmentDateKey(appointment.starts_at))}، ساعت {formatAppointmentTime(appointment.starts_at)}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WeeklyAppointmentsView({ initialSnapshot }: { initialSnapshot: PanelSnapshot }) {
  const [snapshot] = useServerRows(initialSnapshot);
  const router = useRouter();
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedMobileDate, setSelectedMobileDate] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ dateKey: string; time: string } | null>(null);
  // نوبتی که منشی روی نامش زده (دیالوگ «لغو یا تغییر نام») و نوبتی که در حال تغییر نام است.
  const [actionAppointmentId, setActionAppointmentId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<AppointmentWithPatient | null>(null);
  const [notice, setNotice] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const isSearching = hasSearchQuery(searchQuery);
  const searchResults = useMemo(() => searchAllAppointments(snapshot, searchQuery), [snapshot, searchQuery]);
  const actionAppointment = actionAppointmentId
    ? snapshot.appointments.find((item) => item.id === actionAppointmentId && item.status === "confirmed")
    : undefined;

  const weekStart = addDays(getWeekStart(snapshot.today), weekOffset * 7);

  const weekDates = getWeekDates(weekStart);
  const workingDays = snapshot.workingDays;
  const workingDateKeys = weekDates.filter((dateKey) => workingDays.some((day) => day.weekday === getWeekday(dateKey)));
  const openWorkingDateKeys = workingDateKeys.filter((dateKey) => !findClosure(snapshot.closures, dateKey));
  const calendarAppointments = getCalendarAppointments(snapshot, weekStart);
  const slots = getCalendarSlotTimes(workingDays, calendarAppointments);
  // روز تعطیل و غیرکاری هم قابل انتخاب است، چون بیرون از ساعت کاری هم می‌شود در آن نوبت داد.
  const mobileDate = weekDates.find((dateKey) => dateKey === selectedMobileDate) ?? openWorkingDateKeys[0] ?? weekDates[0];
  const mobileDateOpen = openWorkingDateKeys.includes(mobileDate);
  const offDayLabel = (dateKey: string) => (findClosure(snapshot.closures, dateKey) ? "تعطیل" : "غیرکاری");
  // ساعت کاری هر روز فرق می‌کند (مطب‌ها)؛ خانه‌های بیرون از ساعت همان روز بسته‌اند، مگر نوبتی در آن باشد.
  const columns = weekDates.map((dateKey) => ({
    dateKey,
    open: openWorkingDateKeys.includes(dateKey),
    hours: getWorkingWindow(workingDays, dateKey),
  }));

  function moveWeek(amount: number) {
    setWeekOffset((currentOffset) => currentOffset + amount);
    setSelectedMobileDate(null);
  }

  function openAppointmentActions(appointment: AppointmentWithPatient) {
    setNotice("");
    setActionAppointmentId(appointment.id);
  }

  return (
    <PanelShell title="تقویم هفتگی" description="روزهای کاری مطب در بازه‌های ۱۵ دقیقه‌ای نمایش داده می‌شوند؛ روی بازهٔ باز برای ثبت نوبت دستی بزنید. برای نوبت در روز تعطیل یا غیرکاری، روی نام آن روز بزنید.">
      <AppointmentSearchBox value={searchQuery} onChange={setSearchQuery} />
      {isSearching ? <AppointmentSearchResults results={searchResults} /> : null}

      <section aria-labelledby="calendar-heading" hidden={isSearching}>
        <div className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div>
            <p className="text-base font-medium text-sky-800">هفتهٔ انتخاب‌شده</p>
            <h2 id="calendar-heading" className="mt-1 text-xl font-black text-slate-900">{formatJalaliWeek(weekStart)}</h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => moveWeek(-1)} className="min-h-11 rounded-xl border border-slate-300 px-4 text-base font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">هفتهٔ قبل</button>
            <button type="button" onClick={() => moveWeek(1)} className="min-h-11 rounded-xl bg-sky-700 px-4 text-base font-bold text-white hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">هفتهٔ بعد</button>
          </div>
        </div>

        <Notice message={notice} />
        <p className="mt-3 hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 md:flex">
          <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-white ring-1 ring-slate-300" /> خالی: قابل ثبت نوبت</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-sky-50 ring-1 ring-sky-200" /> نوبت ثبت‌شده</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-slate-200" /> تعطیل یا بیرون از ساعت کاری</span>
        </p>

        <div className="mt-4 grid gap-3 md:hidden">
          <label htmlFor="mobile-calendar-day" className="text-base font-bold text-slate-800">روز</label>
          <select id="mobile-calendar-day" value={mobileDate} onChange={(event) => setSelectedMobileDate(event.target.value)} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-base font-bold focus:outline-2 focus:outline-offset-2 focus:outline-sky-600">
            {weekDates.map((dateKey) => (
              <option key={dateKey} value={dateKey}>{formatJalaliShortDate(dateKey)}{openWorkingDateKeys.includes(dateKey) ? "" : ` (${offDayLabel(dateKey)})`}</option>
            ))}
          </select>
          {mobileDateOpen ? null : (
            <button type="button" onClick={() => setSelectedSlot({ dateKey: mobileDate, time: OFF_DAY_START_TIME })} className="min-h-11 rounded-xl border border-sky-700 bg-white px-4 text-base font-bold text-sky-800 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
              ثبت نوبت دستی در این روز ({offDayLabel(mobileDate)})
            </button>
          )}
          <ScheduleDay dateKey={mobileDate} hours={mobileDateOpen ? getWorkingWindow(workingDays, mobileDate) : null} slots={slots} appointments={calendarAppointments} selectedSlot={selectedSlot} onSelectSlot={setSelectedSlot} onSelectAppointment={openAppointmentActions} />
        </div>

        <div className="mt-4 hidden overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
          <div className="grid min-w-230" style={{ gridTemplateColumns: "5rem repeat(7, minmax(7.5rem, 1fr))" }}>
            <div className="flex items-center border-b border-l border-slate-200 bg-slate-50 p-3 text-base font-bold text-slate-500">زمان</div>
            {columns.map(({ dateKey, open }) => {
              const closure = findClosure(snapshot.closures, dateKey);
              const cellClass = "flex min-h-18 flex-col items-center justify-center gap-0.5 border-b border-l border-slate-200 p-2 text-center text-base font-bold leading-6";
              const dates = (
                <>
                  <span>{formatJalaliDayLabel(dateKey)}</span>
                  <span lang="en" dir="ltr" className="text-sm font-medium leading-5">{formatGregorianDayLabel(dateKey)}</span>
                  {dateKey === snapshot.today ? (
                    <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900">امروز</span>
                  ) : null}
                </>
              );

              if (!open) {
                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => setSelectedSlot({ dateKey, time: OFF_DAY_START_TIME })}
                    aria-label={`ثبت نوبت دستی در ${formatJalaliShortDate(dateKey)} (${offDayLabel(dateKey)})`}
                    className={`${cellClass} text-slate-500 transition-colors hover:bg-slate-100 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600 ${closure ? "bg-slate-200" : "bg-slate-50"}`}
                  >
                    {dates}
                    <span>{offDayLabel(dateKey)}</span>
                    <span className="text-sm font-medium text-sky-800">ثبت نوبت</span>
                  </button>
                );
              }

              const selected = dateKey === mobileDate;
              return (
                <button
                  key={dateKey}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedMobileDate(dateKey)}
                  className={`${cellClass} transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600 ${selected ? "bg-sky-700 text-white" : "bg-sky-50 text-sky-900 hover:bg-sky-100"}`}
                >
                  {dates}
                </button>
              );
            })}
            {slots.map((time) => (
              <CalendarRow key={time} time={time} columns={columns} appointments={calendarAppointments} selectedSlot={selectedSlot} onSelectSlot={setSelectedSlot} onSelectAppointment={openAppointmentActions} />
            ))}
          </div>
        </div>

        {openWorkingDateKeys.length > 0 ? null : (
          <EmptyState title="این هفته روز کاری ندارد" description="برای دیدن هفتهٔ دیگر از دکمه‌های بالا استفاده کنید. برای نوبت دستی در همین هفته، روی نام یک روز بزنید." />
        )}
      </section>

      {selectedSlot ? (
        <ManualAppointmentDialog
          slot={selectedSlot}
          snapshot={snapshot}
          onBooked={(message) => {
            setSelectedSlot(null);
            setNotice(message);
            router.refresh();
          }}
          onClose={() => setSelectedSlot(null)}
        />
      ) : null}
      {actionAppointment ? (
        <AppointmentActionDialog
          key={actionAppointment.id}
          appointment={actionAppointment}
          today={snapshot.today}
          onClose={() => setActionAppointmentId(null)}
          onCancelled={(message) => {
            setActionAppointmentId(null);
            setNotice(message);
            router.refresh();
          }}
          onRename={() => { setRenameTarget(actionAppointment); setActionAppointmentId(null); }}
        />
      ) : null}
      {renameTarget ? (
        <ManualAppointmentDialog
          key={renameTarget.id}
          slot={{ dateKey: appointmentDateKey(renameTarget.starts_at), time: appointmentLocalTime(renameTarget.starts_at) }}
          replaces={renameTarget}
          snapshot={snapshot}
          onBooked={(message) => {
            setRenameTarget(null);
            setNotice(message);
            router.refresh();
          }}
          onClose={() => setRenameTarget(null)}
        />
      ) : null}
    </PanelShell>
  );
}

type WorkingHours = ReturnType<typeof getWorkingWindow>;

/** خانهٔ `time` داخل ساعت کاری همان روز است؟ */
function isInsideHours(hours: WorkingHours, time: string) {
  const start = timeToMinutes(time);
  return hours !== null && start >= hours.start && start < hours.end;
}

function CalendarRow({
  time,
  columns,
  appointments,
  selectedSlot,
  onSelectSlot,
  onSelectAppointment,
}: {
  time: string;
  columns: { dateKey: string; open: boolean; hours: WorkingHours }[];
  appointments: AppointmentWithPatient[];
  selectedSlot: { dateKey: string; time: string } | null;
  onSelectSlot: (slot: { dateKey: string; time: string }) => void;
  onSelectAppointment: (appointment: AppointmentWithPatient) => void;
}) {
  return (
    <>
      <div className="border-b border-l border-slate-100 bg-slate-50 px-3 py-2 text-center text-base font-bold text-slate-500" dir="ltr">{time}</div>
      {columns.map(({ dateKey, open, hours }) => {
        const coverage = getSlotCoverage(appointments, dateKey, time);
        // روز بسته و بیرون از ساعت کاری همان روز خانهٔ باز نیست (نوبت دستی از پنجره ثبت می‌شود)؛ فقط اگر نوبتی در آن افتاده باشد دیده می‌شود.
        if (coverage.length === 0 && (!open || !isInsideHours(hours, time))) {
          return <div key={dateKey} aria-hidden="true" className="border-b border-l border-slate-100 bg-slate-100" />;
        }
        const selected = selectedSlot?.dateKey === dateKey && selectedSlot.time === time;
        return <CalendarSlot key={dateKey} dateKey={dateKey} time={time} coverage={coverage} selected={selected} onSelectSlot={onSelectSlot} onSelectAppointment={onSelectAppointment} />;
      })}
    </>
  );
}

function ScheduleDay({
  dateKey,
  hours,
  slots,
  appointments,
  selectedSlot,
  onSelectSlot,
  onSelectAppointment,
}: {
  dateKey: string;
  hours: WorkingHours;
  slots: string[];
  appointments: AppointmentWithPatient[];
  selectedSlot: { dateKey: string; time: string } | null;
  onSelectSlot: (slot: { dateKey: string; time: string }) => void;
  onSelectAppointment: (appointment: AppointmentWithPatient) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
      {slots.map((time) => {
        const coverage = getSlotCoverage(appointments, dateKey, time);
        // فهرست موبایل فقط خانه‌های ساعت کاری همان روز را نشان می‌دهد (و خانه‌ای که نوبت دارد).
        if (coverage.length === 0 && !isInsideHours(hours, time)) {
          return null;
        }
        return (
          <div key={time} className="flex min-h-14 items-stretch border-b border-slate-100 last:border-b-0">
            <span className="flex w-20 items-center justify-center bg-slate-50 text-base font-bold text-slate-500" dir="ltr">{time}</span>
            <CalendarSlot dateKey={dateKey} time={time} coverage={coverage} selected={selectedSlot?.dateKey === dateKey && selectedSlot.time === time} onSelectSlot={onSelectSlot} onSelectAppointment={onSelectAppointment} mobile />
          </div>
        );
      })}
    </div>
  );
}

function CalendarSlot({
  dateKey,
  time,
  coverage,
  selected,
  onSelectSlot,
  onSelectAppointment,
  mobile = false,
}: {
  dateKey: string;
  time: string;
  coverage: SlotCoverage<AppointmentWithPatient>[];
  selected: boolean;
  onSelectSlot: (slot: { dateKey: string; time: string }) => void;
  onSelectAppointment: (appointment: AppointmentWithPatient) => void;
  mobile?: boolean;
}) {
  // هیچ نوبتی از تقویم پنهان نمی‌شود: اگر چند نوبت یک ساعت را گرفته باشند، همه زیر هم دیده می‌شوند.
  // نوبت بلندتر از ۱۵ دقیقه در خانهٔ اول نام را نشان می‌دهد و در خانه‌های بعدی نشانهٔ «ادامه».
  // نامِ نوبتِ تأییدشده دکمه است (لغو یا تغییر نام)؛ نوبتِ حاضرشده یا انجام‌شده فقط نمایش داده می‌شود.
  if (coverage.length > 0) {
    return (
      <div className={`${mobile ? "flex-1" : "border-b border-l border-slate-100"} flex flex-col justify-center gap-1 bg-sky-50 p-1`}>
        {coverage.map(({ appointment, isFirstCell }) => {
          if (!isFirstCell) {
            return (
              <div key={appointment.id} className="w-full rounded-lg border border-dashed border-sky-300 px-2 py-1.5 text-center text-base font-medium text-sky-800">
                ادامهٔ نوبت<span className="sr-only"> {appointment.requester_name}</span>
              </div>
            );
          }
          if (appointment.status !== "confirmed") {
            return (
              <div key={appointment.id} className="w-full rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-center text-base font-bold text-sky-900">{appointment.requester_name}</div>
            );
          }
          return (
            <button
              key={appointment.id}
              type="button"
              onClick={() => onSelectAppointment(appointment)}
              aria-label={`گزینه‌های نوبت ${appointment.requester_name}`}
              className="min-h-11 w-full rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-center text-base font-bold text-sky-900 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
            >
              {appointment.requester_name}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <button type="button" onClick={() => onSelectSlot({ dateKey, time })} aria-label={`ثبت نوبت دستی در ${formatJalaliShortDate(dateKey)} ساعت ${time}`} className={`${mobile ? "flex-1" : "border-b border-l border-slate-100"} min-h-12 text-base group font-medium transition focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] ${selected ? "bg-sky-700 font-bold text-white focus-visible:outline-white" : "bg-white text-slate-400 hover:bg-sky-100 hover:text-sky-900 focus-visible:outline-sky-600"}`}>
      {mobile ? (
        "باز"
      ) : (
        <span className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">+ ثبت</span>
      )}
    </button>
  );
}

const actionButtonClass =
  "min-h-11 rounded-xl border px-4 text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";

/** منشی یا پزشک روی نام نوبتِ تأییدشده زده است: لغو (با یک مرحلهٔ تأیید) یا تغییر نام. */
function AppointmentActionDialog({
  appointment,
  today,
  onClose,
  onCancelled,
  onRename,
}: {
  appointment: AppointmentWithPatient;
  today: string;
  onClose: () => void;
  /** پس از لغوِ موفق؛ والد پنجره را می‌بندد و پیام می‌دهد. */
  onCancelled: (message: string) => void;
  onRename: () => void;
}) {
  const [step, setStep] = useState<"choose" | "confirm-cancel">("choose");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isLocked = isAppointmentStatusLocked(appointment, today);
  const lockedMessageId = "calendar-action-locked";

  async function cancelAppointment() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await changeAppointmentStatus(appointment.id, "cancelled");
      if (result.ok) {
        onCancelled(result.message);
        return;
      }
      setError(result.message);
    } catch {
      setError(DB_WRITE_FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
    setStep("choose");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-950/50 sm:items-center sm:justify-center sm:p-6" role="presentation">
      <section aria-modal="true" aria-labelledby="calendar-action-title" role="dialog" className="max-h-full w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-base font-medium text-emerald-800">نوبت تأییدشده</p>
            <h2 id="calendar-action-title" className="mt-1 break-words text-xl font-black text-slate-900">{appointment.requester_name}</h2>
            <p className="mt-1 text-base text-slate-600">{formatJalaliShortDate(appointmentDateKey(appointment.starts_at))} · ساعت {formatAppointmentTime(appointment.starts_at)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="بستن پنجره" className="min-h-11 min-w-11 rounded-xl border border-slate-200 text-lg font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">×</button>
        </div>

        {step === "choose" ? (
          <div className="mt-6 grid gap-3">
            <div role="group" aria-label={`گزینه‌های نوبت ${appointment.requester_name}`} aria-describedby={isLocked ? lockedMessageId : undefined} className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => { setError(""); setStep("confirm-cancel"); }}
                className={`${actionButtonClass} ${isLocked ? "cursor-not-allowed border-slate-300 bg-white text-slate-700 opacity-50" : "border-rose-300 bg-white text-rose-800 hover:bg-rose-50"}`}
              >
                لغو نوبت
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={onRename}
                className={`${actionButtonClass} ${isLocked ? "cursor-not-allowed border-slate-300 bg-white text-slate-700 opacity-50" : "border-sky-300 bg-white text-sky-800 hover:bg-sky-50"}`}
              >
                تغییر نام
              </button>
            </div>
            {isLocked ? <p id={lockedMessageId} className="text-sm leading-6 text-slate-600">{PAST_EDIT_LOCKED_MESSAGE}</p> : null}
            {error ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
          </div>
        ) : (
          <div className="mt-6 grid gap-4">
            <p className="text-base leading-7 text-slate-800">
              با لغو، این نوبت از تقویم برداشته می‌شود و ساعتش دوباره باز می‌شود. اگر مطمئن هستید «بله، لغو شود» را بزنید؛ اگر نه، به مرحلهٔ قبل بازگردید.
            </p>
            {error ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" autoFocus onClick={() => { setError(""); setStep("choose"); }} className={`${actionButtonClass} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
                بازگشت
              </button>
              <button type="button" onClick={() => void cancelAppointment()} className={`${actionButtonClass} border-rose-700 bg-rose-700 text-white hover:bg-rose-800`}>
                بله، لغو شود
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** مدتِ نوبتِ قدیمی برای پیش‌فرض تغییر نام؛ اگر از گزینه‌های ثبت دستی نباشد، اولین گزینه می‌ماند. */
function replacedDurationMinutes(appointment: AppointmentWithPatient): number {
  const range = appointmentRange(appointment);
  const minutes = (range.end - range.start) / 60_000;
  return (MANUAL_DURATION_OPTIONS as readonly number[]).includes(minutes) ? minutes : MANUAL_DURATION_OPTIONS[0];
}

function ManualAppointmentDialog({
  slot,
  snapshot,
  replaces,
  onBooked,
  onClose,
}: {
  slot: { dateKey: string; time: string };
  snapshot: AppointmentSnapshot;
  /** تغییر نام: نوبتِ قدیمی که فقط پس از ثبت این نوبت لغو می‌شود؛ با بستن پنجره دست‌نخورده می‌ماند. */
  replaces?: AppointmentWithPatient;
  /** پس از ثبتِ موفق؛ والد پنجره را می‌بندد، پیام را نشان می‌دهد و ردیف‌ها را تازه می‌کند. */
  onBooked: (message: string) => void;
  onClose: () => void;
}) {
  const [patient, setPatient] = useState<NewPatientInput>({ full_name: "", mobile: "", national_id: "", birth_date: "", gender: "" });
  // شمارهٔ تماس نوبت، جدا از شمارهٔ شخصی مراجع: اجباری و بدون بررسی تکراری‌بودن.
  const [contactMobile, setContactMobile] = useState("");
  const [contactError, setContactError] = useState("");
  const [contactHint, setContactHint] = useState("");
  // مراجعی که منشی از فهرست پیشنهادِ زیر فیلد نام برداشته؛ تا وقتی هست، نوبت برای خودِ همین مراجعِ موجود ثبت می‌شود.
  const [pickedPatientId, setPickedPatientId] = useState<string | null>(null);
  const replacesId = replaces?.id;
  const [durationMinutes, setDurationMinutes] = useState<number>(replaces ? replacedDurationMinutes(replaces) : MANUAL_DURATION_OPTIONS[0]);
  // ساعت شروع به‌طور پیش‌فرض همان خانه‌ای است که منشی روی آن زده است؛ اگر پر بود (یا روز تعطیل بود) اولین ساعت آزاد.
  const [time, setTime] = useState(() => pickInitialStartTime(getManualStartOptions(snapshot, slot.dateKey, durationMinutes, replacesId), slot.time));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<PatientFieldErrors>({});
  const [suggestion, setSuggestion] = useState<Exclude<ManualPatientCheck, { kind: "invalid" | "new" }> | null>(null);
  // نوبتی که بیرون از ساعت کاری (یا در روز تعطیل و غیرکاری) است و تا تأیید دوم ثبت نمی‌شود.
  const [confirmation, setConfirmation] = useState<{ choice: { patientId: string; extras?: PatientExtrasInput } | { patient: NewPatientInput }; warning: ManualSlotWarning } | null>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const startOptions = useMemo(
    () => getManualStartOptions(snapshot, slot.dateKey, durationMinutes, replacesId),
    [snapshot, slot.dateKey, durationMinutes, replacesId],
  );
  const inHoursOptions = startOptions.filter((option) => option.inWorkingHours);
  const outOfHoursOptions = startOptions.filter((option) => !option.inWorkingHours);

  useEffect(() => {
    if (confirmation) {
      confirmationRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [confirmation]);
  const nameSuggestions = useMemo(
    () => (pickedPatientId ? [] : suggestPatients(snapshot, patient.full_name)),
    [snapshot, patient.full_name, pickedPatientId],
  );
  const pickedPatient = useMemo(
    () => (pickedPatientId ? snapshot.patients.find((item) => item.id === pickedPatientId) ?? null : null),
    [snapshot, pickedPatientId],
  );
  // هر کدام از تاریخ تولد و جنس که در پروندهٔ مراجعِ انتخاب‌شده مقدار دارد فقط‌خواندنی است؛ اگر خالی باشد قابل انتخاب است.
  const genderLocked = pickedPatient !== null && pickedPatient.gender !== null;

  function changePatient(next: NewPatientInput, field: keyof NewPatientInput) {
    // نام، کد ملی یا شمارهٔ شخصی مراجع عوض شد: انتخابِ مراجع لغو می‌شود و قاعده‌های عادی (کد ملی یکتا) دوباره اجرا می‌شوند.
    // تاریخ تولد و جنس انتخاب را لغو نمی‌کنند: فقط وقتی قابل تایپ‌اند که پروندهٔ مراجع در آن فیلد خالی باشد.
    const hadPickedPatient = pickedPatientId !== null;
    const keepsSelection = hadPickedPatient && (field === "birth_date" || field === "gender");
    if (!keepsSelection) {
      setPickedPatientId(null);
    }
    setError("");
    setSuggestion(null);
    setConfirmation(null);
    if (hadPickedPatient && field === "full_name") {
      // نامِ دیگری نوشته می‌شود، یعنی مراجعِ دیگری است: مشخصاتی که از مراجع انتخاب‌شده پر شده بود نباید بماند.
      setPatient({ full_name: next.full_name, mobile: "", national_id: "", birth_date: "", gender: "" });
      setFieldErrors({});
      setContactMobile("");
      setContactError("");
      setContactHint("");
      return;
    }
    if (hadPickedPatient && !keepsSelection && pickedPatient) {
      // کد ملی یا شمارهٔ شخصی مراجع عوض شد: تاریخ تولد و جنسی که از پروندهٔ مراجعِ قبلی آمده بود مال او بود و نباید بماند.
      setPatient({
        ...next,
        birth_date: pickedPatient.birth_date !== null ? "" : next.birth_date,
        gender: pickedPatient.gender !== null ? "" : next.gender,
      });
      setFieldErrors((current) => ({ ...current, [field]: undefined }));
      return;
    }
    setPatient(next);
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function changeContactMobile(value: string) {
    // مراجع پیشنهادی و مراجعِ انتخاب‌شده سر جایشان می‌مانند؛ منشی فقط شمارهٔ تماس را ویرایش می‌کند.
    setContactMobile(value);
    setContactError("");
    setContactHint("");
    setError("");
    setConfirmation(null);
  }

  /** انتخاب از فهرست پیشنهادِ نام: همهٔ مشخصات مراجع و شمارهٔ تماسِ آخرین نوبتش پر می‌شود. */
  function pickSuggestedPatient(picked: Patient) {
    const contact = getSuggestedContactMobile(snapshot, picked);
    setPatient({
      full_name: picked.full_name,
      mobile: picked.mobile ?? "",
      national_id: picked.national_id,
      // تاریخ تولدِ ثبت‌شده از خودِ پرونده نشان داده می‌شود؛ این مقدار فقط برای تاریخی است که منشی خودش انتخاب می‌کند.
      birth_date: "",
      gender: picked.gender ?? "",
    });
    setPickedPatientId(picked.id);
    setContactMobile(contact);
    setContactHint(contact ? CONTACT_FROM_PATIENT_HINT : "");
    setContactError("");
    setFieldErrors({});
    setError("");
    setSuggestion(null);
    setConfirmation(null);
    document.getElementById("manual-contact-mobile")?.focus();
  }

  function showContactError(message: string) {
    setContactError(message);
    document.getElementById("manual-contact-mobile")?.focus();
  }

  /**
   * ثبت در پایگاه داده؛ بررسی‌های بالاتر فقط روی ردیف‌های خوانده‌شده است و سرور دوباره می‌سنجد.
   * در تغییر نام، نوبت قدیمی هم‌زمان لغو می‌شود (`renameAppointment`).
   * مراجع فقط با انتخاب منشی (`patientId`) وصل می‌شود؛ وگرنه با کد ملی پیدا یا ساخته می‌شود، هرگز با شماره.
   * نوبتِ بیرون از ساعت کاری، روز غیرکاری یا تعطیل تا تأیید دوم (`confirmed`) به سرور نمی‌رود.
   */
  async function book(choice: { patientId: string; extras?: PatientExtrasInput } | { patient: NewPatientInput }, confirmed = false) {
    if (busy) {
      return;
    }
    if (!confirmed) {
      const warning = getManualSlotWarning(snapshot, { dateKey: slot.dateKey, time, durationMinutes });
      if (warning) {
        setError("");
        setSuggestion(null);
        setConfirmation({ choice, warning });
        return;
      }
    }
    setConfirmation(null);
    setBusy(true);
    setError("");
    try {
      const input = { dateKey: slot.dateKey, time, durationMinutes, contactMobile, note, ...choice };
      const result = replaces ? await renameAppointment(replaces.id, input) : await bookManualAppointment(input);
      if (result.ok) {
        onBooked(result.message);
        return;
      }
      setError(result.message);
    } catch {
      setError(DB_WRITE_FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
  }

  function bookNewPatient() {
    const contact = validateRequesterMobile(contactMobile);
    if (!contact.ok) {
      showContactError(contact.message);
      return;
    }
    void book({ patient });
  }

  /** انتخاب مراجعِ موجود. شمارهٔ تماسِ خالی از شمارهٔ شخصی مراجع پر می‌شود، ولی ثبت نمی‌شود تا منشی بتواند ویرایشش کند. */
  function choosePatient(chosen: Patient) {
    if (contactMobile.trim() === "" && chosen.mobile) {
      setContactMobile(chosen.mobile);
      setContactError("");
      setContactHint(CONTACT_FROM_PATIENT_RETRY_HINT);
      document.getElementById("manual-contact-mobile")?.focus();
      return;
    }
    const contact = validateRequesterMobile(contactMobile);
    if (!contact.ok) {
      showContactError(contact.message);
      return;
    }
    // تاریخ تولد و جنسِ تایپ‌شده فقط برای مراجعِ هم‌کدملی فرستاده می‌شود. مراجعِ «مشابه» ممکن است آدم دیگری باشد
    // و نباید چیزی در پرونده‌اش نوشته شود.
    const isSameNationalId = suggestion?.kind === "same_national_id" && suggestion.patient.id === chosen.id;
    void book(
      isSameNationalId
        ? { patientId: chosen.id, extras: { birth_date: patient.birth_date, gender: patient.gender } }
        : { patientId: chosen.id },
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConfirmation(null);
    // زمان و مدت پیش از بررسی مراجع سنجیده می‌شود تا خطای زمان به مرحلهٔ «مراجع مشابه» نرسد.
    const slotCheck = checkManualSlot(snapshot, { dateKey: slot.dateKey, time, durationMinutes, ignoreAppointmentId: replacesId });
    const contact = validateRequesterMobile(contactMobile);
    if (pickedPatientId) {
      // مراجعِ موجود از فهرست انتخاب شده: نه مراجع تازه ساخته می‌شود، نه پنل «قبلاً ثبت شده» می‌آید،
      // نه شمارهٔ شخصی مراجع با مراجعِ دیگر سنجیده می‌شود.
      if (!slotCheck.ok) {
        setError(slotCheck.message);
        return;
      }
      if (!contact.ok) {
        showContactError(contact.message);
        return;
      }
      // فقط فیلدهای خالیِ پرونده سنجیده می‌شوند؛ مقدار ثبت‌شده در پرونده دوباره سنجیده نمی‌شود.
      const extrasErrors = getExistingPatientFieldErrors(snapshot, pickedPatientId, patient);
      if (Object.keys(extrasErrors).length > 0) {
        setFieldErrors(extrasErrors);
        focusFirstInvalidField(extrasErrors, "manual-patient");
        return;
      }
      void book({ patientId: pickedPatientId, extras: { birth_date: patient.birth_date, gender: patient.gender } });
      return;
    }
    const check = checkManualPatient(snapshot, patient);
    if (check.kind === "invalid") {
      setError(slotCheck.ok ? "" : slotCheck.message);
      setFieldErrors(check.errors);
      setContactError(contact.ok ? "" : contact.message);
      setSuggestion(null);
      focusFirstInvalidField(check.errors, "manual-patient");
      return;
    }
    if (!slotCheck.ok) {
      setError(slotCheck.message);
      setSuggestion(null);
      return;
    }
    if (check.kind === "new") {
      bookNewPatient();
      return;
    }
    // مراجع موجود است: شمارهٔ تماس هنگام انتخاب مراجع سنجیده می‌شود، چون ممکن است از پروندهٔ او پر شود.
    setError("");
    setSuggestion(check);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-slate-950/50 sm:items-center sm:justify-center sm:p-6" role="presentation">
      <section aria-modal="true" aria-labelledby="manual-appointment-title" role="dialog" className="max-h-full w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-base font-medium text-emerald-800">{replaces ? "تغییر نام نوبت" : "ثبت نوبت دستی"}</p>
            <h2 id="manual-appointment-title" className="mt-1 text-xl font-black text-slate-900">{formatJalaliShortDate(slot.dateKey)}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="بستن پنجره" className="min-h-11 min-w-11 rounded-xl border border-slate-200 text-lg font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">×</button>
        </div>
        {replaces ? (
          <p className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-base leading-7 text-sky-900">
            با ثبت این نوبت، نوبت قبلی «{replaces.requester_name}» لغو می‌شود. اگر پنجره را ببندید، نوبت قبلی همان‌طور می‌ماند.
          </p>
        ) : null}
        <form className="mt-6 grid gap-4" onSubmit={submit} noValidate>
          <PatientNameCombobox label="نام و نام خانوادگی" id="manual-patient-name" hint={pickedPatientId ? PICKED_PATIENT_HINT : NAME_SUGGESTION_HINT} value={patient.full_name} onChange={(value) => changePatient({ ...patient, full_name: value }, "full_name")} suggestions={nameSuggestions} onPick={pickSuggestedPatient} error={fieldErrors.full_name} autoFocus />
          <Field label="شمارهٔ شخصی مراجع (اختیاری؛ ۱۱ رقم، شروع با ۰۹)" id="manual-patient-mobile" value={patient.mobile} onChange={(value) => changePatient({ ...patient, mobile: value }, "mobile")} error={fieldErrors.mobile} inputMode="numeric" optional />
          <Field label="کد ملی (۱۰ رقم)" id="manual-patient-national-id" value={patient.national_id} onChange={(value) => changePatient({ ...patient, national_id: value }, "national_id")} error={fieldErrors.national_id} inputMode="numeric" />
          <BirthDateField id="manual-patient-birth-date" value={patient.birth_date} onChange={(value) => changePatient({ ...patient, birth_date: value }, "birth_date")} error={fieldErrors.birth_date} recordedDate={pickedPatient?.birth_date ?? null} />
          <GenderSelect id="manual-patient-gender" value={patient.gender} onChange={(value) => changePatient({ ...patient, gender: value }, "gender")} error={fieldErrors.gender} locked={genderLocked} />
          <div>
            <Field label="شمارهٔ تماس این نوبت (۱۱ رقم، شروع با ۰۹)" id="manual-contact-mobile" value={contactMobile} onChange={changeContactMobile} error={contactError} inputMode="numeric" />
            {contactHint ? <p role="status" className="mt-2 text-sm text-slate-600">{contactHint}</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="manual-appointment-time" className="block text-base font-bold text-slate-800">
              ساعت شروع
              <select id="manual-appointment-time" value={time} onChange={(event) => { setTime(event.target.value); setError(""); setConfirmation(null); }} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100">
                {inHoursOptions.map((option) => <option key={option.time} value={option.time} disabled={option.taken}>{option.taken ? `${option.time} (پر)` : option.time}</option>)}
                {outOfHoursOptions.length > 0 ? (
                  <optgroup label="خارج از ساعت کاری">
                    {outOfHoursOptions.map((option) => <option key={option.time} value={option.time} disabled={option.taken}>{option.taken ? `${option.time} (پر)` : option.time}</option>)}
                  </optgroup>
                ) : null}
              </select>
            </label>
            <label htmlFor="manual-appointment-duration" className="block text-base font-bold text-slate-800">
              مدت نوبت
              <select id="manual-appointment-duration" value={durationMinutes} onChange={(event) => { setDurationMinutes(Number(event.target.value)); setError(""); setConfirmation(null); }} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100">
                {MANUAL_DURATION_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{durationLabels[minutes]}</option>)}
              </select>
            </label>
          </div>
          <div>
            <label htmlFor="manual-appointment-note" className="block text-base font-bold text-slate-800">
              توضیح (اختیاری)
              <textarea id="manual-appointment-note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} aria-describedby="manual-appointment-note-hint" className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100" />
            </label>
            <p id="manual-appointment-note-hint" className="mt-1 text-sm text-slate-600">توضیح اداری، مثلاً هماهنگی یا همراه</p>
          </div>
          {error ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800">{error}</p> : null}
          {confirmation ? (
            <div ref={confirmationRef} role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-base text-amber-900">
              <p className="font-bold">{confirmation.warning.title}</p>
              <p className="mt-1">{confirmation.warning.message}</p>
              <p className="mt-1">می‌خواهید با این حال نوبت ثبت شود؟</p>
              <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setConfirmation(null)} className="min-h-11 rounded-xl border border-amber-400 bg-white px-4 text-base font-bold text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
                  تغییر زمان
                </button>
                <button type="button" disabled={busy} onClick={() => void book(confirmation.choice, true)} className="min-h-11 rounded-xl bg-amber-800 px-4 text-base font-bold text-white hover:bg-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:opacity-60">
                  بله، ثبت کن
                </button>
              </div>
            </div>
          ) : null}
          {suggestion?.kind === "same_national_id" ? (
            <div role="alert" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-base text-sky-900">
              <p className="font-bold">این مراجع قبلاً ثبت شده است.</p>
              <p className="mt-1">{suggestion.patient.full_name}{suggestion.patient.mobile ? <> · <span dir="ltr">{suggestion.patient.mobile}</span></> : null}</p>
              <p className="mt-1">می‌توانید نوبت را برای همین مراجع ثبت کنید، یا کد ملی را اصلاح کنید.</p>
              {hasTypedValueNotSaved(patient, suggestion.patient) ? (
                <p className="mt-1">تاریخ تولد یا جنسی که در پرونده ثبت شده است با مقدار واردشده عوض نمی‌شود.</p>
              ) : null}
              <button type="button" onClick={() => choosePatient(suggestion.patient)} className="mt-3 min-h-11 w-full rounded-xl bg-emerald-700 px-4 text-base font-bold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                ثبت نوبت برای همین مراجع
              </button>
            </div>
          ) : null}
          {suggestion?.kind === "similar" ? (
            <div role="alert" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-base text-sky-900">
              <p className="font-bold">مراجع مشابهی ثبت شده است.</p>
              <p className="mt-1">اگر یکی از این‌هاست، انتخابش کنید. در غیر این صورت «ثبت به‌عنوان مراجع جدید» را بزنید.</p>
              <ul className="mt-3 grid gap-2">
                {suggestion.candidates.slice(0, 5).map((candidate) => (
                  <li key={candidate.id}>
                    <button type="button" onClick={() => choosePatient(candidate)} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-right text-base font-bold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                      {candidate.full_name}{candidate.mobile ? <> · <span dir="ltr">{candidate.mobile}</span></> : null}
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={bookNewPatient} className="mt-3 min-h-11 w-full rounded-xl border border-emerald-700 bg-white px-4 text-base font-bold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                ثبت به‌عنوان مراجع جدید
              </button>
            </div>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-base font-bold text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">انصراف</button>
            <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-emerald-700 px-4 text-base font-bold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-60">{busy ? "در حال ثبت…" : "ثبت نوبت"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
