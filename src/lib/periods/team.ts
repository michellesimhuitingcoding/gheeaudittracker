import type { Prisma } from "@/generated/prisma/client";
import type { TeamOrigin } from "@/generated/prisma/enums";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { recordAudit } from "@/lib/audit";
import { openTaxJobWhere } from "@/lib/tax/forms";

type Tx = Prisma.TransactionClient;

// The company's standing team is what Client.managerId, seniorId, the joint Manager terms and the assigned staff say
// today. A PeriodTeam is a record of who that was for one financial period, written when its job is opened and again
// whenever the standing team is about to change while the period still has unfinished work. The newest record counts;
// older ones stay as history. It is a record, not a second source of permissions: nobody gains or loses access through it.
async function standing(tx: Tx, clientId: string) {
  const client = await tx.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { managerId: true, seniorId: true, jointManagers: JOINT_NOW, assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } } },
  });
  return {
    managerId: client.managerId,
    seniorId: client.seniorId,
    jointManagerIds: client.jointManagers.map((row) => row.staffId).sort(),
    assignedStaffIds: client.assignedStaff.map((row) => row.staffId).sort(),
  };
}
type Team = Awaited<ReturnType<typeof standing>>;
const same = (a: Team, b: { managerId: string | null; seniorId: string | null; jointManagerIds: string[]; assignedStaffIds: string[] }) =>
  a.managerId === b.managerId && a.seniorId === b.seniorId && a.jointManagerIds.join() === [...b.jointManagerIds].sort().join() && a.assignedStaffIds.join() === [...b.assignedStaffIds].sort().join();

// Records the standing team for the period when it has no record, or when its newest record differs from the standing team.
// `onlyIfNone`: an automatic opening (a Form C opened from its audit, a job opened with no team chosen) records the team only for
// a period that has none, so it never silently hands an older period to whoever is on the standing team today.
export async function snapshotTeam(tx: Tx, clientId: string, periodId: string, origin: TeamOrigin, actorId: string | null, options: { onlyIfNone?: boolean } = {}): Promise<boolean> {
  const latest = await tx.periodTeam.findFirst({ where: { periodId }, orderBy: { recordedAt: "desc" } });
  if (latest && options.onlyIfNone) return false;
  const team = await standing(tx, clientId);
  if (latest && same(team, latest)) return false;
  await tx.periodTeam.create({ data: { periodId, origin, recordedById: actorId, ...team } });
  return true;
}

// A period still has unfinished work while an audit job is open (not archived, not complete) or a tax job is open by the same
// rule the job lists use (openTaxJobWhere): a Form B or Enterprise return at Despatch counts as finished once its despatch is
// recorded (or marked not needed), not only at Done.
export const unfinishedPeriodWhere: Prisma.FinancialPeriodWhereInput = {
  OR: [
    { auditJobs: { some: { archivedAt: null, OR: [{ stage: null }, { stage: { not: "DESPATCH" } }] } } },
    { taxJobs: { some: openTaxJobWhere } },
  ],
};

// The company's periods that still have unfinished work.
export async function unfinishedPeriods(tx: Tx, clientId: string, exceptPeriodId?: string | null) {
  return tx.financialPeriod.findMany({
    where: {
      clientId,
      ...(exceptPeriodId ? { id: { not: exceptPeriodId } } : {}),
      ...unfinishedPeriodWhere,
    },
    orderBy: { endsOn: "asc" },
    select: { id: true, endsOn: true },
  });
}

// Called just before the standing team changes: every period with unfinished work has the team it has now written
// down first, so a new team never rewrites who an older job was done by. Returns the year ends of those periods.
export async function freezeOpenPeriods(tx: Tx, clientId: string, actorId: string, exceptPeriodId?: string | null): Promise<string[]> {
  const open = await unfinishedPeriods(tx, clientId, exceptPeriodId);
  let recorded = 0;
  for (const period of open) {
    // A period that already has a record keeps it: the team an older job was opened or frozen with is not rewritten by a later change.
    if (await tx.periodTeam.count({ where: { periodId: period.id } })) continue;
    if (await snapshotTeam(tx, clientId, period.id, "FROZEN", actorId)) recorded += 1;
  }
  if (recorded > 0) {
    await recordAudit(tx, { action: "PERIOD_TEAM_RECORDED", actorId, entityType: "Client", entityId: clientId, changes: { periodsRecorded: recorded }, detail: "The previous team was recorded for unfinished periods before the standing team changed" });
  }
  return open.map((period) => period.endsOn.toISOString().slice(0, 10));
}
