import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { recordAudit } from "@/lib/audit";
import { isManagerRole } from "@/lib/roles";
import { db } from "@/lib/db";
import { snapshotTeam, unfinishedPeriodWhere, unfinishedPeriods } from "@/lib/periods/team";

type Tx = Prisma.TransactionClient;

// Who may still work a company's older unfinished jobs.
//
// The company's standing team (its person in charge and assisting staff) is the normal portfolio assignment and is carried
// forward by itself. When it changes while an older period still has unfinished work, the people that period's newest team
// record names, and who are not on the standing team any more, keep their access to the company as assisting staff marked
// with the earliest such period (ClientAssignedStaff.retainedForPeriodId). That row is one per person and gives company-level
// viewing; the right to act on each job is decided per job from that job's own period team (periods/on-job.ts), so a person
// with two or more unfinished older periods keeps all of them. Every permission check, list and notification already reads the
// assisting staff, so they keep working with no change there. The company's team screens show only the standing team.
//
// Access ends by itself: when the period has no unfinished work left, when the person is deactivated, or when a deliberate
// handover moves the older periods to the new team too. Managers are not covered: a change of Manager is a deliberate
// handover with its own history (the joint Manager terms keep an earlier Manager working if that is wanted).
export async function syncRetainedAccess(tx: Tx, clientId: string, actorId: string | null): Promise<{ kept: number; ended: number }> {
  const client = await tx.client.findUnique({ where: { id: clientId }, select: { seniorId: true } });
  if (!client) return { kept: 0, ended: 0 };
  const open = await unfinishedPeriods(tx, clientId);
  const standingRows = await tx.clientAssignedStaff.findMany({ where: { clientId, retainedForPeriodId: null }, select: { staffId: true } });
  const standing = new Set([...standingRows.map((row) => row.staffId), ...(client.seniorId ? [client.seniorId] : [])]);

  const wanted = new Map<string, string>();
  for (const period of open) {
    const team = await tx.periodTeam.findFirst({ where: { periodId: period.id }, orderBy: { recordedAt: "desc" } });
    if (!team) continue;
    for (const staffId of [team.seniorId, ...team.assignedStaffIds]) if (staffId && !standing.has(staffId) && !wanted.has(staffId)) wanted.set(staffId, period.id);
  }
  const active = new Set((await tx.staff.findMany({ where: { id: { in: [...wanted.keys()] }, active: true }, select: { id: true } })).map((row) => row.id));
  for (const staffId of [...wanted.keys()]) if (!active.has(staffId)) wanted.delete(staffId);

  const existing = await tx.clientAssignedStaff.findMany({ where: { clientId, retainedForPeriodId: { not: null } }, select: { staffId: true, retainedForPeriodId: true } });
  const stale = existing.filter((row) => wanted.get(row.staffId) !== row.retainedForPeriodId);
  if (stale.length > 0) await tx.clientAssignedStaff.deleteMany({ where: { clientId, staffId: { in: stale.map((row) => row.staffId) }, retainedForPeriodId: { not: null } } });
  const have = new Set(existing.filter((row) => !stale.includes(row)).map((row) => row.staffId));
  const missing = [...wanted].filter(([staffId]) => !have.has(staffId));
  if (missing.length > 0) {
    await tx.clientAssignedStaff.createMany({ data: missing.map(([staffId, periodId]) => ({ clientId, staffId, retainedForPeriodId: periodId, allocatedById: actorId, allocatedAt: new Date() })), skipDuplicates: true });
  }
  if (missing.length > 0 || stale.length > 0) {
    await recordAudit(tx, { action: "PERIOD_ACCESS_SYNCED", actorId, entityType: "Client", entityId: clientId, changes: { keptForOlderPeriods: missing.length, ended: stale.length } });
  }
  return { kept: missing.length, ended: stale.length };
}

// Moving older unfinished jobs to the new team is a deliberate decision of the company's own Manager (primary or joint), or of
// the company's own Partner, who supervises that Manager (an existing right). Anyone else may change the standing team, but the
// older jobs then stay with the people recorded for them.
export function mayHandOverOlderJobs(actor: { id: string; role: Role }, client: { managerId: string | null; partnerId?: string | null; jointManagers?: { staffId: string }[] }): boolean {
  if (isManagerRole(actor.role)) return isManagerOf(actor.id, withJoint(client));
  return actor.role === "PARTNER" && client.partnerId === actor.id;
}
export const HANDOVER_REFUSED = "Only the company's Manager or Partner can move the older unfinished jobs to the new team. Save without that tick, or ask them.";

// A deliberate handover: the new standing team also takes over every older unfinished period, so nobody is kept on.
export async function handOverOlderPeriods(tx: Tx, clientId: string, actorId: string): Promise<number> {
  const open = await unfinishedPeriods(tx, clientId);
  let moved = 0;
  for (const period of open) if (await snapshotTeam(tx, clientId, period.id, "HANDOVER", actorId)) moved += 1;
  if (moved > 0) await recordAudit(tx, { action: "PERIOD_TEAM_RECORDED", actorId, entityType: "Client", entityId: clientId, changes: { periodsHandedOver: moved }, detail: "Deliberate handover: older unfinished periods moved to the new team" });
  return moved;
}

// After a change to the standing team: either hand the older periods over, or keep their people on.
export async function afterTeamChange(tx: Tx, clientId: string, actorId: string, moveOlderJobs: boolean) {
  if (moveOlderJobs) await handOverOlderPeriods(tx, clientId, actorId);
  await syncRetainedAccess(tx, clientId, actorId);
}

// Daily: ends access for finished periods and deactivated staff, and picks up anyone a change missed. Safe to run twice.
export async function syncAllRetainedAccess(): Promise<number> {
  const withRetained = await db.clientAssignedStaff.findMany({ where: { retainedForPeriodId: { not: null } }, select: { clientId: true }, distinct: ["clientId"] });
  const withOpen = await db.financialPeriod.findMany({
    where: { teams: { some: {} }, ...unfinishedPeriodWhere },
    select: { clientId: true },
    distinct: ["clientId"],
  });
  let changed = 0;
  for (const clientId of new Set([...withRetained, ...withOpen].map((row) => row.clientId))) {
    const result = await db.$transaction((tx) => syncRetainedAccess(tx, clientId, null));
    changed += result.kept + result.ended;
  }
  return changed;
}
