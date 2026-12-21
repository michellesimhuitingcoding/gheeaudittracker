import { z } from "zod";
import { JOINT_NOW, isManagerOf, managerIdsOf } from "@/lib/clients/manager-of";
import { Prisma } from "@/generated/prisma/client";
import type { AuditStage, Role } from "@/generated/prisma/enums";
import { jobFyLabel } from "@/lib/periods/label";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { canConfirmPreAuditDeadline, preAuditDeadlineSchema } from "@/lib/jobs/deadline";
import { isManagerRole, isOperationalRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Team = { managerId: string | null; jointManagers?: { staffId: string }[]; seniorId: string | null; assignedStaff: { staffId: string }[] };

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
// The pre-audit is still to be done at these stages (null: documents not received yet).
export const extensionOpen = (stage: AuditStage | null) => stage === null || stage === "DOCUMENTS_RECEIVED" || stage === "PRE_AUDIT";

// The person in charge, the staff assigned and the client's Manager may ask for more time.
export function canRequestExtension(actor: Actor, team: Team): boolean {
  if (isManagerRole(actor.role)) return isManagerOf(actor.id, team);
  return isOperationalRole(actor.role) && (team.seniorId === actor.id || team.assignedStaff.some((row) => row.staffId === actor.id));
}

const jobWithPeople = { client: { include: { signingPartners: true, assignedStaff: true, jointManagers: JOINT_NOW } } } as const;

const requestSchema = preAuditDeadlineSchema.extend({
  reason: z.string({ error: "Enter a reason." }).trim().min(1, { error: "Enter a reason." }).max(300, { error: "Reason is too long." }),
});

export async function requestExtension(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { preAuditDeadline: wanted, reason } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: jobWithPeople });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canRequestExtension(actor, job.client)) return { ok: false, error: "Only the job's team or the client's Manager can ask for more time." };
    if (!job.preAuditDeadline) return { ok: false, error: "No pre-audit deadline has been set yet." };
    if (!extensionOpen(job.stage)) return { ok: false, error: "The pre-audit is already done." };
    if (wanted <= job.preAuditDeadline) return { ok: false, fieldErrors: { preAuditDeadline: ["Choose a date after the current deadline."] } };
    if (await tx.preAuditExtension.count({ where: { jobId, approved: null } })) {
      return { ok: false, error: "A request is already waiting for the Partner." };
    }

    await tx.preAuditExtension.create({ data: { jobId, requestedDate: wanted, reason, requestedById: actor.id } });
    const fy = await jobFyLabel(tx, job.id);
    const partners = [job.client.partnerId, ...job.client.signingPartners.map((row) => row.partnerId)].filter((id): id is string => Boolean(id));
    await tx.notification.createMany({
      data: [...new Set(partners)].map((recipientId) => ({
        recipientId,
        clientId: job.clientId,
        jobId,
        kind: "EXTENSION_REQUESTED" as const,
        message: `${fy} pre-audit: more time is asked for, until ${formatDate(wanted)}.`,
      })),
    });
    await recordAudit(tx, {
      action: "PRE_AUDIT_EXTENSION_REQUESTED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { preAuditDeadline: { from: isoDate(job.preAuditDeadline), to: isoDate(wanted) }, note: reason },
    });
    return { ok: true, message: "Sent to the Partner." };
  }, serializable);
}

// The client's Partner or a signing partner approves, or refuses with a reason.
export async function decideExtension(actor: Actor, requestId: string, approve: boolean, note?: unknown): Promise<Result> {
  const why = typeof note === "string" ? note.trim().slice(0, 300) : "";
  return db.$transaction(async (tx) => {
    const request = await tx.preAuditExtension.findUnique({ where: { id: requestId }, include: { job: { include: jobWithPeople } } });
    if (!request) return { ok: false, error: "Request not found." };
    const { job } = request;
    const signingPartnerIds = job.client.signingPartners.map((row) => row.partnerId);
    if (!canConfirmPreAuditDeadline(actor, { partnerId: job.client.partnerId, signingPartnerIds })) {
      return { ok: false, error: "Only the client's Partner or a signing partner can decide this." };
    }
    if (request.approved !== null) return { ok: false, error: "This request has already been decided." };
    if (!approve && !why) return { ok: false, fieldErrors: { note: ["Say why it is refused."] } };

    const now = new Date();
    await tx.preAuditExtension.update({
      where: { id: requestId },
      data: { approved: approve, decidedById: actor.id, decidedAt: now, decisionNote: why || null },
    });
    if (approve) {
      await tx.auditJob.update({
        where: { id: job.id },
        data: { preAuditDeadline: request.requestedDate, preAuditDeadlineConfirmedById: actor.id, preAuditDeadlineConfirmedAt: now },
      });
    }
    await tx.notification.updateMany({ where: { jobId: job.id, kind: "EXTENSION_REQUESTED", closedAt: null }, data: { closedAt: now } });
    const fy = await jobFyLabel(tx, job.id);
    const told = [request.requestedById, ...managerIdsOf(job.client)].filter((id): id is string => Boolean(id) && id !== actor.id);
    await tx.notification.createMany({
      data: [...new Set(told)].map((recipientId) => ({
        recipientId,
        clientId: job.clientId,
        jobId: job.id,
        kind: "EXTENSION_DECIDED" as const,
        message: approve
          ? `${fy} pre-audit: extended to ${formatDate(request.requestedDate)}.`
          : `${fy} pre-audit: the extension was refused. ${why}`,
      })),
    });
    await recordAudit(tx, {
      action: approve ? "PRE_AUDIT_EXTENSION_APPROVED" : "PRE_AUDIT_EXTENSION_REFUSED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: job.id,
      changes: { preAuditDeadline: isoDate(request.requestedDate), ...(why ? { note: why } : {}) },
    });
    return { ok: true, message: approve ? "Approved. The deadline has moved." : "Refused." };
  }, serializable);
}
