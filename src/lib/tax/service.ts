import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import {
  TAX_FORM_LABELS,
  TAX_STAGE_LABELS,
  calculateDueDate,
  checkTaxMove,
  needsTaxReviewNote,
  periodEndFor,
  skipsPartnerReview,
} from "@/lib/tax/forms";
import { canCreateTaxJob, canEditDueDate, canOpenFormEJobs, canSetFormEFields } from "@/lib/tax/permissions";
import {
  createTaxJobSchema,
  dueDateSchema,
  formESchema,
  taxExtrasSchema,
  taxStageChangeSchema,
} from "@/lib/tax/schema";
import { canViewClient } from "@/lib/clients/permissions";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

function invalid(error: z.ZodError): Result {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors };
}

const asDate = (value: string) => new Date(`${value}T00:00:00Z`);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const teamSelect = {
  id: true,
  name: true,
  entityType: true,
  services: true,
  fyeDay: true,
  fyeMonth: true,
  ownerId: true,
  managerId: true,
  partnerId: true,
  seniorId: true,
  signingPartners: { select: { partnerId: true } },
  assignedStaff: { select: { staffId: true } },
} satisfies Prisma.ClientSelect;

type TeamClient = Prisma.ClientGetPayload<{ select: typeof teamSelect }>;

export function teamOf(client: TeamClient) {
  return {
    ownerId: client.ownerId,
    managerId: client.managerId,
    partnerId: client.partnerId,
    seniorId: client.seniorId,
    assignedStaffIds: client.assignedStaff.map((row) => row.staffId),
    signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
  };
}

function dueFields(form: Parameters<typeof calculateDueDate>[0], periodEnd: string) {
  const calculated = calculateDueDate(form, periodEnd);
  return { calculatedDueDate: calculated ? asDate(calculated) : null, dueDate: calculated ? asDate(calculated) : null };
}

async function insertJob(tx: Tx, actor: Actor, client: TeamClient, form: Parameters<typeof calculateDueDate>[0], year: number, title: string) {
  const periodEnd = periodEndFor(form, year, client);
  const job = await tx.taxJob.create({
    data: {
      clientId: client.id,
      form,
      title,
      periodEnd: asDate(periodEnd),
      createdById: actor.id,
      eaStatus: form === "FORM_BE" ? "NOT_YET" : null,
      ...dueFields(form, periodEnd),
    },
  });
  await recordAudit(tx, {
    action: "TAX_JOB_CREATED",
    actorId: actor.id,
    entityType: "TaxJob",
    entityId: job.id,
    changes: {
      client: client.name,
      form: title ? `${TAX_FORM_LABELS[form]}: ${title}` : TAX_FORM_LABELS[form],
      periodEnd,
      dueDate: job.dueDate ? isoDate(job.dueDate) : null,
    },
  });
  return job;
}

export async function createTaxJob(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = createTaxJobSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { form, year, title } = parsed.data;

  try {
    return await db.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId }, select: teamSelect });
      if (!client) return { ok: false, error: "Client not found." };
      if (!canCreateTaxJob(actor, teamOf(client))) {
        return { ok: false, error: "You do not have permission to create tax jobs for this client." };
      }
      if (!client.services.includes("TAX")) {
        return { ok: false, error: "This client does not have the Tax service." };
      }
      await insertJob(tx, actor, client, form, year, title);
      return { ok: true, message: `${TAX_FORM_LABELS[form]} for ${year} created.` };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, fieldErrors: { year: [`${TAX_FORM_LABELS[form]} for ${year} already exists for this client.`] } };
    }
    throw error;
  }
}

export async function moveTaxStage(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = taxStageChangeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const change = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (change.fromStage !== job.stage) {
      return { ok: false, error: "Someone else has moved this job. Refresh to see the latest stage." };
    }
    const team = teamOf(job.client);
    const skip = skipsPartnerReview(job.form, job.client.entityType);
    const check = checkTaxMove(actor, job.stage, team, skip);
    if (!check.ok) return { ok: false, error: check.reason };
    if (needsTaxReviewNote(job.stage) && !change.reviewNote) {
      return { ok: false, fieldErrors: { reviewNote: ["A review note is required to complete a review stage."] } };
    }

    await tx.taxStageChange.create({
      data: {
        jobId,
        fromStage: job.stage,
        toStage: check.to,
        byId: actor.id,
        progressNote: change.progressNote,
        hours: change.hours,
        nextAction: change.nextAction,
        reviewNote: change.reviewNote,
      },
    });
    await tx.taxJob.update({ where: { id: jobId }, data: { stage: check.to } });
    await recordAudit(tx, {
      action: "TAX_STAGE_CHANGED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: {
        stage: { from: TAX_STAGE_LABELS[job.stage], to: TAX_STAGE_LABELS[check.to] },
        hours: change.hours,
        progressNote: change.progressNote,
        nextAction: change.nextAction,
        ...(change.reviewNote ? { reviewNote: change.reviewNote } : {}),
      },
    });
    return { ok: true, message: `Moved to ${TAX_STAGE_LABELS[check.to]}.` };
  }, serializable);
}

// Master Admin or Admin sets the due date when the system's calculation is wrong or the
// government postpones it. The calculated date stays on the job and the reason is kept.
export async function setTaxDueDate(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  if (!canEditDueDate(actor.role)) return { ok: false, error: "Only Master Admin or Admin can change a due date." };
  const parsed = dueDateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { dueDate, reason } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, select: { dueDate: true, calculatedDueDate: true } });
    if (!job) return { ok: false, error: "Tax job not found." };
    const before = job.dueDate ? isoDate(job.dueDate) : null;
    if (before === dueDate) return { ok: false, fieldErrors: { dueDate: ["That is already the due date."] } };

    const isCalculated = job.calculatedDueDate ? isoDate(job.calculatedDueDate) === dueDate : false;
    await tx.taxJob.update({
      where: { id: jobId },
      data: {
        dueDate: asDate(dueDate),
        dueDateReason: isCalculated ? null : reason,
        dueDateEditedById: isCalculated ? null : actor.id,
        dueDateEditedAt: isCalculated ? null : new Date(),
      },
    });
    await recordAudit(tx, {
      action: "TAX_DUE_DATE_CHANGED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: {
        dueDate: { from: before, to: dueDate },
        calculated: job.calculatedDueDate ? isoDate(job.calculatedDueDate) : null,
        reason,
      },
    });
    return { ok: true, message: "Due date changed." };
  }, serializable);
}

// Puts the due date back to what the system calculated.
export async function resetTaxDueDate(actor: Actor, jobId: string): Promise<Result> {
  if (!canEditDueDate(actor.role)) return { ok: false, error: "Only Master Admin or Admin can change a due date." };
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, select: { dueDate: true, calculatedDueDate: true } });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (!job.calculatedDueDate) return { ok: false, error: "The system has no calculated date for this form." };
    await tx.taxJob.update({
      where: { id: jobId },
      data: { dueDate: job.calculatedDueDate, dueDateReason: null, dueDateEditedById: null, dueDateEditedAt: null },
    });
    await recordAudit(tx, {
      action: "TAX_DUE_DATE_CHANGED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: {
        dueDate: { from: job.dueDate ? isoDate(job.dueDate) : null, to: isoDate(job.calculatedDueDate) },
        reason: "Reset to the calculated date",
      },
    });
    return { ok: true, message: "Due date reset to the calculated date." };
  }, serializable);
}

// Form BE extras: the EA statement and the optional rental income statement.
export async function setTaxExtras(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = taxExtrasSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const next = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (job.form !== "FORM_BE") return { ok: false, error: "EA and rental statements apply to Form BE only." };
    if (!canViewClient(actor, { ...job.client, assignedStaffIds: teamOf(job.client).assignedStaffIds })) {
      return { ok: false, error: "Only the client's team can update this job." };
    }
    const rentalStatementDone = next.hasRentalIncome && next.rentalStatementDone;
    await tx.taxJob.update({
      where: { id: jobId },
      data: { eaStatus: next.eaStatus, hasRentalIncome: next.hasRentalIncome, rentalStatementDone },
    });
    await recordAudit(tx, {
      action: "TAX_JOB_UPDATED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: { eaStatus: next.eaStatus, hasRentalIncome: next.hasRentalIncome, rentalStatementDone },
    });
    return { ok: true, message: "Saved." };
  }, serializable);
}

// Form E fields on the client: whether they have staff, and who files the return.
export async function setFormEFields(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = formESchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const next = parsed.data;

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: { ...teamSelect, hasEmployees: true, formEService: true },
    });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canSetFormEFields(actor, teamOf(client))) {
      return { ok: false, error: "Only the client's team, a Manager or an Admin can change this." };
    }
    if (next.hasEmployees !== "YES" && next.formEService) {
      return { ok: false, fieldErrors: { formEService: ["Choose Yes for \"Has employees\" before choosing who does Form E."] } };
    }
    await tx.client.update({
      where: { id: clientId },
      data: { hasEmployees: next.hasEmployees, formEService: next.formEService },
    });
    await recordAudit(tx, {
      action: "FORM_E_FIELDS_CHANGED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: {
        hasEmployees: { from: client.hasEmployees, to: next.hasEmployees },
        formEService: { from: client.formEService, to: next.formEService },
      },
    });
    return { ok: true, message: "Saved." };
  }, serializable);
}

// Opens the year's Form E job for every active client that has staff and that we file for.
export async function openFormEJobs(actor: Actor, year: number): Promise<Result> {
  if (!canOpenFormEJobs(actor.role)) {
    return { ok: false, error: "Only a Manager, Partner or Admin can open the Form E jobs." };
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, error: "Enter a year from 2000 to 2100." };

  return db.$transaction(async (tx) => {
    const clients = await tx.client.findMany({
      where: { hasEmployees: "YES", formEService: "OURS", status: "ACTIVE", dormant: false },
      select: teamSelect,
    });
    const existing = await tx.taxJob.findMany({
      where: { form: "FORM_E", periodEnd: asDate(`${year}-12-31`) },
      select: { clientId: true },
    });
    const have = new Set(existing.map((row) => row.clientId));
    let created = 0;
    for (const client of clients) {
      if (have.has(client.id)) continue;
      await insertJob(tx, actor, client, "FORM_E", year, "");
      created += 1;
    }
    return {
      ok: true,
      message: created === 0 ? `Every Form E job for ${year} is already open.` : `Opened ${created} Form E job${created === 1 ? "" : "s"} for ${year}.`,
    };
  }, serializable);
}
