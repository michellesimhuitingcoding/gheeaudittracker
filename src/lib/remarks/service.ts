import { z } from "zod";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { isManagerRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

type Team = {
  managerId: string | null;
  jointManagers?: { staffId: string }[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartners: { partnerId: string }[];
  assignedStaff: { staffId: string }[];
};

// The client's Manager and Partners ask.
export const canAskRemark = (actor: Actor, client: Team): boolean =>
  (isManagerRole(actor.role) && isManagerOf(actor.id, client)) ||
  (actor.role === "PARTNER" && (client.partnerId === actor.id || client.signingPartners.some((row) => row.partnerId === actor.id)));

// The person in charge and assisting staff answer.
export const canWriteRemark = (actor: Actor, client: Team): boolean =>
  client.seniorId === actor.id || client.assignedStaff.some((row) => row.staffId === actor.id);

const select = {
  name: true,
  managerId: true,
  jointManagers: JOINT_NOW,
  partnerId: true,
  seniorId: true,
  signingPartners: { select: { partnerId: true } },
  assignedStaff: { select: { staffId: true } },
} as const;

export async function requestRemark(actor: Actor, clientId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canAskRemark(actor, client)) return { ok: false, error: "Only the client's Manager and Partner can ask for an update." };
    const handlers = [client.seniorId, ...client.assignedStaff.map((row) => row.staffId)].filter((id): id is string => Boolean(id));
    const recipients = await tx.staff.findMany({ where: { id: { in: handlers, not: actor.id }, active: true }, select: { id: true } });
    if (recipients.length === 0) return { ok: false, error: "No person in charge or assisting staff is set for this client." };
    if (await tx.remarkRequest.findFirst({ where: { clientId, requestedById: actor.id, answeredAt: null } })) {
      return { ok: true, message: "Already asked. Waiting for their remark." };
    }
    await tx.remarkRequest.create({ data: { clientId, requestedById: actor.id } });
    const asker = await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
    await tx.notification.createMany({
      data: recipients.map((person) => ({
        recipientId: person.id,
        clientId,
        kind: "REMARK_REQUESTED" as const,
        message: `${asker.name} asks for an update on ${client.name}.`,
      })),
    });
    await recordAudit(tx, { action: "REMARK_REQUESTED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: {} });
    return { ok: true, message: "Asked. They have been notified." };
  });
}

const bodySchema = z.string({ error: "Write the remark." }).trim().min(1, "Write the remark.").max(500, "Keep it under 500 characters.");

export async function addRemark(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: { body: [parsed.error.issues[0].message] } };
  const body = parsed.data;

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canWriteRemark(actor, client)) return { ok: false, error: "Only the person in charge and assisting staff write remarks." };
    await tx.clientRemark.create({ data: { clientId, authorId: actor.id, body } });

    const open = await tx.remarkRequest.findMany({ where: { clientId, answeredAt: null }, select: { requestedById: true } });
    const now = new Date();
    await tx.remarkRequest.updateMany({ where: { clientId, answeredAt: null }, data: { answeredAt: now } });
    await tx.notification.updateMany({ where: { clientId, kind: "REMARK_REQUESTED", closedAt: null }, data: { closedAt: now } });
    const author = await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
    await tx.notification.createMany({
      data: [...new Set(open.map((row) => row.requestedById))]
        .filter((id) => id !== actor.id)
        .map((recipientId) => ({
          recipientId,
          clientId,
          kind: "REMARK_ADDED" as const,
          message: `${client.name}: ${author.name} wrote "${body.slice(0, 120)}"`,
        })),
    });
    await recordAudit(tx, { action: "REMARK_ADDED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { remark: body } });
    return { ok: true, message: "Remark saved." };
  });
}
