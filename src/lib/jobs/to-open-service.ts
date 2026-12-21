import type { Role } from "@/generated/prisma/enums";
import { JOINT_NAMED, managedBy } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { jobsToOpen } from "@/lib/jobs/to-open";
import { isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";

// Only a company's Manager opens its jobs. The Master Admin reads the whole firm's list and opens nothing.
export const canOpenJobs = (role: Role): boolean => isManagerRole(role);
// Open jobs is for the three Manager grades. The Master Admin reads every Manager's list but cannot open a job.
// Partners read the whole firm's list too (firm-wide monitoring), with no right to open or allocate.
export const canUseOpenJobs = (role: Role): boolean => canOpenJobs(role) || role === "MASTER_ADMIN" || role === "PARTNER";

// The Manager's companies (every company, for the Master Admin) that still have work: not removed, not changed auditor, not closing.
export async function companiesToOpenFor(viewer: { id: string; role: Role }) {
  return db.client.findMany({
    where: { ...(viewer.role === "MASTER_ADMIN" || viewer.role === "PARTNER" ? {} : managedBy(viewer.id)), removedAt: null, status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      entityType: true,
      services: true,
      fyeDay: true,
      fyeMonth: true,
      seniorId: true,
      managerId: true,
      manager: { select: { name: true } },
      jointManagers: JOINT_NAMED,
      auditJobs: { select: { year: true, period: { select: { endsOn: true } }, needsStockCount: true, needsCashCount: true, needsPpeSighting: true } },
      taxJobs: { select: { form: true, periodEnd: true } },
    },
  });
}

export async function toOpenFor(viewer: { id: string; role: Role }) {
  const [companies, settings] = await Promise.all([companiesToOpenFor(viewer), getSettings()]);
  const toOpenClients = companies.map((company) => ({ ...company, auditJobs: company.auditJobs.map((job) => ({ ...job, endsOn: job.period?.endsOn.toISOString().slice(0, 10) })) }));
  return { companies, rows: jobsToOpen(toOpenClients, todayInMyt(), settings) };
}
