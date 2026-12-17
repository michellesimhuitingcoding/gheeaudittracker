import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { TIMESHEET_ROLES } from "@/lib/timesheet/permissions";
import { shiftDate } from "@/lib/timesheet/week";

export const REMINDER_DAYS = 5;

// Partners only log overtime, so no day is expected from them.
export const expectsDailyTimesheet = (role: Role): boolean => role !== "PARTNER" && TIMESHEET_ROLES.includes(role);

// The last few working days up to today, newest first, that have nothing logged. Weekends, public holidays,
// days away and days before the account existed are not working days for this person. Dates are YYYY-MM-DD.
export function missingDays(today: string, off: ReadonlySet<string>, logged: ReadonlySet<string>, since: string): string[] {
  const missing: string[] = [];
  let seen = 0;
  for (let date = today; seen < REMINDER_DAYS && date >= since; date = shiftDate(date, -1)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6 || off.has(date)) continue;
    seen += 1;
    if (!logged.has(date)) missing.push(date);
  }
  return missing;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

export async function missingTimesheetDays(viewer: { id: string; role: Role }, now = new Date()): Promise<string[]> {
  if (!expectsDailyTimesheet(viewer.role)) return [];
  const today = todayInMyt(now);
  // Far enough back to hold five working days across a long holiday.
  const from = new Date(`${shiftDate(today, -30)}T00:00:00Z`);
  const [staff, holidays, entries] = await Promise.all([
    db.staff.findUniqueOrThrow({ where: { id: viewer.id }, select: { createdAt: true, unavailableFrom: true, unavailableTo: true } }),
    db.publicHoliday.findMany({ where: { date: { gte: from } }, select: { date: true } }),
    db.timesheetEntry.findMany({ where: { staffId: viewer.id, date: { gte: from } }, select: { date: true } }),
  ]);
  const off = new Set(holidays.map((row) => iso(row.date)));
  if (staff.unavailableFrom && staff.unavailableTo) {
    for (let date = iso(staff.unavailableFrom); date <= iso(staff.unavailableTo); date = shiftDate(date, 1)) off.add(date);
  }
  return missingDays(today, off, new Set(entries.map((row) => iso(row.date))), todayInMyt(staff.createdAt));
}
