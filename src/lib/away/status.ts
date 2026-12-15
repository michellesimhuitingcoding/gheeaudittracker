import { isoDate, todayDate } from "@/lib/deadlines";

export type AwayDates = {
  unavailableFrom: Date | null;
  unavailableTo: Date | null;
  unavailableReason: string | null;
};

export type Availability = {
  // Away today (Malaysia time).
  away: boolean;
  // "20 Dec – 24 Dec · Annual leave", for current or coming time away.
  period: string | null;
};

const dayMonth = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" });

// Both dates are inclusive. Time away that has ended is ignored.
export function availability(dates: AwayDates, now = new Date()): Availability {
  const { unavailableFrom: from, unavailableTo: to, unavailableReason: reason } = dates;
  const today = isoDate(todayDate(now));
  if (!from || !to || isoDate(to) < today) return { away: false, period: null };
  const range = `${dayMonth.format(from)} – ${dayMonth.format(to)}`;
  return { away: isoDate(from) <= today, period: reason ? `${range} · ${reason}` : range };
}
