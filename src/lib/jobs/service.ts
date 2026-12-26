import { z } from "zod";
import { scopeJob } from "@/lib/periods/on-job";
import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { canViewClient } from "@/lib/clients/permissions";
import { isManagerOf, JOINT_NOW, withJoint, type ClientManagers } from "@/lib/clients/manager-of";
import { newJobBlocked } from "@/lib/clients/working";
import { isManagerRole } from "@/lib/roles";
import { db } from "@/lib/db";
import { COUNTS } from "@/lib/counts/kinds";
import { countFlags } from "@/lib/counts/service";
import { saveTeam, teamProblem, teamSchema } from "@/lib/clients/team";
import type { FormState } from "@/lib/form-state";
import { createJobSchema, stageChangeSchema } from "@/lib/jobs/schema";
import { CLOSING_STEPS, CLOSING_STEP_LABELS, CLOSING_STEP_ROLES, type ClosingStep, canDoClosingStep, isClosingRescue, checkStageMove, isStageRescue, closingStepDone, needsReviewNote, stageLabel } from "@/lib/jobs/stages";
import type { JobPeople } from "@/lib/notifications/rules";
import { recordWork } from "@/lib/checkin/auto";
import { ensurePeriod } from "@/lib/periods/service";
import { snapshotTeam } from "@/lib/periods/team";
import { periodEndFor } from "@/lib/tax/forms";
import { openFormCForAudit } from "@/lib/tax/service";
import { onEnterPreAudit } from "@/lib/preaudit/service";
import { settleBillingGroup } from "@/lib/timesheet/billing";
import { logTimeWithMove } from "@/lib/timesheet/service";
import { closeClosingTurns, notifyJobCreated, notifySecretarial, notifyXbrlWaiting, notifyStageChange } from "@/lib/notifications/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

function invalid(error: z.ZodError): Result {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors };
}

function jobPeople(client: {
  managerId: string | null;
  jointManagers?: { staffId: string }[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartners: { partnerId: string }[];
  assignedStaff: { staffId: string; staff: { role: Role } }[];
}): JobPeople {
  return {
    managerId: client.managerId,
    jointManagerIds: client.jointManagers?.map((row) => row.staffId) ?? [],
    partnerId: client.partnerId,
    seniorId: client.seniorId,
    signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
    assignedStaff: client.assignedStaff.map((row) => ({ staffId: row.staffId, role: row.staff.role })),
  };
}

// Only the client's own Manager opens jobs, whether or not documents have arrived.
export function canCreateAuditJob(viewer: Actor, client: ClientManagers): boolean {
  return isManagerRole(viewer.role) && isManagerOf(viewer.id, client);
}

export function isAuditable(client: { entityType: string; services: string[] }): boolean {
  return client.entityType === "SDN_BHD" && client.services.includes("AUDIT");
}

// A manual opening may adopt a saved plan for the period it opens: `prepare` returns the input to open with (the plan's team when the
// Manager chose none), `done` marks the plan used in the same transaction. Rollover has its own path and does not use this.
export type PlanAdopter = { prepare: (tx: Prisma.TransactionClient, input: unknown) => Promise<unknown>; done: (tx: Prisma.TransactionClient, result: Result) => Promise<void> };

const NO_REVIEW_POINTS = "No review points";

export async function createAuditJob(actor: Actor, clientId: string, input: unknown, adopter?: PlanAdopter): Promise<Result> {
  const parsed = createJobSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const year = parsed.data.periodEnd ? Number(parsed.data.periodEnd.slice(0, 4)) : parsed.data.year;
  try {
    return await db.$transaction(async (tx) => {
      const effective = adopter ? await adopter.prepare(tx, input) : input;
      const result = await openAuditJobIn(tx, actor, clientId, effective);
      if (adopter) await adopter.done(tx, result);
      return result;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, fieldErrors: { year: [`An audit for ${year} already exists for this client.`] } };
    }
    throw error;
  }
}

// The whole opening, inside the caller's transaction, so manual opening and automatic rollover are one code path. The company is locked
// first: two openings of the same company (a person and a rollover run, or two runs) take turns, and the unique period key then refuses
// the second job. A duplicate surfaces as a unique-key error, which the caller turns into a message or an "already open" outcome.
export async function openAuditJobIn(tx: Prisma.TransactionClient, actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = createJobSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const given = parsed.data.periodEnd;
  const year = given ? Number(given.slice(0, 4)) : parsed.data.year;
  {
    {
      await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR UPDATE`;
      const client = await tx.client.findUnique({
        where: { id: clientId },
        select: {
          name: true,
          removedAt: true,
          status: true,
          entityType: true,
          services: true,
          managerId: true,
          partnerId: true,
          seniorId: true,
          fyeDay: true,
          fyeMonth: true,
          signingPartners: { select: { partnerId: true } },
          assignedStaff: { select: { staffId: true, staff: { select: { role: true } } } },
          jointManagers: JOINT_NOW,
        },
      });
      if (!client) return { ok: false, error: "Client not found." };
      if (!canCreateAuditJob(actor, withJoint(client))) {
        return { ok: false, error: "Only the client's Manager can open an audit job." };
      }
      if (!isAuditable(client)) {
        return { ok: false, error: "Audit jobs are only for Sdn Bhd clients with the Audit service." };
      }
      const blocked = newJobBlocked(client);
      if (blocked) return { ok: false, error: blocked };
      const team = teamSchema.safeParse((input as { team?: unknown }).team);
      if (team.success) {
        const problem = await teamProblem(tx, team.data, client);
        if (problem) return { ok: false, error: problem };
      }

      const counts = countFlags(Array.isArray((input as { counts?: unknown }).counts) ? ((input as { counts: unknown[] }).counts.map(String)) : []);
      const endsOn = given ?? periodEndFor("FORM_C", year, client);
      // Without a stated year end, a second audit in a year that already has one needs the year end named, so nobody opens it twice by accident.
      if (!given) {
        const sameYear = await tx.auditJob.findFirst({ where: { clientId, year, period: { endsOn: { not: new Date(`${endsOn}T00:00:00Z`) } } }, select: { period: { select: { endsOn: true } } } });
        if (sameYear?.period) {
          return { ok: false, fieldErrors: { year: [`There is already an audit for ${year} (year end ${sameYear.period.endsOn.toISOString().slice(0, 10).split("-").reverse().join("/")}). To open another period in ${year}, choose its year end.`] } };
        }
      }
      const periodId = await ensurePeriod(tx, clientId, endsOn, "CREATED");
      const job = await tx.auditJob.create({ data: { clientId, year, periodId, createdById: actor.id, ...counts } });
      const needed = COUNTS.filter((count) => counts[count.flag]).map((count) => count.label);
      await recordAudit(tx, {
        action: "AUDIT_JOB_CREATED",
        actorId: actor.id,
        entityType: "AuditJob",
        entityId: job.id,
        changes: needed.length > 0 ? { year, counts: needed.join(", ") } : { year },
      });
      const older = team.success ? await saveTeam(tx, actor.id, clientId, team.data, client, periodId) : [];
      await snapshotTeam(tx, clientId, periodId, "OPENED", actor.id, { onlyIfNone: !team.success });
      const people = await tx.client.findUniqueOrThrow({
        where: { id: clientId },
        select: {
          managerId: true,
          jointManagers: JOINT_NOW,
          partnerId: true,
          seniorId: true,
          signingPartners: { select: { partnerId: true } },
          assignedStaff: { select: { staffId: true, staff: { select: { role: true } } } },
        },
      });
      await notifyJobCreated(tx, actor.id, { id: job.id, year, clientId, clientName: client.name }, jobPeople(people));
      return { ok: true, message: `Audit for ${year} created.${older.length > 0 ? ` The team was changed for the company. The previous team stays recorded for the older unfinished period${older.length === 1 ? "" : "s"} (year end ${older.map((d) => d.split("-").reverse().join("/")).join(", ")}).` : ""}` };
    }
  }
}

export async function moveAuditStage(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = stageChangeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return applyStageMove(actor, jobId, parsed.data);
}

// Audit Admin finishes the printing and Admin the billing, each with one click and a date, in either
// order. When both are done the job is complete. No hours and no long note.
const STEP_NOTES: Record<ClosingStep, string> = { PRINTING: "Printing done", BILL: "Bill raised" };

const stepDateSchema = z
  .string({ error: "Choose the date." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
  .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." });

// A Master Admin who steps in for the person who normally does a closing step must say why. The reason is kept
// in the history and the audit log.
const rescueReasonSchema = z.string().trim().min(3, { error: "Say why you are doing this for someone else (at least 3 characters)." }).max(200, { error: "Keep the reason under 200 characters." });

type ClosingJob = Prisma.AuditJobGetPayload<{ include: { client: { include: { signingPartners: true; jointManagers: typeof JOINT_NOW; assignedStaff: { include: { staff: { select: { role: true } } } } } } } }>;
const closingJobInclude = { client: { include: { signingPartners: true, jointManagers: JOINT_NOW, assignedStaff: { include: { staff: { select: { role: true } } } } } } } as const;

// Records one closing step on the job (the step's date, the stage history, the move to complete when both are
// done and the notices). Shared by the step buttons and by Admin recording a bill, so the job is marked the same way.
async function recordClosingStep(tx: Prisma.TransactionClient, actor: Actor, job: ClosingJob, which: ClosingStep, on: Date, rescueReason?: string): Promise<Result> {
  const jobId = job.id;
  const label = CLOSING_STEP_LABELS[which];
  const dates = { printedAt: which === "PRINTING" ? on : job.printedAt, billedAt: which === "BILL" ? on : job.billedAt };
  const finished = dates.printedAt !== null && dates.billedAt !== null;
  const to = finished ? "DESPATCH" : "PRINTING";
  const progressNote = `${STEP_NOTES[which]} on ${formatDate(on)}.${rescueReason ? ` Done by Master Admin for the person responsible: ${rescueReason}` : ""}`;
  const nextAction = finished ? "The audit is complete." : which === "PRINTING" ? "Raise the bill." : "Print the report.";
  await tx.auditStageChange.create({
    data: { jobId, fromStage: "PRINTING", toStage: to, byId: actor.id, progressNote, hours: 0, nextAction },
  });
  await tx.auditJob.update({
    where: { id: jobId },
    data: { ...(which === "PRINTING" ? { printedAt: on } : { billedAt: on }), ...(finished ? { stage: "DESPATCH" } : {}) },
  });
  await recordAudit(tx, {
    action: "AUDIT_STAGE_CHANGED",
    actorId: actor.id,
    entityType: "AuditJob",
    entityId: jobId,
    changes: { stage: { from: stageLabel("PRINTING"), to: stageLabel(to) }, hours: 0, progressNote, nextAction, ...(rescueReason ? { masterAdminRescue: rescueReason } : {}) },
  });
  await recordWork(tx, actor, { auditJobId: jobId });
  const ref = { id: jobId, year: job.year, clientId: job.clientId, clientName: job.client.name };
  const openedFormC = finished && (await openFormCForAudit(tx, actor.id, job.clientId, job.year, job.id));
  if (finished) {
    await notifyStageChange(tx, actor.id, ref, jobPeople(job.client), "PRINTING", "DESPATCH");
  } else {
    await closeClosingTurns(tx, jobId, CLOSING_STEP_ROLES[which]);
  }
  // The report is printed: Secretarial takes it on to the MBRS once the XBRL is generated. Until then the
  // team is told the XBRL is waiting.
  if (which === "PRINTING") {
    if (job.xbrlGeneratedAt) await notifySecretarial(tx, actor.id, ref, job);
    else await notifyXbrlWaiting(tx, ref, jobPeople(job.client));
  }
  return { ok: true, message: finished ? `Printing and billing are done. This audit is complete.${openedFormC ? " The Form C job has been opened." : ""}` : `${label.done} recorded. Waiting for the ${which === "PRINTING" ? "billing" : "printing"}.` };
}

// Admin has recorded the invoice for this audit's bill: the job is marked billed on the same day, so the Billing
// page and the job never disagree. At Printing and billing it counts as the bill step; earlier or later it only
// keeps the date.
export async function settleAuditJobBilled(tx: Prisma.TransactionClient, actor: Actor, jobId: string, on: Date, rescueReason?: string): Promise<void> {
  const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: closingJobInclude });
  if (!job || job.billedAt) return;
  if (job.stage === "PRINTING") {
    await recordClosingStep(tx, actor, job, "BILL", on, rescueReason);
    return;
  }
  await tx.auditJob.update({ where: { id: jobId }, data: { billedAt: on } });
  await recordAudit(tx, {
    action: "AUDIT_STAGE_CHANGED",
    actorId: actor.id,
    entityType: "AuditJob",
    entityId: jobId,
    changes: { billedAt: formatDate(on), note: "Marked billed when Admin recorded the invoice.", ...(rescueReason ? { masterAdminRescue: rescueReason } : {}) },
  });
}

// `date` is the day the printing was done or the bill was raised (YYYY-MM-DD), kept on the job.
// `extra` is only for a Master Admin stepping in: the reason, and the invoice number when a bill is waiting.
export async function completeAdminStep(actor: Actor, jobId: string, step: unknown, date: unknown, extra: { reason?: unknown; invoiceNo?: unknown } = {}): Promise<Result> {
  const which = CLOSING_STEPS.find((candidate) => candidate === step);
  if (!which) return { ok: false, error: "This is not a printing or billing step." };
  const parsedDate = stepDateSchema.safeParse(date);
  if (!parsedDate.success) return { ok: false, fieldErrors: { date: [parsedDate.error.issues[0].message] } };
  const on = new Date(`${parsedDate.data}T00:00:00Z`);
  const rescue = isClosingRescue(actor.role, which);
  const reason = rescueReasonSchema.safeParse(extra.reason);
  if (rescue && !reason.success) return { ok: false, fieldErrors: { reason: [reason.error.issues[0].message] } };

  return db.$transaction(
    async (tx) => {
      const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: closingJobInclude });
      if (!job) return { ok: false, error: "Audit job not found." };
      await scopeJob(tx, job);
      const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
      if (!canViewClient(actor, { ...withJoint(job.client), assignedStaffIds })) {
        return { ok: false, error: "You do not have permission to update this job." };
      }
      if (job.stage !== "PRINTING") return { ok: false, error: "This job is not at printing and billing." };
      const label = CLOSING_STEP_LABELS[which];
      if (!canDoClosingStep(actor.role, which)) {
        return { ok: false, error: `Only ${which === "PRINTING" ? "Audit Admin" : "Admin"} can record the ${label.title.toLowerCase()}.` };
      }
      if (closingStepDone(which, job)) return { ok: false, error: `The ${label.title.toLowerCase()} is already recorded.` };

      // A bill the Manager has sent to Admin is one record with the job's billed date. Admin records it on the
      // Billing page with its invoice number. A Master Admin stepping in settles it here, the same way.
      if (which === "BILL") {
        const waiting = await tx.timeBilling.findFirst({ where: { jobId, billedAt: null } });
        if (waiting) {
          if (!rescue) return { ok: false, error: "A bill is waiting for this job on the Billing page. Record it there with its invoice number, and the job is marked billed." };
          return settleBillingGroup(tx, actor, waiting, extra.invoiceNo, reason.success ? reason.data : undefined);
        }
      }
      return recordClosingStep(tx, actor, job, which, on, rescue && reason.success ? reason.data : undefined);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

type StageChange = z.infer<typeof stageChangeSchema>;

async function applyStageMove(actor: Actor, jobId: string, change: StageChange): Promise<Result> {
  return db.$transaction(
    async (tx) => {
      const job = await tx.auditJob.findUnique({
        where: { id: jobId },
        include: {
          client: { include: { signingPartners: true, jointManagers: JOINT_NOW, assignedStaff: { include: { staff: { select: { role: true } } } } } },
        },
      });
      if (!job) return { ok: false, error: "Audit job not found." };
      await scopeJob(tx, job);

      const signingPartnerIds = job.client.signingPartners.map((row) => row.partnerId);
      const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
      if (!canViewClient(actor, { ...withJoint(job.client), assignedStaffIds })) {
        return { ok: false, error: "You do not have permission to update this job." };
      }
      if (change.fromStage !== job.stage) {
        return { ok: false, error: "Someone else has moved this job. Refresh to see the latest stage." };
      }
      const check = checkStageMove(actor, job.stage, {
        ...withJoint(job.client),
        signingPartnerIds,
        assignedStaffIds,
        preAuditDelegated: job.preAuditDelegatedAt !== null,
      });
      if (!check.ok) return { ok: false, error: check.reason };
      // Master Admin moving the job for the staff who normally would must say why. It goes on the job and the audit log.
      const rescue = isStageRescue(actor.role, job.stage);
      const rescueReason = rescue ? rescueReasonSchema.safeParse(change.rescueReason) : null;
      if (rescue && rescueReason && !rescueReason.success) return { ok: false, fieldErrors: { rescueReason: [rescueReason.error.issues[0].message] } };
      const rescueText = rescueReason?.success ? rescueReason.data : undefined;
      // The tick is recorded as the note, so the history shows who cleared the review, and when.
      const reviewNote = change.reviewNote ?? (needsReviewNote(job.stage) && change.noReviewPoints ? NO_REVIEW_POINTS : null);
      if (needsReviewNote(job.stage) && !reviewNote) {
        return { ok: false, fieldErrors: { reviewNote: ["Write a review note, or tick No review points."] } };
      }

      const progressNote = `${change.progressNote ?? `Moved to ${stageLabel(check.to)}.`}${rescueText ? ` Moved by Master Admin for the staff responsible: ${rescueText}` : ""}`;
      const time = await logTimeWithMove(tx, actor, { jobId }, todayInMyt(), change.hours, progressNote);
      if (time.error) return { ok: false, fieldErrors: { hours: [time.error] } };
      const nextAction = change.nextAction ?? `Continue at ${stageLabel(check.to)}`;
      await tx.auditStageChange.create({
        data: {
          jobId,
          fromStage: job.stage,
          toStage: check.to,
          byId: actor.id,
          progressNote,
          hours: change.hours,
          nextAction,
          reviewNote,
        },
      });
      await tx.auditJob.update({ where: { id: jobId }, data: { stage: check.to } });
      await recordAudit(tx, {
        action: "AUDIT_STAGE_CHANGED",
        actorId: actor.id,
        entityType: "AuditJob",
        entityId: jobId,
        changes: {
          stage: { from: stageLabel(job.stage), to: stageLabel(check.to) },
          hours: change.hours,
          progressNote,
          nextAction,
          ...(reviewNote ? { reviewNote } : {}),
          ...(rescueText ? { masterAdminRescue: rescueText } : {}),
        },
      });
      await recordWork(tx, actor, { auditJobId: jobId });
      await notifyStageChange(
        tx,
        actor.id,
        { id: jobId, year: job.year, clientId: job.clientId, clientName: job.client.name },
        jobPeople(job.client),
        job.stage,
        check.to,
      );
      // The job has reached Pre-audit: its Pre-Audit form is opened and the people who prepare it are told.
      if (check.to === "PRE_AUDIT") await onEnterPreAudit(tx, jobId, actor.id);
      // Final review and finalisation is done: the tax work for the year starts.
      const openedFormC = check.to === "PRINTING" && (await openFormCForAudit(tx, actor.id, job.clientId, job.year, job.id));
      return { ok: true, message: `Moved to ${stageLabel(check.to)}.${openedFormC ? " The Form C job has been opened." : ""}${time.warning}` };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
