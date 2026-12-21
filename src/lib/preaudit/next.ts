import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import type { PreAuditWait } from "@/lib/monitor/monitor";
import { submittersOf } from "@/lib/preaudit/permissions";

// For lists (Home, Monitor, Workload): the Pre-Audit state and the people who act on it, read from the job's own period team,
// not the company's latest team. One query for the team records and one for the roles, however many jobs.
type JobRef = {
  id: string;
  periodId: string | null;
  client: { seniorId: string | null; assignedStaff: { staffId: string; retainedForPeriodId?: string | null }[] };
  preAudit: { state: PreAuditWait["state"]; currentNumber: number; delegatedToId: string | null; delegatedVersion: number | null } | null;
};

export async function preAuditWaitFor(jobs: JobRef[]): Promise<Map<string, PreAuditWait>> {
  const withRecord = jobs.filter((job) => job.preAudit);
  const periodIds = [...new Set(withRecord.map((job) => job.periodId).filter((id): id is string => !!id))];
  const teams = periodIds.length > 0 ? await db.periodTeam.findMany({ where: { periodId: { in: periodIds } }, orderBy: { recordedAt: "desc" } }) : [];
  const newest = new Map<string, (typeof teams)[number]>();
  for (const team of teams) if (!newest.has(team.periodId)) newest.set(team.periodId, team);
  const ids = new Set<string>();
  const teamOf = (job: JobRef) => {
    const record = job.periodId ? newest.get(job.periodId) : undefined;
    const seniorId = record ? record.seniorId : job.client.seniorId;
    const assistantIds = (record ? record.assignedStaffIds : job.client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId)).filter((id) => id !== seniorId);
    for (const id of assistantIds) ids.add(id);
    return { seniorId, assistantIds };
  };
  const teamsByJob = new Map(withRecord.map((job) => [job.id, teamOf(job)]));
  const roles = new Map((await db.staff.findMany({ where: { id: { in: [...ids] } }, select: { id: true, role: true } })).map((row) => [row.id, row.role as Role]));
  const out = new Map<string, PreAuditWait>();
  for (const job of withRecord) {
    const team = teamsByJob.get(job.id)!;
    const { submitterIds } = submittersOf({ seniorId: team.seniorId, assignedStaff: team.assistantIds.map((id) => ({ id, role: roles.get(id) ?? "JUNIOR_1" })) });
    const preparerIds = [...new Set([...(team.seniorId ? [team.seniorId] : []), ...team.assistantIds])];
    out.set(job.id, { ...job.preAudit!, submitterIds, preparerIds });
  }
  return out;
}

// One short line for lists: where the Pre-Audit is and who acts next.
export function preAuditStatusText(wait: PreAuditWait | null | undefined, nameOf: (id: string) => string = () => "the named Manager"): string {
  if (!wait) return "Pre-Audit not started";
  if (wait.state === "DRAFT") return wait.currentNumber > 1 ? "Pre-Audit returned to the preparer" : "Pre-Audit being prepared";
  if (wait.state === "SUBMITTED") return "Pre-Audit waiting for Manager review";
  if (wait.state === "SENT_TO_PARTNER") return wait.delegatedToId && wait.delegatedVersion === wait.currentNumber ? `Pre-Audit waiting for ${nameOf(wait.delegatedToId)} (named by the Partner)` : "Pre-Audit waiting for the Partner";
  return "Pre-Audit approved";
}
