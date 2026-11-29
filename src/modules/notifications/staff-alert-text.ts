import { formatJalaliDateTime } from "@/lib/format";
import { formatPhone } from "@/modules/site/format";

/**
 * متن اعلان نوبت تازه برای پزشک/منشی — خالص و آزمون‌پذیر.
 * شماره با formatPhone می‌آید تا در پیام راست‌چین و ایمیل هم ترتیب گروه‌ها برنگردد.
 */

export type StaffAlertInput = {
  patientName: string;
  mobile: string;
  startsAt: string;
  clinicName: string | null;
  /** نشانی پنل نوبت‌ها که پزشک با یک کلیک تأیید می‌کند */
  panelUrl: string;
};

export function buildStaffAlertText(input: StaffAlertInput): string {
  const lines = [
    "نوبت تازه از سایت",
    "",
    `مراجع: ${input.patientName}`,
    `موبایل: ${formatPhone(input.mobile)}`,
    `زمان: ${formatJalaliDateTime(input.startsAt)}`,
  ];
  if (input.clinicName) lines.push(`مطب: ${input.clinicName}`);
  lines.push("", "در پنل نوبت‌ها ببینید و تأییدش کنید:", input.panelUrl);
  return lines.join("\n");
}

export function buildStaffAlertSubject(input: StaffAlertInput): string {
  return `نوبت تازه از سایت — ${input.patientName}`;
}
