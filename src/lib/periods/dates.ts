import type { PeriodSource } from "@/generated/prisma/enums";
import { periodEndFor } from "@/lib/tax/forms";

export type PeriodRef = { endsOn: Date; basis: "RECORDED" | "CREATED" | "DERIVED" | "CONFIRMED" };

// The year end of an audit job. Once the job is linked to its financial period, that period's date is used, so
// a later change of the company's year end cannot move it. A job not yet linked falls back to its year and
// today's year end, and is reported as uncertain.
export function auditPeriodEnd(
  job: { year: number; period?: PeriodRef | null },
  client: { fyeDay: number; fyeMonth: number },
): { endsOn: string; uncertain: boolean } {
  if (job.period) return { endsOn: job.period.endsOn.toISOString().slice(0, 10), uncertain: job.period.basis === "DERIVED" };
  return { endsOn: periodEndFor("FORM_C", job.year, client), uncertain: true };
}

export const BASIS_LABELS: Record<PeriodRef["basis"], string> = {
  RECORDED: "Recorded from a tax job",
  CREATED: "Set when the job was opened",
  DERIVED: "Worked out from the year, please confirm",
  CONFIRMED: "Confirmed by a Manager",
};

// A 12-month rule check: the months between two consecutive period ends (null when unknown).
export function monthsBetween(previous: string | null, end: string): number | null {
  if (!previous) return null;
  const [py, pm] = previous.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  return (ey - py) * 12 + (em - pm);
}

export const PERIOD_SOURCES: PeriodSource[] = ["SIGNED_FINANCIAL_STATEMENTS", "SSM_RECORD", "TAX_RETURN", "ENGAGEMENT_LETTER", "CLIENT_CONFIRMATION", "OTHER"];
export const PERIOD_SOURCE_LABELS: Record<PeriodSource, string> = {
  SIGNED_FINANCIAL_STATEMENTS: "Signed financial statements",
  SSM_RECORD: "SSM record",
  TAX_RETURN: "Tax return or computation",
  ENGAGEMENT_LETTER: "Engagement letter",
  CLIENT_CONFIRMATION: "Client's written confirmation",
  OTHER: "Other (explain below)",
};

// Which financial period a calendar-year return (Form E, EA, BE, M, CP58) is reported and billed with. A return of a
// calendar year has its own identity: the calendar year. It sits with the company's financial period when exactly one
// period ends in that year (the usual case). When two or more do (after a change of year end) or none does, it is
// reported and billed on its own as "CY-<year>", so it is never charged twice or with the wrong period.
export const calendarYearKey = (year: number) => `CY-${year}`;
export const isCalendarYearKey = (key: string) => /^CY-\d{4}$/.test(key);
export function calendarYearOwner(year: number, periodEnds: readonly string[]): string {
  const inYear = periodEnds.filter((end) => Number(end.slice(0, 4)) === year);
  return inYear.length === 1 ? inYear[0] : calendarYearKey(year);
}
