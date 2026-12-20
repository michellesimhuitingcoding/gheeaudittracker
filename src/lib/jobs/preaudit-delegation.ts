import type { Role } from "@/generated/prisma/enums";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { canConfirmPreAuditDeadline } from "@/lib/jobs/deadline";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The Partner signs off the pre-audit by default. When the Partner would rather not look at a
// particular job, they hand that one job to the client's Manager, who can then approve it.
export async function delegatePreAudit(actor: Actor, jobId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({
      where: { id: jobId },
      include: { client: { include: { signingPartners: true, jointManagers: JOINT_NOW } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
    const people = { partnerId: job.client.partnerId, signingPartnerIds: job.client.signingPartners.map((row) => row.partnerId) };
    if (!canConfirmPreAuditDeadline(actor, people)) {
      return { ok: false, error: "Only the client's Partner or a signing partner can hand the approval to the Manager." };
    }
    if (job.stage !== "PRE_AUDIT") return { ok: false, error: "This job is not waiting for pre-audit approval." };
    if (job.preAuditDelegatedAt) return { ok: false, error: "The approval is already with the Manager." };
    if (!job.client.managerId) return { ok: false, error: "This client has no Manager yet." };

    await tx.auditJob.update({ where: { id: jobId }, data: { preAuditDelegatedAt: new Date(), preAuditDelegatedById: actor.id } });
    // Both Managers are told; either may approve.
    await tx.notification.createMany({
      data: managerIdsOf(job.client).map((recipientId) => ({
        recipientId,
        clientId: job.clientId,
        jobId,
        kind: "YOUR_TURN" as const,
        message: `FY ${job.year} pre-audit: the Partner has asked you to approve it.`,
      })),
    });
    await recordAudit(tx, {
      action: "PRE_AUDIT_DELEGATED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { approval: "handed to the Manager" },
    });
    return { ok: true, message: "The Manager can now approve this pre-audit." };
  });
}
