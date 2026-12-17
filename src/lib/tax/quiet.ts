import type { TaxStage } from "@/generated/prisma/enums";
import { daysUntil } from "@/lib/tax/forms";

// A tax job with nobody working on it. These are the starting values; the Settings page can change them.
export const TAX_QUIET_DAYS = 14; // no activity for this long, once the due date is near
export const TAX_QUIET_WINDOW_DAYS = 60; // "near" means due within this many days (or already overdue)
export const TAX_QUIET_MANAGER_EXTRA_DAYS = 7; // the Manager hears this much later than the person in charge

// Stages where our own people are the ones who should be moving the job. Docs In and Client OK
// wait on the client, so a quiet job there is not chased.
const OUR_STAGES: readonly TaxStage[] = ["PREPARING", "MANAGER_REVIEW", "PARTNER_REVIEW", "FINALISATION"];

// Days without activity (YYYY-MM-DD dates), or null when the job is not quiet enough to flag.
export function taxQuietDays(
  job: { stage: TaxStage; dueDate: string | null },
  lastActivity: string,
  today: string,
  quietDays = TAX_QUIET_DAYS,
): number | null {
  if (!OUR_STAGES.includes(job.stage) || !job.dueDate) return null;
  if (daysUntil(job.dueDate, today) > TAX_QUIET_WINDOW_DAYS) return null;
  const days = daysUntil(today, lastActivity);
  return quietDays && days >= quietDays ? days : null;
}
