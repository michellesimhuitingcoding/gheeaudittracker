import type { JobTimecost } from "@/lib/timecost/timecost";

// Deadlines falling within this many days of today count as due soon.
export const DUE_SOON_DAYS = 7;

export type Deadline = { date: Date; kind: "FORM_C" | "PRE_AUDIT"; label: string; href: string; next?: string; backlog?: boolean };

const DAY_MS = 86_400_000;

// Splits deadlines into overdue (before today) and due soon (today to today + 7
// days), each earliest first. Anything later is dropped.
export function splitDeadlines(
  deadlines: readonly Deadline[],
  today: Date,
): { overdue: Deadline[]; dueSoon: Deadline[] } {
  const horizon = new Date(today.getTime() + DUE_SOON_DAYS * DAY_MS);
  const sorted = [...deadlines].sort((a, b) => a.date.getTime() - b.date.getTime() || a.label.localeCompare(b.label));
  return {
    overdue: sorted.filter((deadline) => deadline.date < today),
    dueSoon: sorted.filter((deadline) => deadline.date >= today && deadline.date <= horizon),
  };
}

export function isOverBudget(timecost: JobTimecost): boolean {
  return (timecost.hoursVariance ?? 0) > 0 || (timecost.costVariance ?? 0) > 0;
}
