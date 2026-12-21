import { db } from "@/lib/db";
import { managedBy } from "@/lib/clients/manager-of";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";

export type MonthEndRow = {
  jobId: string;
  clientId: string;
  client: string;
  year: number;
  // "FY 2026", with the year end when the company has two audits in that year.
  fy: string;
  hours: number;
  budgetHours: number | null;
  unratedHours: number;
  status: "no-budget" | "over" | "near" | "ok";
};

export const NEAR_BUDGET = 0.9;

// "x of y hours", with a status the Manager can scan at month end.
export function monthEndStatus(hours: number, budgetHours: number | null): MonthEndRow["status"] {
  if (budgetHours === null || budgetHours <= 0) return "no-budget";
  if (hours > budgetHours) return "over";
  return hours >= budgetHours * NEAR_BUDGET ? "near" : "ok";
}

const ORDER: Record<MonthEndRow["status"], number> = { over: 0, "no-budget": 1, near: 2, ok: 3 };

// Open audit jobs of the viewer's companies, worst first.
export async function monthEndFor(viewerId: string): Promise<MonthEndRow[]> {
  const jobs = await db.auditJob.findMany({
    where: { archivedAt: null, stage: { not: null }, client: { removedAt: null, OR: [managedBy(viewerId), { partnerId: viewerId }] } },
    select: {
      id: true,
      year: true,
      period: { select: { endsOn: true } },
      budgetHours: true,
      client: { select: { id: true, name: true } },
      timesheetEntries: { where: { category: { in: BILLABLE_CATEGORIES.slice() } }, select: { hours: true, staff: { select: { hourlyRate: true } } } },
    },
  });
  const ambiguous = await ambiguousYears();
  const rows = jobs.map((job): MonthEndRow => {
    const hours = job.timesheetEntries.reduce((sum, entry) => sum + Number(entry.hours), 0);
    const unratedHours = job.timesheetEntries.filter((entry) => entry.staff.hourlyRate === null).reduce((sum, entry) => sum + Number(entry.hours), 0);
    const budgetHours = job.budgetHours === null ? null : Number(job.budgetHours);
    return { jobId: job.id, clientId: job.client.id, client: job.client.name, year: job.year, fy: fyLabel({ clientId: job.client.id, year: job.year, period: job.period }, ambiguous), hours, budgetHours, unratedHours, status: monthEndStatus(hours, budgetHours) };
  });
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.client.localeCompare(b.client));
}
