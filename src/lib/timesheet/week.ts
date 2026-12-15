// Weeks run Monday to Saturday for the weekly grid; a Sunday column appears only
// when something was logged on a Sunday. All dates are YYYY-MM-DD strings (MYT).

export function shiftDate(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

// The Monday on or before `date`.
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDate(date, -((day + 6) % 7));
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function weekDays(
  start: string,
  withSunday: boolean,
): { date: string; name: string }[] {
  const count = withSunday ? 7 : 6;
  return DAY_NAMES.slice(0, count).map((name, index) => ({
    date: shiftDate(start, index),
    name,
  }));
}

// Hours add up in hundredths so decimals never drift.
export const addHours = (a: number, b: number) =>
  Math.round(a * 100 + b * 100) / 100;

export const HOUR_PILLS = [
  0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5,
] as const;

export const NOTE_PRESETS = [
  "Fieldwork",
  "Working papers",
  "Review",
  "Client call",
  "Planning",
  "Report drafting",
] as const;
