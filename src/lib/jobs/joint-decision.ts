import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { isManagerRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

export const DECLINE_REASON_MIN = 10;
export const DECLINE_REASON_MAX = 300;

// A joint Manager (not the company's primary Manager) answers Accept or Decline when opening a period's jobs. Whether this person is in that
// position is worked out here from the database, never from the form.
export async function isJointOnly(actor: Actor, clientId: string): Promise<boolean> {
  if (!isManagerRole(actor.role)) return false;
  const client = await db.client.findUnique({ where: { id: clientId }, select: { managerId: true, jointManagers: JOINT_NOW } });
  if (!client || client.managerId === actor.id) return false;
  return client.jointManagers.some((row) => row.staffId === actor.id);
}

export const readDecision = (value: unknown): "accept" | "decline" | null => (value === "accept" || value === "decline" ? value : null);

const dmy = (iso: string) => iso.split("-").reverse().join("/");

// Declining changes nothing about the company: no job is opened, nobody is removed or moved, no plan is touched. It writes one audit entry
// and tells the Partner (and the primary Manager) who declined, for which year and why. The Partner then settles it with the Managers.
export async function declineJointOpening(actor: Actor, clientId: string, input: { year: number; yearEnd?: string; reason: unknown }): Promise<Result> {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < DECLINE_REASON_MIN) return { ok: false, fieldErrors: { reason: [`Give the Partner a reason of at least ${DECLINE_REASON_MIN} characters.`] } };
  if (reason.length > DECLINE_REASON_MAX) return { ok: false, fieldErrors: { reason: [`Keep the reason to ${DECLINE_REASON_MAX} characters or fewer.`] } };
  if (!Number.isInteger(input.year) || input.year < 2000 || input.year > 2100) return { ok: false, fieldErrors: { year: ["Choose a year."] } };
  if (!(await isJointOnly(actor, clientId))) return { ok: false, error: "Only a joint Manager of this company can decline." };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: { name: true, managerId: true, partnerId: true, signingPartners: { select: { partnerId: true } } },
    });
    if (!client) return { ok: false as const, error: "Client not found." };
    const who = await tx.staff.findUnique({ where: { id: actor.id }, select: { name: true } });
    let partners = [...new Set([client.partnerId, ...client.signingPartners.map((row) => row.partnerId)].filter((id): id is string => !!id))];
    // No Partner named on the company: every active Partner is told, so the notice never goes nowhere.
    if (partners.length === 0) partners = (await tx.staff.findMany({ where: { role: "PARTNER", active: true }, select: { id: true } })).map((row) => row.id);
    const period = `FY ${input.year}${input.yearEnd ? ` (year end ${dmy(input.yearEnd)})` : ""}`;
    const message = `${who?.name ?? "A joint Manager"} declined to open ${period} as joint Manager. Reason: ${reason}`;
    const recipients = [...new Set([...partners, ...(client.managerId ? [client.managerId] : [])])].filter((id) => id !== actor.id);
    await tx.notification.createMany({ data: recipients.map((recipientId) => ({ recipientId, clientId, kind: "JOINT_MANAGER_DECLINED" as const, message })) });
    await recordAudit(tx, {
      action: "JOINT_MANAGER_DECLINED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { year: input.year, yearEnd: input.yearEnd ?? null, reason },
      detail: `${client.name}: ${period} declined`,
    });
    return { ok: true as const, message: `Declined. The Partner has been told. ${client.name} stays with its Manager until the Partner settles it.` };
  });
}

// Recorded after the jobs open, so the log shows who accepted, for which company and year.
export async function recordJointAccepted(actor: Actor, clientId: string, input: { year: number; yearEnd?: string; opened: string }) {
  await recordAudit(db, {
    action: "JOINT_MANAGER_ACCEPTED",
    actorId: actor.id,
    entityType: "Client",
    entityId: clientId,
    changes: { year: input.year, yearEnd: input.yearEnd ?? null },
    detail: input.opened,
  });
}
