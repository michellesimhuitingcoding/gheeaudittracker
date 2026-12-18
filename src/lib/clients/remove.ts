import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";

export const REMOVE_CLIENT_ROLES: readonly Role[] = ["AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"];
export const canRemoveClient = (role: Role): boolean => REMOVE_CLIENT_ROLES.includes(role);

type Result = { ok: true; message: string } | { ok: false; error: string };

// Takes a company off the Master Listing once its change of auditor is done, or puts it back.
// Nothing is deleted: its jobs, time and history stay.
export async function setClientRemoved(actor: { id: string; role: Role }, clientId: string, removed: boolean): Promise<Result> {
  if (!canRemoveClient(actor.role)) return { ok: false, error: "Only Audit Administrative and its Assistant can do this." };
  return db.$transaction(async (tx): Promise<Result> => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { status: true, removedAt: true } });
    if (!client) return { ok: false, error: "This company no longer exists." };
    if (removed && client.status !== "INACTIVE") return { ok: false, error: "Set the status to Change of auditor first." };
    if (Boolean(client.removedAt) === removed) return { ok: true, message: "Nothing to change." };
    await tx.client.update({ where: { id: clientId }, data: { removedAt: removed ? new Date() : null } });
    if (removed) await tx.notification.updateMany({ where: { clientId, closedAt: null }, data: { closedAt: new Date() } });
    await recordAudit(tx, {
      action: "CLIENT_UPDATED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { masterListing: { from: removed ? "Listed" : "Removed", to: removed ? "Removed" : "Listed" } },
    });
    return { ok: true, message: removed ? "Removed from the Master Listing." : "Back on the Master Listing." };
  });
}
