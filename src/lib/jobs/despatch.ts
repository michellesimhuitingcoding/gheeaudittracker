import { z } from "zod";
import { scopeJob } from "@/lib/periods/on-job";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { DespatchMethod, type Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canCheckIn } from "@/lib/checkin/activity";
import { canViewClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// Every audit and tax job needs its despatch dealt with once it is done: record how everything went back to the client
// (sent by the company, or collected by the client) with the date, or say nothing is handed over. Nobody is chased:
// the job carries a "Despatch not done" remark until it is dealt with (see despatch-flag.ts). An audit is complete
// once printing and billing are done, whatever the despatch.

const noDespatchSchema = z.object({
  note: z
    .string()
    .trim()
    .max(200, { error: "Keep the note under 200 characters." })
    .optional()
    .transform((value) => value || "Client collects the documents"),
});

// People on the client's team who work on jobs: Junior, Senior, Manager roles and Partners.
export const canRecordDespatch = (role: Role): boolean => canCheckIn(role) || role === "MASTER_ADMIN";

export const DESPATCH_METHOD_LABELS: Record<DespatchMethod, string> = {
  BY_COMPANY: "Despatched by the company",
  CLIENT_COLLECTED: "Collected by the client",
};

const despatchSchema = z.object({
  method: z.enum(DespatchMethod, { error: "Choose how it was despatched." }).default("BY_COMPANY"),
  date: z
    .string({ error: "Choose the date everything was sent back." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date everything was sent back." })
    .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." }),
});

export async function recordDespatch(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = despatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { date, method } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({
      where: { id: jobId },
      include: { client: { include: { assignedStaff: { select: { staffId: true, retainedForPeriodId: true } }, jointManagers: JOINT_NOW } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
    await scopeJob(tx, job);
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    if (job.stage !== "DESPATCH") return { ok: false, error: "This audit is not complete yet." };
    if (job.despatchedAt || job.noDespatch) return { ok: false, error: "The despatch is already dealt with." };

    await tx.auditJob.update({
      where: { id: jobId },
      data: { despatchedAt: new Date(`${date}T00:00:00Z`), despatchedById: actor.id, despatchMethod: method },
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
      changes: { despatch: DESPATCH_METHOD_LABELS[method], despatchedOn: date },
    });
    return { ok: true, message: "Despatch recorded." };
  });
}

// ---- Enterprise tax jobs end the same way: the person in charge records the despatch ----

export async function recordTaxDespatch(actor: Actor, taxJobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = despatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { date, method } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({
      where: { id: taxJobId },
      include: { client: { include: { assignedStaff: { select: { staffId: true, retainedForPeriodId: true } }, jointManagers: JOINT_NOW } } },
    });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    // Most tax jobs end at Done; the despatch is recorded after, so both stages take it.
    if (job.stage !== "DESPATCH" && job.stage !== "DONE") return { ok: false, error: "This tax job is not finished yet." };
    if (job.despatchedAt || job.noDespatch) return { ok: false, error: "The despatch is already dealt with." };

    await tx.taxJob.update({ where: { id: taxJobId }, data: { despatchedAt: new Date(`${date}T00:00:00Z`), despatchedById: actor.id, despatchMethod: method } });
    await tx.notification.updateMany({
      where: { taxJobId, kind: { in: ["YOUR_TURN", "DESPATCH_CHECK"] }, closedAt: null },
      data: { closedAt: new Date() },
    });
    await recordAudit(tx, {
      action: "TAX_JOB_DESPATCHED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: taxJobId,
      changes: { despatch: DESPATCH_METHOD_LABELS[method], despatchedOn: date },
    });
    return { ok: true, message: "Despatch recorded. This tax job is complete." };
  });
}

// "No need to despatch": the client collects the documents, or nothing goes out. It closes the reminder.
export async function recordNoDespatch(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = noDespatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: { include: { assignedStaff: { select: { staffId: true, retainedForPeriodId: true } }, jointManagers: JOINT_NOW } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
    await scopeJob(tx, job);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds: job.client.assignedStaff.map((row) => row.staffId) })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    if (job.stage !== "DESPATCH") return { ok: false, error: "This audit is not complete yet." };
    if (job.despatchedAt || job.noDespatch) return { ok: false, error: "The despatch is already dealt with." };
    await tx.auditJob.update({ where: { id: jobId }, data: { noDespatch: true, noDespatchNote: parsed.data.note } });
    await tx.notification.updateMany({ where: { jobId, kind: { in: ["YOUR_TURN", "DESPATCH_CHECK"] }, closedAt: null }, data: { closedAt: new Date() } });
    await recordAudit(tx, { action: "AUDIT_JOB_NO_DESPATCH", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { noDespatch: parsed.data.note } });
    return { ok: true, message: "Recorded: no need to despatch." };
  });
}

export async function recordTaxNoDespatch(actor: Actor, taxJobId: string, input: unknown): Promise<Result> {
  if (!canRecordDespatch(actor.role)) return { ok: false, error: "Your role does not record despatch." };
  const parsed = noDespatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, include: { client: { include: { assignedStaff: { select: { staffId: true, retainedForPeriodId: true } }, jointManagers: JOINT_NOW } } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds: job.client.assignedStaff.map((row) => row.staffId) })) {
      return { ok: false, error: "You do not have permission to update this job." };
    }
    if (job.stage !== "DESPATCH" && job.stage !== "DONE") return { ok: false, error: "This tax job is not finished yet." };
    if (job.despatchedAt || job.noDespatch) return { ok: false, error: "The despatch is already dealt with." };
    await tx.taxJob.update({ where: { id: taxJobId }, data: { noDespatch: true, noDespatchNote: parsed.data.note } });
    await tx.notification.updateMany({ where: { taxJobId, kind: { in: ["YOUR_TURN", "DESPATCH_CHECK"] }, closedAt: null }, data: { closedAt: new Date() } });
    await recordAudit(tx, { action: "TAX_JOB_NO_DESPATCH", actorId: actor.id, entityType: "TaxJob", entityId: taxJobId, changes: { noDespatch: parsed.data.note } });
    return { ok: true, message: "Recorded: no need to despatch." };
  });
}
