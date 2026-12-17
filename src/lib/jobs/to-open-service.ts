import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { jobsToOpen } from "@/lib/jobs/to-open";
import { isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";

// Only a company's Manager opens its jobs.
export const canUseOpenJobs = (role: Role): boolean => isManagerRole(role);

// The Manager's companies that still have work: not removed, not changed auditor, not closing.
export async function companiesToOpenFor(managerId: string) {
  return db.client.findMany({
    where: { managerId, removedAt: null, status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      entityType: true,
      services: true,
      fyeDay: true,
      fyeMonth: true,
      auditJobs: { select: { year: true } },
      taxJobs: { select: { form: true, periodEnd: true } },
    },
  });
}

export async function toOpenFor(managerId: string) {
  const [companies, settings] = await Promise.all([companiesToOpenFor(managerId), getSettings()]);
  return { companies, rows: jobsToOpen(companies, todayInMyt(), settings) };
}
