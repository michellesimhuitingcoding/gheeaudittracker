import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canCheckIn, daysSince } from "@/lib/checkin/activity";
import { canViewClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The office boy does not log in, so the person in charge keeps track of whether the signed
// report went out. One reminder after a month with no confirmation, and no more.
export const DESPATCH_WARNING_DAYS = 30;

// People on the client's team who work on jobs: Junior, Senior, Manager roles and Partners.
export const canRecordDespatch = (role: Role): boolean => canCheckIn(role);

const despatchSchema = z.object({
  date: z
    .string({ error: "Choose the date it was despatched." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date it was despatched." })
    .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." }),
});

export async function recordDespatch(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = despatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { date } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({
      where: { id: jobId },
      include: { client: { include: { assignedStaff: { select: { staffId: true } } } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    if (job.stage !== "DESPATCH") return { ok: false, error: "This report is not at the despatch stage yet." };
    if (job.despatchedAt) return { ok: false, error: "The despatch is already recorded." };

    await tx.auditJob.update({
      where: { id: jobId },
      data: { despatchedAt: new Date(`${date}T00:00:00Z`), despatchedById: actor.id },
    });
    await tx.notification.updateMany({
      where: { jobId, kind: { in: ["YOUR_TURN", "DESPATCH_CHECK"] }, closedAt: null },
      data: { closedAt: new Date() },
    });
    await recordAudit(tx, {
      action: "AUDIT_JOB_DESPATCHED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { despatchedOn: date },
    });
    return { ok: true, message: "Despatch recorded. This audit is complete." };
  });
}

// A report that has sat at the last stage for a month with no confirmed despatch: the person in
// charge is asked once. The Manager is not copied, and nothing is raised again for the same job.
export async function raiseDespatchChecks(now = new Date()): Promise<number> {
  const jobs = await db.auditJob.findMany({
    where: { stage: "DESPATCH", despatchedAt: null, client: { closureCase: { is: null } } },
    select: {
      id: true,
      year: true,
      createdAt: true,
      clientId: true,
      client: { select: { name: true, managerId: true, seniorId: true, assignedStaff: { select: { staffId: true } } } },
      stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      notifications: { where: { kind: "DESPATCH_CHECK" }, select: { id: true } },
    },
  });

  let raised = 0;
  for (const job of jobs) {
    if (job.notifications.length > 0) continue;
    const days = daysSince(job.stageChanges[0]?.at ?? job.createdAt, now);
    if (days < DESPATCH_WARNING_DAYS) continue;
    const staff = job.client.seniorId ? [job.client.seniorId] : job.client.assignedStaff.map((row) => row.staffId);
    const recipients = staff.length > 0 ? staff : job.client.managerId ? [job.client.managerId] : [];
    for (const recipientId of recipients) {
      await db.notification.create({
        data: {
          recipientId,
          clientId: job.clientId,
          jobId: job.id,
          kind: "DESPATCH_CHECK",
          message: `FY ${job.year} report was sent to the client ${days} days ago. Has it been despatched? Please record it.`,
        },
      });
      raised++;
    }
  }
  return raised;
}

// ---- Enterprise tax jobs end the same way: the person in charge records the despatch ----

export async function recordTaxDespatch(actor: Actor, taxJobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = despatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { date } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({
      where: { id: taxJobId },
      include: { client: { include: { assignedStaff: { select: { staffId: true } } } } },
    });
    if (!job) return { ok: false, error: "Tax job not found." };
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    if (job.stage !== "DESPATCH") return { ok: false, error: "This report is not at the despatch stage yet." };
    if (job.despatchedAt) return { ok: false, error: "The despatch is already recorded." };

    await tx.taxJob.update({ where: { id: taxJobId }, data: { despatchedAt: new Date(`${date}T00:00:00Z`), despatchedById: actor.id } });
    await tx.notification.updateMany({
      where: { taxJobId, kind: { in: ["YOUR_TURN", "DESPATCH_CHECK"] }, closedAt: null },
      data: { closedAt: new Date() },
    });
    await recordAudit(tx, {
      action: "TAX_JOB_DESPATCHED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: taxJobId,
      changes: { despatchedOn: date },
    });
    return { ok: true, message: "Despatch recorded. This tax job is complete." };
  });
}

// The same one-time warning for a tax report that has sat at despatch for a month.
export async function raiseTaxDespatchChecks(now = new Date()): Promise<number> {
  const jobs = await db.taxJob.findMany({
    where: { stage: "DESPATCH", despatchedAt: null, client: { closureCase: { is: null } } },
    select: {
      id: true,
      form: true,
      periodEnd: true,
      createdAt: true,
      clientId: true,
      client: { select: { managerId: true, seniorId: true, assignedStaff: { select: { staffId: true } } } },
      stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      notifications: { where: { kind: "DESPATCH_CHECK" }, select: { id: true } },
    },
  });

  let raised = 0;
  for (const job of jobs) {
    if (job.notifications.length > 0) continue;
    const days = daysSince(job.stageChanges[0]?.at ?? job.createdAt, now);
    if (days < DESPATCH_WARNING_DAYS) continue;
    const staff = job.client.seniorId ? [job.client.seniorId] : job.client.assignedStaff.map((row) => row.staffId);
    const recipients = staff.length > 0 ? staff : job.client.managerId ? [job.client.managerId] : [];
    for (const recipientId of recipients) {
      await db.notification.create({
        data: {
          recipientId,
          clientId: job.clientId,
          taxJobId: job.id,
          kind: "DESPATCH_CHECK",
          message: `The ${job.periodEnd.getUTCFullYear()} tax report was sent to the client ${days} days ago. Has it been despatched? Please record it.`,
        },
      });
      raised++;
    }
  }
  return raised;
}
