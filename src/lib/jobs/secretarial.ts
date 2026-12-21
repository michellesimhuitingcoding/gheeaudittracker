import { z } from "zod";
import { scopeJob } from "@/lib/periods/on-job";
import { JOINT_NOW, isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { secretarialSeesJob } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import {
  SECRETARIAL_ROLES,
  SECRETARIAL_STAGES,
  SECRETARIAL_STEPS,
  SECRETARIAL_STEP_LABELS,
  secretarialStepDone,
} from "@/lib/jobs/stages";
import { closeClosingTurns, notifySecretarialRecorded } from "@/lib/notifications/service";
import { isOperationalRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const dateSchema = z
  .string({ error: "Choose the date." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
  .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." });

export const canRecordSecretarial = (role: Role): boolean => SECRETARIAL_ROLES.includes(role);

type RecordingClient = { services: readonly string[]; managerId: string | null; jointManagers?: { staffId: string }[]; seniorId: string | null; assignedStaffIds: readonly string[] };

// Secretarial record the dates when the secretarial work is with us. When it is with another firm, the client's own team
// (the Manager, the person in charge and the assigned staff) records them.
export function canRecordSecretarialFor(actor: Actor, client: RecordingClient): boolean {
  // Master Admin can record these for any company when the people who normally do cannot.
  if (actor.role === "MASTER_ADMIN") return true;
  if (client.services.includes("SECRETARIAL")) return canRecordSecretarial(actor.role);
  return isManagerOf(actor.id, client) || client.seniorId === actor.id || (isOperationalRole(actor.role) && client.assignedStaffIds.includes(actor.id));
}

// Secretarial records that the audit report reached them, and the day the MBRS was submitted (normally
// with the XBRL the auditor generated). Each is one date, recorded once. Neither holds up the audit,
// which is complete once printing and billing are done.
export async function completeSecretarialStep(actor: Actor, jobId: string, step: unknown, date: unknown): Promise<Result> {
  const which = SECRETARIAL_STEPS.find((candidate) => candidate === step);
  if (!which) return { ok: false, error: "This is not an acknowledgement or MBRS step." };
  const parsed = dateSchema.safeParse(date);
  if (!parsed.success) return { ok: false, fieldErrors: { date: [parsed.error.issues[0].message] } };
  const on = new Date(`${parsed.data}T00:00:00Z`);
  const label = SECRETARIAL_STEP_LABELS[which];

  return db.$transaction(
    async (tx) => {
      const job = await tx.auditJob.findUnique({
        where: { id: jobId },
        include: { client: { select: { name: true, seniorId: true, managerId: true, jointManagers: JOINT_NOW, services: true, assignedStaff: { select: { staffId: true, retainedForPeriodId: true } } } } },
      });
      if (!job) return { ok: false, error: "Audit job not found." };
      await scopeJob(tx, job);
      const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
      if (!canRecordSecretarialFor(actor, { ...job.client, assignedStaffIds })) {
        return {
          ok: false,
          error: job.client.services.includes("SECRETARIAL")
            ? "Only Secretarial records this."
            : "The secretarial work is with another firm. Only the client's team records these dates.",
        };
      }
      if (!secretarialSeesJob(job.stage)) return { ok: false, error: "You do not have permission to update this job." };
      if (!job.stage || !SECRETARIAL_STAGES.includes(job.stage)) {
        return { ok: false, error: "The report has not passed its final review yet." };
      }
      if (!job.xbrlGeneratedAt) return { ok: false, error: "The XBRL has not been generated yet." };
      if (secretarialStepDone(which, job)) return { ok: false, error: `${label.title} is already recorded.` };
      // The report and XBRL are acknowledged before the MBRS goes in.
      if (which === "MBRS" && !job.reportAcknowledgedAt) return { ok: false, error: "Record that the report and XBRL were acknowledged first, then the MBRS." };

      await tx.auditJob.update({
        where: { id: jobId },
        data:
          which === "ACKNOWLEDGE"
            ? { reportAcknowledgedAt: on, reportAcknowledgedById: actor.id }
            : { mbrsSubmittedAt: on, mbrsSubmittedById: actor.id },
      });
      await recordAudit(tx, {
        action: which === "ACKNOWLEDGE" ? "AUDIT_REPORT_ACKNOWLEDGED" : "AUDIT_MBRS_SUBMITTED",
        actorId: actor.id,
        entityType: "AuditJob",
        entityId: jobId,
        changes: { [which === "ACKNOWLEDGE" ? "reportAcknowledgedOn" : "mbrsSubmittedOn"]: parsed.data },
      });
      // The client's team hears about it, with the date and who recorded it.
      const who = await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
      await notifySecretarialRecorded(
        tx,
        actor.id,
        { id: jobId, year: job.year, clientId: job.clientId, clientName: job.client.name },
        which === "MBRS" ? "MBRS_SUBMITTED" : "REPORT_ACKNOWLEDGED",
        { ...withJoint(job.client), assignedStaffIds },
        which === "MBRS"
          ? `the MBRS was submitted on ${formatDate(on)} (recorded by ${who.name}).`
          : `the report and XBRL were acknowledged on ${formatDate(on)} (recorded by ${who.name}).`,
      );
      const both =
        (which === "ACKNOWLEDGE" ? true : job.reportAcknowledgedAt !== null) && (which === "MBRS" ? true : job.mbrsSubmittedAt !== null);
      if (both) {
        await closeClosingTurns(tx, jobId, SECRETARIAL_ROLES);
        // The team's own notice, when the secretarial work is with another firm.
        await tx.notification.updateMany({
          where: { jobId, kind: "YOUR_TURN", closedAt: null, message: { contains: "secretarial work is with another firm" } },
          data: { closedAt: new Date() },
        });
      }
      return { ok: true, message: `${label.done} on ${formatDate(on)}.` };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
