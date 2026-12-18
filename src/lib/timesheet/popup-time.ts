import { todayInMyt } from "@/lib/format";

// The pop-up asking for today's timesheet comes from 4.30pm Malaysia time.
export const TIMESHEET_POPUP_HOUR = 16;
export const TIMESHEET_POPUP_MINUTE = 30;

// Minutes since midnight in Malaysia (UTC+8, no daylight saving).
export function minutesInMyt(now: Date): number {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

// True from 4.30pm on a working day when nothing is logged for today. `missing` is the list from
// missingTimesheetDays, which already leaves out weekends, public holidays and days away.
export function timesheetPopupDue(now: Date, missing: readonly string[]): boolean {
  return minutesInMyt(now) >= TIMESHEET_POPUP_HOUR * 60 + TIMESHEET_POPUP_MINUTE && missing[0] === todayInMyt(now);
}
