import { afterTeamChange } from "@/lib/periods/access";
import { freezeOpenPeriods } from "@/lib/periods/team";
import { z } from "zod";
import { MANAGER_CHANGE_REASON_ERROR, managerChangeReasonOf, recordManagerChange } from "@/lib/clients/managers";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { HANDOVER_REFUSED, mayHandOverOlderJobs } from "@/lib/periods/access";
import { endJointTermIfNowPrimary } from "@/lib/clients/managers";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canChangeClientLeads, canEditClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import { notifyAssignedTeam } from "@/lib/notifications/service";
import type { FormState } from "@/lib/form-state";
import { MANAGER_ROLES, PIC_ROLES } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

export const MAX_BULK_CLIENTS = 200;

export const bulkAssignSchema = z
  .object({
    clientIds: z.array(z.string().min(1)).min(1, "Choose at least one client.").max(MAX_BULK_CLIENTS),
    seniorId: z.string().min(1).nullable().optional(),
    managerId: z.string().min(1).nullable().optional(),
    // A deliberate handover: older unfinished jobs move to the new team too. Left off, their people keep working them.
    moveOlderJobs: z.boolean().optional(),
  })
  .refine((value) => value.seniorId !== undefined || value.managerId !== undefined, {
    message: "Choose a PIC or a Manager to assign.",
  });

// Sets the PIC (Senior) and/or the Manager on several clients at once.
// `undefined` leaves a field alone; `null` clears it. Every client is checked
// against the same edit rules as the client form, and nothing changes unless
// all of them pass.
export async function bulkAssignClients(actor: Actor, input: unknown): Promise<Result> {
  const parsed = bulkAssignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the selection." };
  const { clientIds, seniorId, managerId } = parsed.data;
  const ids = [...new Set(clientIds)];
  const managerReason = managerChangeReasonOf((input as { managerChangeReason?: unknown }).managerChangeReason);

  if (managerId !== undefined && !canChangeClientLeads(actor)) {
    return { ok: false, error: "Only Admin or a Partner can change the Manager." };
  }
  if (managerId !== undefined && !managerReason) return { ok: false, error: MANAGER_CHANGE_REASON_ERROR };

  return db.$transaction(async (tx) => {
    const clients = await tx.client.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, ownerId: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true, seniorId: true },
    });
    if (clients.length !== ids.length) return { ok: false, error: "A chosen client no longer exists." };
    const blocked = clients.find((client) => !canEditClient(actor, client));
    if (blocked) return { ok: false, error: `You do not have permission to edit ${blocked.name}.` };
    const notManager = parsed.data.moveOlderJobs ? clients.find((client) => !mayHandOverOlderJobs(actor, client)) : undefined;
    if (notManager) return { ok: false, error: `${notManager.name}: ${HANDOVER_REFUSED}` };

    const people = [seniorId, managerId, ...clients.flatMap((client) => [client.seniorId, client.managerId])].filter(
      (value): value is string => Boolean(value),
    );
    const staff = await tx.staff.findMany({
      where: { id: { in: people } },
      select: { id: true, name: true, role: true, active: true },
    });
    const byId = new Map(staff.map((member) => [member.id, member]));
    const chosen = (value: string | null | undefined, roles: readonly Role[]) => {
      const member = value ? byId.get(value) : undefined;
      return member?.active && roles.includes(member.role) ? member : null;
    };
    if (seniorId && !chosen(seniorId, PIC_ROLES)) return { ok: false, error: "The PIC must be an active Junior or Senior." };
    if (managerId && !chosen(managerId, MANAGER_ROLES)) return { ok: false, error: "The Manager must be an active Manager." };

    let changed = 0;
    for (const client of clients) {
      const changes: Record<string, { from: string | null; to: string | null }> = {};
      const data: { seniorId?: string | null; managerId?: string | null } = {};
      if (seniorId !== undefined && seniorId !== client.seniorId) {
        data.seniorId = seniorId;
        changes.senior = { from: client.seniorId, to: seniorId };
      }
      if (managerId !== undefined && managerId !== client.managerId) {
        data.managerId = managerId;
        changes.manager = { from: client.managerId, to: managerId };
      }
      if (Object.keys(data).length === 0) continue;
      const allocation =
        data.seniorId === undefined
          ? {}
          : { seniorAllocatedById: data.seniorId ? actor.id : null, seniorAllocatedAt: data.seniorId ? new Date() : null };
      if (data.managerId !== undefined && managerReason) await recordManagerChange(tx, actor.id, client.id, client.managerId, data.managerId, managerReason);
      await freezeOpenPeriods(tx, client.id, actor.id);
      await tx.client.update({ where: { id: client.id }, data: { ...data, ...allocation } });
      await afterTeamChange(tx, client.id, actor.id, parsed.data.moveOlderJobs === true);
      if (data.managerId) await endJointTermIfNowPrimary(tx, client.id, data.managerId, actor.id);
      if (data.seniorId) await tx.clientAssignedStaff.deleteMany({ where: { clientId: client.id, staffId: data.seniorId } });
      await recordAudit(tx, {
        action: "CLIENT_UPDATED",
        actorId: actor.id,
        entityType: "Client",
        entityId: client.id,
        changes: {
          ...Object.fromEntries(
            Object.entries(changes).map(([field, value]) => [
              field,
              {
                from: value.from ? (byId.get(value.from)?.name ?? null) : null,
                to: value.to ? (byId.get(value.to)?.name ?? null) : null,
              },
            ]),
          ),
          ...(data.managerId !== undefined && managerReason ? { managerChangeReason: managerReason } : {}),
        },
      });
      if (data.seniorId) {
        await notifyAssignedTeam(tx, actor.id, { id: client.id, name: client.name, managerId: data.managerId ?? client.managerId }, [data.seniorId]);
      }
      changed += 1;
    }
    if (changed === 0) return { ok: true, message: "Nothing to change." };
    return { ok: true, message: `Updated ${changed} ${changed === 1 ? "client" : "clients"}.` };
  });
}
