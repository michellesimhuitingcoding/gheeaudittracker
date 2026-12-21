import { db } from "@/lib/db";
import { JOINT_NOW, managerIdsOf, withJoint } from "@/lib/clients/manager-of";
import { stillOurClient } from "@/lib/clients/working";
import { openAuditJobWhere } from "@/lib/jobs/stages";

// Staff Capacity: what each person carries now. Read-only. It never holds salaries, rates, commission or payment status.
export type ClientMix = {
  companies: number;
  // Dormant and investment holding are separate classifications: a company can be both, either or neither.
  dormant: number;
  investmentHolding: number;
  // Active = not dormant. "Not recorded" investment holding is counted in neither "investment holding" nor "no".
  active: number;
};

type MixClient = { dormant: boolean; investmentHolding: boolean | null };

export function mixOf(clients: readonly MixClient[]): ClientMix {
  return {
    companies: clients.length,
    dormant: clients.filter((c) => c.dormant).length,
    investmentHolding: clients.filter((c) => c.investmentHolding === true).length,
    active: clients.filter((c) => !c.dormant).length,
  };
}

type OpenJob = { clientId: string; endsOn: Date | null };

// Backlog = an open audit job for a period that has already been followed by a later period for the same company.
// Example: FY2025 still open while FY2026 has started. It is a count, never a judgement about anyone.
export function backlogCount(jobs: readonly OpenJob[]): number {
  const latest = new Map<string, number>();
  for (const j of jobs) if (j.endsOn) latest.set(j.clientId, Math.max(latest.get(j.clientId) ?? 0, j.endsOn.getTime()));
  return jobs.filter((j) => j.endsOn && j.endsOn.getTime() < (latest.get(j.clientId) ?? 0)).length;
}

export type CapacityRow = {
  id: string;
  name: string;
  role: string;
  asPic: ClientMix;
  asAssistant: ClientMix;
  asManager: ClientMix;
  openJobs: number;
  backlog: number;
  away: { from: Date; to: Date; reason: string | null } | null;
};

export async function staffCapacity(now = new Date()): Promise<CapacityRow[]> {
  const [staff, clients, jobs] = await Promise.all([
    db.staff.findMany({ where: { active: true }, select: { id: true, name: true, role: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true }, orderBy: { name: "asc" } }),
    db.client.findMany({
      where: { AND: [stillOurClient, { status: "ACTIVE" }] },
      select: { id: true, dormant: true, investmentHolding: true, seniorId: true, managerId: true, jointManagers: JOINT_NOW, assignedStaff: { select: { staffId: true } } },
    }),
    db.auditJob.findMany({
      where: { AND: [openAuditJobWhere, { client: stillOurClient }] },
      select: { clientId: true, period: { select: { endsOn: true } }, client: { select: { seniorId: true } } },
    }),
  ]);
  const today = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
  return staff.map((s) => {
    const mine = jobs.filter((j) => j.client.seniorId === s.id).map((j) => ({ clientId: j.clientId, endsOn: j.period?.endsOn ?? null }));
    const away = s.unavailableFrom && s.unavailableTo && s.unavailableTo.toISOString().slice(0, 10) >= today ? { from: s.unavailableFrom, to: s.unavailableTo, reason: s.unavailableReason } : null;
    return {
      id: s.id,
      name: s.name,
      role: s.role,
      asPic: mixOf(clients.filter((c) => c.seniorId === s.id)),
      asAssistant: mixOf(clients.filter((c) => c.assignedStaff.some((a) => a.staffId === s.id))),
      asManager: mixOf(clients.filter((c) => managerIdsOf(withJoint(c)).includes(s.id))),
      openJobs: mine.length,
      backlog: backlogCount(mine),
      away,
    };
  });
}
