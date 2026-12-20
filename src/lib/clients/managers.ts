import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { CHANGE_CLIENT_LEADS_ROLES } from "@/lib/clients/permissions";
import { MANAGER_ROLES } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

// A company has one primary Manager (Client.managerId) and, normally, one joint Manager. The model allows more, up to this
// many, so a third Manager can be added later without changing anything else.
export const MAX_JOINT_MANAGERS = 3;

export { isManagerOf, managedBy, type ClientManagers } from "@/lib/clients/manager-of";

// Who is a joint Manager of this company now.
export async function currentJointManagerIds(tx: Pick<Tx, "clientJointManager">, clientId: string): Promise<string[]> {
  const rows = await tx.clientJointManager.findMany({ where: { clientId, endsOn: null }, select: { staffId: true } });
  return rows.map((row) => row.staffId);
}

const reasonOf = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= 3 && text.length <= 200 ? text : null;
};

// Only the people who may change a client's Manager or Partner may add or end a joint Manager.
export const canChangeJointManagers = (role: Role): boolean => CHANGE_CLIENT_LEADS_ROLES.includes(role);

export async function addJointManager(actor: Actor, clientId: string, staffId: string, reasonInput: unknown): Promise<Result> {
  if (!canChangeJointManagers(actor.role)) return { ok: false, error: "Only a Partner, Audit Administrative or Master Admin can appoint a joint Manager." };
  const reason = reasonOf(reasonInput);
  if (!reason) return { ok: false, fieldErrors: { reason: ["Give a reason (3 to 200 characters)."] } };

  return db.$transaction(
    async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId }, select: { name: true, managerId: true, removedAt: true } });
      if (!client) return { ok: false, error: "Client not found." };
      if (client.removedAt) return { ok: false, error: "This company has been removed from the listing." };
      if (!client.managerId) return { ok: false, error: "Appoint the primary Manager first." };
      if (client.managerId === staffId) return { ok: false, error: "This person is already the primary Manager." };
      const person = await tx.staff.findUnique({ where: { id: staffId }, select: { name: true, role: true, active: true } });
      if (!person || !person.active || !MANAGER_ROLES.includes(person.role)) return { ok: false, error: "A joint Manager must be an active Manager." };
      const current = await currentJointManagerIds(tx, clientId);
      if (current.includes(staffId)) return { ok: false, error: "This person is already a joint Manager of this company." };
      if (current.length >= MAX_JOINT_MANAGERS) return { ok: false, error: `A company can have up to ${MAX_JOINT_MANAGERS} joint Managers.` };

      const startsOn = new Date(`${todayInMyt()}T00:00:00Z`);
      await tx.clientJointManager.create({ data: { clientId, staffId, startsOn, reason, addedById: actor.id } });
      await recordAudit(tx, { action: "JOINT_MANAGER_ADDED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { company: client.name, jointManager: person.name, reason } });
      await tx.notification.create({
        data: { recipientId: staffId, clientId, kind: "JOB_ASSIGNED", message: `${client.name}: you have been appointed joint Manager.` },
      });
      return { ok: true, message: `${person.name} is now a joint Manager of ${client.name}.` };
    },
    { isolationLevel: "Serializable" },
  );
}

export async function endJointManager(actor: Actor, clientId: string, staffId: string, reasonInput: unknown): Promise<Result> {
  if (!canChangeJointManagers(actor.role)) return { ok: false, error: "Only a Partner, Audit Administrative or Master Admin can end a joint Manager." };
  const reason = reasonOf(reasonInput);
  if (!reason) return { ok: false, fieldErrors: { reason: ["Give a reason (3 to 200 characters)."] } };

  return db.$transaction(
    async (tx) => {
      const term = await tx.clientJointManager.findFirst({
        where: { clientId, staffId, endsOn: null },
        include: { client: { select: { name: true } }, staff: { select: { name: true } } },
      });
      if (!term) return { ok: false, error: "This person is not a joint Manager of this company." };
      // The term is kept, with its end date, so the history stays.
      await tx.clientJointManager.update({ where: { id: term.id }, data: { endsOn: new Date(`${todayInMyt()}T00:00:00Z`), endedById: actor.id, endReason: reason } });
      await recordAudit(tx, { action: "JOINT_MANAGER_ENDED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { company: term.client.name, jointManager: term.staff.name, reason } });
      return { ok: true, message: `${term.staff.name} is no longer a joint Manager of ${term.client.name}.` };
    },
    { isolationLevel: "Serializable" },
  );
}

// When someone becomes the primary Manager they stop being a joint Manager of the same company: one person, one
// place. Called wherever the primary Manager is changed.
export async function endJointTermIfNowPrimary(tx: Tx, clientId: string, newPrimaryId: string | null, actorId: string): Promise<void> {
  if (!newPrimaryId) return;
  const term = await tx.clientJointManager.findFirst({ where: { clientId, staffId: newPrimaryId, endsOn: null } });
  if (!term) return;
  await tx.clientJointManager.update({
    where: { id: term.id },
    data: { endsOn: new Date(`${todayInMyt()}T00:00:00Z`), endedById: actorId, endReason: "Became the primary Manager" },
  });
}
