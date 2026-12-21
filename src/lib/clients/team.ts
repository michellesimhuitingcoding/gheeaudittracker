import { syncRetainedAccess } from "@/lib/periods/access";
import { freezeOpenPeriods } from "@/lib/periods/team";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { PIC_ROLES } from "@/lib/roles";

// The person in charge and assisting staff, chosen on the form that opens a job.
export const teamSchema = z.object({
  seniorId: z.string().max(50),
  assignedStaffIds: z.array(z.string().min(1).max(50)).max(50),
});

export function teamFormValues(formData: FormData) {
  if (!formData.has("seniorId")) return {};
  return { team: { seniorId: String(formData.get("seniorId")), assignedStaffIds: formData.getAll("assignedStaffIds").map(String) } };
}

// Checks the choice; returns what to say if someone in it cannot be given the work.
export async function teamProblem(
  tx: Prisma.TransactionClient,
  team: z.infer<typeof teamSchema>,
  current: { seniorId: string | null; assignedStaff: { staffId: string }[] },
): Promise<string | null> {
  const ids = [team.seniorId, ...team.assignedStaffIds].filter(Boolean);
  const staff = await tx.staff.findMany({ where: { id: { in: ids } }, select: { id: true, role: true, active: true } });
  const byId = new Map(staff.map((member) => [member.id, member]));
  if (team.seniorId && team.seniorId !== current.seniorId) {
    const senior = byId.get(team.seniorId);
    if (!senior?.active || !PIC_ROLES.includes(senior.role)) return "The person in charge must be an active Junior or Senior.";
  }
  const already = new Set(current.assignedStaff.map((row) => row.staffId));
  const assignable = new Set(PICKER_GROUPS.map((group) => group.role));
  const bad = team.assignedStaffIds.some((id) => {
    const member = byId.get(id);
    return !already.has(id) && (!member?.active || !assignable.has(member.role));
  });
  return bad ? "Choose assisting staff from the list." : null;
}

// Saves it on the client, so it applies to the audit and the tax work alike.
export async function saveTeam(
  tx: Prisma.TransactionClient,
  actorId: string,
  clientId: string,
  team: z.infer<typeof teamSchema>,
  current: { seniorId: string | null; assignedStaff: { staffId: string }[] },
  // The period just opened (it has no team record yet and takes the new team). Returns the year ends of older periods with unfinished work when the team changed.
  exceptPeriodId: string | null = null,
): Promise<string[]> {
  const seniorId = team.seniorId || null;
  const assigned = [...new Set(team.assignedStaffIds)].filter((id) => id !== seniorId);
  // The standing team only: people kept on for an older unfinished period are not part of it.
  const before = (await tx.clientAssignedStaff.findMany({ where: { clientId, retainedForPeriodId: null }, select: { staffId: true } })).map((row) => row.staffId);
  const seniorChanged = seniorId !== current.seniorId;
  const assignedChanged = assigned.length !== before.length || assigned.some((id) => !before.includes(id));
  if (!seniorChanged && !assignedChanged) return [];
  const older = await freezeOpenPeriods(tx, clientId, actorId, exceptPeriodId);

  await tx.client.update({
    where: { id: clientId },
    data: {
      ...(seniorChanged && { seniorId, seniorAllocatedById: seniorId ? actorId : null, seniorAllocatedAt: seniorId ? new Date() : null }),
      ...(assignedChanged && { assignedStaff: { deleteMany: { OR: [{ retainedForPeriodId: null }, { staffId: { in: assigned } }] }, create: assigned.map((staffId) => ({ staffId })) } }),
    },
  });
  const names = new Map(
    (await tx.staff.findMany({ where: { id: { in: [...before, ...assigned, seniorId, current.seniorId].filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true } })).map(
      (member) => [member.id, member.name],
    ),
  );
  const list = (ids: string[]) => ids.map((id) => names.get(id) ?? "").sort().join(", ") || null;
  await recordAudit(tx, {
    action: "CLIENT_UPDATED",
    actorId,
    entityType: "Client",
    entityId: clientId,
    changes: {
      ...(seniorChanged && { senior: { from: list(current.seniorId ? [current.seniorId] : []), to: list(seniorId ? [seniorId] : []) } }),
      ...(assignedChanged && { assignedStaff: { from: list(before), to: list(assigned) } }),
    },
  });
  await syncRetainedAccess(tx, clientId, actorId);
  return older;
}
