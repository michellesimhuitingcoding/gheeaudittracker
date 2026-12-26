import type { AuditStage, Role } from "@/generated/prisma/enums";
import { isManagerOf } from "@/lib/clients/manager-of";
import { STUCK_AFTER_DAYS } from "@/lib/jobs/board";
import { MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";
import { GROUPS } from "@/lib/staff-directory/directory";

// Everyone who handles audit jobs may open the workload page. It lists who has
// which jobs and how far along they are; notes, hours, TINs and payment stay
// on each client's own page.
export const WORKLOAD_ROLES: readonly Role[] = [
  ...OPERATIONAL_ROLES,
  ...MANAGER_ROLES,
  "PARTNER",
  "ADMIN",
  "MASTER_ADMIN",
  "AUDIT_ADMIN_ASSISTANT",
];

export const canViewWorkload = (role: Role) => WORKLOAD_ROLES.includes(role);

// Staff who are listed even with no jobs: the people who work on or manage jobs. Partners sign off
// firm-wide, so they have no row of their own.
const LISTED_ROLES: readonly Role[] = [...OPERATIONAL_ROLES, ...MANAGER_ROLES];

export type WorkloadStaff = { id: string; name: string; role: Role };

export type WorkloadJob = {
  id: string;
  clientId: string;
  clientName: string;
  year: number;
  // The job's name for a screen when the year alone is not exact (two periods in one calendar year).
  fy?: string;
  stage: AuditStage | null;
  // For an audit at Pre-audit: where the Pre-Audit is and who acts next.
  preAuditText?: string;
  daysInStage: number;
  ownerId: string | null;
  managerId: string | null;
  // Joint Managers handle the company too. Each sees it in their own list; firm totals count it once.
  jointManagerIds?: string[];
  partnerId: string | null;
  seniorId: string | null;
  assignedStaffIds: string[];
  // A tax job carries its own name and stage; an audit job leaves these out.
  tax?: { name: string; stage: string };
  managerName?: string | null;
  // Who allocated each person on this client, by the person's id.
  allocatedBy?: Record<string, string>;
};

// The jobs a person handles: Juniors and Seniors those they are assigned to,
// Managers those they manage, Partners those of their clients.
export function jobsHandledBy<T extends WorkloadJob>(person: WorkloadStaff, jobs: readonly T[]): T[] {
  const handles = (job: T) => {
    if (person.role === "PARTNER") return job.partnerId === person.id;
    if (MANAGER_ROLES.includes(person.role)) return isManagerOf(person.id, job);
    return job.seniorId === person.id || job.assignedStaffIds.includes(person.id);
  };
  return jobs.filter(handles).sort(byStalest);
}

const byStalest = (a: WorkloadJob, b: WorkloadJob) =>
  b.daysInStage - a.daysInStage || a.clientName.localeCompare(b.clientName, "en", { sensitivity: "base" });

// Jobs nobody works on yet: no PIC and no assigned staff.
export function unassignedJobs<T extends WorkloadJob>(jobs: readonly T[]): T[] {
  return jobs.filter((job) => !job.seniorId && job.assignedStaffIds.length === 0).sort(byStalest);
}

export function buildWorkload<T extends WorkloadJob>(staff: readonly WorkloadStaff[], jobs: readonly T[]) {
  const groups = GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    members: staff
      .filter((person) => group.roles.includes(person.role) && LISTED_ROLES.includes(person.role))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
      .map((person) => ({ person, jobs: jobsHandledBy(person, jobs) })),
  })).filter((group) => group.members.length > 0);
  return {
    groups,
    unassigned: unassignedJobs(jobs),
    totals: {
      open: jobs.length,
      stuck: jobs.filter((job) => job.daysInStage > STUCK_AFTER_DAYS).length,
    },
  };
}
