import { fyeDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";

const iso = (date: Date) => date.toISOString().slice(0, 10);

// The financial period most recently ended (or the year end in the job's year), as ISO dates, for pre-filling a form.
export function defaultPeriod(fyeDay: number, fyeMonth: number, year?: number): { start: string; end: string } {
  const today = todayInMyt();
  let endYear = year ?? Number(today.slice(0, 4));
  if (year === undefined && iso(fyeDate(fyeDay, fyeMonth, endYear)) > today) endYear -= 1;
  const end = iso(fyeDate(fyeDay, fyeMonth, endYear));
  const previous = fyeDate(fyeDay, fyeMonth, endYear - 1);
  return { start: iso(new Date(previous.getTime() + 86_400_000)), end };
}

// The first day of a twelve-month period ending on `end`. Only a form default: where the period's start is on record, that is used instead.
export function twelveMonthsTo(end: string): string {
  const [year, month, day] = end.split("-").map(Number);
  const lastYearEnd = new Date(Date.UTC(year - 1, month - 1, Math.min(day, new Date(Date.UTC(year - 1, month, 0)).getUTCDate())));
  return iso(new Date(lastYearEnd.getTime() + 86_400_000));
}
