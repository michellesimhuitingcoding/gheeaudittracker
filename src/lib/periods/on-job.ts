import type { Prisma } from "@/generated/prisma/client";
import { unfinishedPeriodWhere } from "@/lib/periods/team";
import { applyServiceTeamToJob } from "@/lib/teams/service-team";

// Who may act on one job, as opposed to who may see the company.
//
// A company's assisting staff rows are of two kinds:
//  - the standing team (retainedForPeriodId null): may act on every job of the company, as before;
//  - people kept on because an older unfinished period still names them (retainedForPeriodId set). That row lets them see the
//    company. It is one row per person, however many older periods they still have.
// A kept person may act on a job only when the newest team recorded for THAT job's period names them (as person in charge or
// assisting). So someone with FY2024 and FY2025 unfinished keeps both, and gains nothing on FY2026. A job with no period
// (calendar-year tax forms, CP204B) is the standing team's only.
export type AssignmentRow = { staffId: string; retainedForPeriodId?: string | null };

// `namedForPeriod` is everyone the job's period team names; null when the job has no period or no team record.
export function rowsOnJob<T extends AssignmentRow>(rows: readonly T[], namedForPeriod: ReadonlySet<string> | null): T[] {
  return rows.filter((row) => !row.retainedForPeriodId || (namedForPeriod?.has(row.staffId) ?? false));
}

export function staffOnJob(rows: readonly AssignmentRow[], namedForPeriod: ReadonlySet<string> | null): string[] {
  return rowsOnJob(rows, namedForPeriod).map((row) => row.staffId);
}

// The people the newest team record of a period names.
export async function namedForPeriod(tx: Prisma.TransactionClient, periodId: string | null | undefined): Promise<Set<string> | null> {
  if (!periodId) return null;
  // A finished period gives nothing: access to it ends when its work is done, even if another older period keeps the person on.
  if (!(await tx.financialPeriod.count({ where: { id: periodId, ...unfinishedPeriodWhere } }))) return null;
  const team = await tx.periodTeam.findFirst({ where: { periodId }, orderBy: { recordedAt: "desc" }, select: { seniorId: true, assignedStaffIds: true } });
  if (!team) return null;
  return new Set([...(team.seniorId ? [team.seniorId] : []), ...team.assignedStaffIds]);
}

// Narrows a loaded job's company team to the people who may act on this job. Call it straight after loading the job, before
// any permission check, so every existing check (Manager, person in charge, assigned staff) then reads per job.
export async function scopeJob<J extends { periodId: string | null; client: { assignedStaff: AssignmentRow[] } }>(tx: Prisma.TransactionClient, job: J): Promise<J> {
  const named = job.client.assignedStaff.some((row) => row.retainedForPeriodId) ? await namedForPeriod(tx, job.periodId) : null;
  (job.client as { assignedStaff: AssignmentRow[] }).assignedStaff = rowsOnJob(job.client.assignedStaff, named);
  // Optional separate Audit or Tax team: a tax job (it carries a form) reads the Tax team, any other job the Audit team.
  await applyServiceTeamToJob(tx, job as never, "form" in job ? "TAX" : "AUDIT");
  return job;
}
