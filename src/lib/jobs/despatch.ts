import { z } from "zod";
import { stillOurClient } from "@/lib/clients/working";
import { DespatchMethod, type Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canCheckIn, daysSince } from "@/lib/checkin/activity";
import { canViewClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import type { Settings } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// Every audit and tax job needs its despatch dealt with once it is done: record the date everything was sent back to the client, or say
// there is nothing to despatch (for example the client collects the documents). The office boy does not log in,
// so the team keeps track. One reminder to the whole team after 15 days (Settings can change the days), and no more.
// Nothing waits for it: an audit is complete once printing and billing are done.
export const DESPATCH_WARNING_DAYS = 15;

// Jobs completed before this day are not chased: the reminder started then, and old jobs would flood everyone.
// An open despatch notice pops up again this many days after it was last shown.
export const DESPATCH_REPEAT_DAYS = 7;

export const DESPATCH_REMINDER_FROM = "2026-12-18";

const noDespatchSchema = z.object({
  note: z
    .string()
    .trim()
    .max(200, { error: "Keep the note under 200 characters." })
    .optional()
    .transform((value) => value || "Client collects the documents"),
});

// People on the client's team who work on jobs: Junior, Senior, Manager roles and Partners.
export const canRecordDespatch = (role: Role): boolean => canCheckIn(role);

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
      include: { client: { include: { assignedStaff: { select: { staffId: true } } } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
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
      include: { client: { include: { assignedStaff: { select: { staffId: true } } } } },
    });
    if (!job) return { ok: false, error: "Tax job not found." };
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
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: { include: { assignedStaff: { select: { staffId: true } } } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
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
    const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, include: { client: { include: { assignedStaff: { select: { staffId: true } } } } } });
    if (!job) return { ok: false, error: "Tax job not found." };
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

type Team = { managerId: string | null; seniorId: string | null; assignedStaff: { staffId: string }[] };

// The whole team on the company: Manager, person in charge and assisting staff, each once.
export function despatchRecipients(client: Team): string[] {
  return [...new Set([client.managerId, client.seniorId, ...client.assignedStaff.map((row) => row.staffId)].filter((id): id is string => Boolean(id)))];
}

const teamSelect = { managerId: true, seniorId: true, assignedStaff: { select: { staffId: true } } } as const;

// One reminder per job, to the whole team, once a finished job has gone DESPATCH_WARNING days (Settings) with its
// despatch neither recorded nor marked "no need". Audit jobs wait at their last stage; tax jobs at Despatch or Done.
export async function raiseDespatchChecks(now = new Date(), settings?: Settings): Promise<number> {
  const { despatchDays } = settings ?? (await getSettings());
  if (!despatchDays) return 0;
  const since = new Date(`${DESPATCH_REMINDER_FROM}T00:00:00Z`);
  const [audits, taxes] = await Promise.all([
    db.auditJob.findMany({
      where: { stage: "DESPATCH", despatchedAt: null, noDespatch: false, client: stillOurClient },
      select: {
        id: true,
        year: true,
        clientId: true,
        createdAt: true,
        client: { select: { name: true, ...teamSelect } },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        notifications: { where: { kind: "DESPATCH_CHECK" }, select: { id: true } },
      },
    }),
    db.taxJob.findMany({
      where: { stage: { in: ["DESPATCH", "DONE"] }, despatchedAt: null, noDespatch: false, client: stillOurClient },
      select: {
        id: true,
        form: true,
        periodEnd: true,
        createdAt: true,
        clientId: true,
        client: { select: { name: true, ...teamSelect } },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        notifications: { where: { kind: "DESPATCH_CHECK" }, select: { id: true } },
      },
    }),
  ]);

  let raised = 0;
  const jobs = [
    ...audits.map((job) => ({ ...job, taxJobId: null as string | null, auditJobId: job.id as string | null, label: `${job.year} audit` })),
    ...taxes.map((job) => ({ ...job, taxJobId: job.id as string | null, auditJobId: null as string | null, label: `${job.periodEnd.getUTCFullYear()} tax` })),
  ];
  for (const job of jobs) {
    if (job.notifications.length > 0) continue;
    const finishedAt = job.stageChanges[0]?.at ?? job.createdAt;
    if (finishedAt < since) continue;
    const days = daysSince(finishedAt, now);
    if (days < despatchDays) continue;
    for (const recipientId of despatchRecipients(job.client)) {
      await db.notification.create({
        data: {
          recipientId,
          clientId: job.clientId,
          jobId: job.auditJobId,
          taxJobId: job.taxJobId,
          kind: "DESPATCH_CHECK",
          message: `The ${job.label} for ${job.client.name} was finished ${days} days ago. Has everything been sent back to the client? Record the date it was despatched or the client collected it, or say there is nothing to despatch.`,
        },
      });
      raised++;
    }
  }
  // Quiet, but not forgotten: a notice still open a week after its pop-up comes up again. It stays in the
  // Action Required list until the date is recorded or "no need to despatch" is said.
  await db.notification.updateMany({
    where: { kind: "DESPATCH_CHECK", closedAt: null, shownAt: { lte: new Date(now.getTime() - DESPATCH_REPEAT_DAYS * 86_400_000) } },
    data: { shownAt: null },
  });
  return raised;
}
