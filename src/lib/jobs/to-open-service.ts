import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { jobsToOpen } from "@/lib/jobs/to-open";
import { isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";

// Only a company's Manager opens its jobs. The Master Admin reads the whole firm's list and opens nothing.
export const canOpenJobs = (role: Role): boolean => isManagerRole(role);
// Open jobs is for Managers only (Assistant Manager, Manager and Senior Manager).
export const canUseOpenJobs = (role: Role): boolean => canOpenJobs(role);

// The Manager's companies (every company, for the Master Admin) that still have work: not removed, not changed auditor, not closing.
export async function companiesToOpenFor(viewer: { id: string; role: Role }) {
  return db.client.findMany({
    where: { ...(viewer.role === "MASTER_ADMIN" ? {} : { managerId: viewer.id }), removedAt: null, status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      entityType: true,
      services: true,
      fyeDay: true,
      fyeMonth: true,
      seniorId: true,
      auditJobs: { select: { year: true, needsStockCount: true, needsCashCount: true, needsPpeSighting: true } },
      taxJobs: { select: { form: true, periodEnd: true } },
    },
  });
}

export async function toOpenFor(viewer: { id: string; role: Role }) {
  const [companies, settings] = await Promise.all([companiesToOpenFor(viewer), getSettings()]);
  return { companies, rows: jobsToOpen(companies, todayInMyt(), settings) };
}
