import { NO_REVIEW_POINTS } from "@/lib/jobs/stages";
import { z } from "zod";
import { scopeJob } from "@/lib/periods/on-job";
import { Prisma } from "@/generated/prisma/client";
import type { Role, TaxForm } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { logTimeWithMove } from "@/lib/timesheet/service";
import { SUBMITTED_STAGES, canChangeDueDate, canSetSubmittedDate } from "@/lib/tax/permissions";
import {
  TAX_FORM_LABELS,
  TAX_STAGE_LABELS,
  taxStageName,
  recordsTaxPaid,
  needsMitrs,
  calculateDueDate,
  formEApplies,
  formEYearToOpen,
  checkTaxMove,
  needsTaxReviewNote,
  isTaxStageRescue,
  addDays,
  endOfMonthOf,
  ordinalMonth,
  periodEndFor,
  hasClosingSteps,
  skipsPartnerReview,
} from "@/lib/tax/forms";
import { recordWork } from "@/lib/checkin/auto";
import { saveTeam, teamProblem, teamSchema } from "@/lib/clients/team";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { closeTaxClosingTurns, notifyTaxDocsReceived, notifyTaxJobCreated, notifyTaxStageChange, type TaxJobRef } from "@/lib/notifications/tax";
import { CLOSING_STEPS, CLOSING_STEP_LABELS, CLOSING_STEP_ROLES, type ClosingStep, canDoClosingStep, closingStepDone, isClosingRescue } from "@/lib/jobs/stages";
import { settleBillingGroup } from "@/lib/timesheet/billing";
import { formatDate } from "@/lib/deadlines";
import { auditPeriodEnd } from "@/lib/periods/dates";
import { CALENDAR_YEAR_FORMS, ensurePeriod } from "@/lib/periods/service";
import { snapshotTeam } from "@/lib/periods/team";
import { basisOf, cp204DueFor, revisionWindowsFor, type BasisPeriod } from "@/lib/tax/basis";
import { lengthInMonths, spansOf } from "@/lib/periods/span";
import { EARLY_AUDIT_STAGES, readSourceFacts, reconciliationBlock, reconciliationState, RECONCILED_BEFORE_LEAVING, needsPrepReconciliation, stampOf } from "@/lib/tax/reconcile";
import { JOINT_NOW, isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { OPERATIONAL_ROLES, isManagerRole } from "@/lib/roles";
import { newJobBlocked, stillOurClient } from "@/lib/clients/working";
import { canAnswerRevision, canCreateTaxJob, canOpenFormEJobs } from "@/lib/tax/permissions";
import {
  createTaxJobSchema,
  dueDateSchema,
  formESchema,
  revisionAnswerSchema,
  revisionDateSchema,
  taxExtrasSchema,
  taxStageChangeSchema,
} from "@/lib/tax/schema";
import { canViewClient, clientListFilter } from "@/lib/clients/permissions";
import { todayInMyt } from "@/lib/format";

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
  removedAt: true,
  status: true,
  entityType: true,
  services: true,
  fyeDay: true,
  fyeMonth: true,
  ownerId: true,
  managerId: true,
  partnerId: true,
  seniorId: true,
  signingPartners: { select: { partnerId: true } },
  assignedStaff: { select: { staffId: true, retainedForPeriodId: true } },
  jointManagers: JOINT_NOW,
} satisfies Prisma.ClientSelect;

type TeamClient = Prisma.ClientGetPayload<{ select: typeof teamSelect }>;

export function teamOf(client: TeamClient) {
  return {
    ownerId: client.ownerId,
    managerId: client.managerId,
    jointManagerIds: client.jointManagers.map((row) => row.staffId),
    partnerId: client.partnerId,
    seniorId: client.seniorId,
    assignedStaffIds: client.assignedStaff.map((row) => row.staffId),
    signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
  };
}

// The basis period of one company year end, read from its financial periods (a recorded start, or the day after the period before).
export async function basisFor(tx: Tx, clientId: string, end: string): Promise<BasisPeriod> {
  const [client, rows] = await Promise.all([
    tx.client.findUnique({ where: { id: clientId }, select: { incorporationDate: true } }),
    tx.financialPeriod.findMany({ where: { clientId }, select: { id: true, endsOn: true, startsOn: true } }),
  ]);
  const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
  const span = spansOf(rows.map((row) => ({ id: row.id, endsOn: iso(row.endsOn)!, startsOn: iso(row.startsOn) })), iso(client?.incorporationDate ?? null)).find((row) => row.endsOn === end);
  return span ? basisOf(end, span.startsOn, span.months, span.kind) : basisOf(end, null, null, "unknown");
}

function dueFields(form: Parameters<typeof calculateDueDate>[0], periodEnd: string, noticeDate: string | null, override: string | null = null) {
  const calculated = override ?? calculateDueDate(form, periodEnd, noticeDate);
  return { calculatedDueDate: calculated ? asDate(calculated) : null, dueDate: calculated ? asDate(calculated) : null };
}

// The three revise-or-not reminders of a CP204 job. Safe to run again: existing ones are kept.
async function ensureRevisionReminders(tx: Tx, job: { id: string; clientId: string; periodEnd: Date }) {
  const windows = revisionWindowsFor(await basisFor(tx, job.clientId, isoDate(job.periodEnd)));
  const made = await tx.taxRevisionReminder.createMany({
    data: windows.map((window) => ({
      taxJobId: job.id,
      month: window.month,
      opensOn: asDate(window.opensOn),
      calculatedDueOn: asDate(window.dueOn),
      dueOn: asDate(window.dueOn),
    })),
    skipDuplicates: true,
  });
  return made.count;
}

const taxJobRef = (
  job: { id: string; clientId: string; form: Parameters<typeof calculateDueDate>[0]; title: string; periodEnd: Date },
): TaxJobRef => ({
  id: job.id,
  clientId: job.clientId,
  name: `${job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]} (year end ${formatDate(job.periodEnd)})`,
});

// A government extension entered in Settings applies to jobs opened afterwards too.
async function extensionFor(tx: Tx, form: TaxForm, usual: string | null) {
  if (!usual) return {};
  const found = await tx.taxExtension.findUnique({ where: { form_originalDue: { form, originalDue: asDate(usual) } } });
  return found ? { dueDate: found.newDue, dueDateReason: found.reason, dueDateEditedById: found.createdById, dueDateEditedAt: found.createdAt } : {};
}

async function insertJob(
  tx: Tx,
  actor: { id: string },
  client: TeamClient,
  form: Parameters<typeof calculateDueDate>[0],
  year: number,
  title: string,
  noticeDate: string | null = null,
  // A Form C that follows an audit takes that audit's period date, not one worked out from today's year end.
  periodEndOverride: string | null = null,
) {
  const periodEnd = periodEndOverride ?? periodEndFor(form, year, client);
  // A CP204B's date is a closing date (a new one, or the original of an extended period), not a financial period of its own, so it must not create one.
  const periodId = (CALENDAR_YEAR_FORMS as readonly string[]).includes(form) || form === "CP204B" ? null : await ensurePeriod(tx, client.id, periodEnd, "CREATED");
  // CP204 is due 31 days before the first day of its real basis period (LHDN's published examples).
  const cp204Due = form === "CP204" ? cp204DueFor(await basisFor(tx, client.id, periodEnd)) : null;
  const job = await tx.taxJob.create({
    data: {
      clientId: client.id,
      periodId,
      form,
      title,
      periodEnd: asDate(periodEnd),
      noticeDate: noticeDate ? asDate(noticeDate) : null,
      createdById: actor.id,
      // A Form C has no documents step: it starts at drafting.
      ...(form === "FORM_C" && { stage: "PREPARING" as const }),
      eaStatus: form === "FORM_BE" ? "NOT_YET" : null,
      ...dueFields(form, periodEnd, noticeDate, cp204Due),
      ...(await extensionFor(tx, form, cp204Due ?? calculateDueDate(form, periodEnd, noticeDate ?? undefined))),
    },
  });
  if (form === "CP204") await ensureRevisionReminders(tx, job);
  await recordAudit(tx, {
    action: "TAX_JOB_CREATED",
    actorId: actor.id,
    entityType: "TaxJob",
    entityId: job.id,
    changes: {
      client: client.name,
      form: title ? `${TAX_FORM_LABELS[form]}: ${title}` : TAX_FORM_LABELS[form],
      periodEnd,
      noticeDate,
      dueDate: job.dueDate ? isoDate(job.dueDate) : null,
    },
  });
  return job;
}

export async function createTaxJob(actor: Actor, clientId: string, input: unknown, adopter?: import("@/lib/jobs/service").PlanAdopter): Promise<Result> {
  const parsed = createTaxJobSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { form, periodEnd: givenEnd } = parsed.data;
  const year = givenEnd ? Number(givenEnd.slice(0, 4)) : parsed.data.year;
  try {
    return await db.$transaction(async (tx) => {
      const effective = adopter ? await adopter.prepare(tx, input) : input;
      const result = await openTaxJobIn(tx, actor, clientId, effective);
      if (adopter) await adopter.done(tx, result);
      return result;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, fieldErrors: { year: [`${TAX_FORM_LABELS[form]} for ${year} already exists for this client.`] } };
    }
    throw error;
  }
}

// The whole opening, inside the caller's transaction (see openAuditJobIn).
export async function openTaxJobIn(tx: Tx, actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = createTaxJobSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { form, title, noticeDate, periodEnd: givenEnd } = parsed.data;
  const year = givenEnd ? Number(givenEnd.slice(0, 4)) : parsed.data.year;
  {
    {
      await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR UPDATE`;
      const client = await tx.client.findUnique({ where: { id: clientId }, select: teamSelect });
      if (!client) return { ok: false, error: "Client not found." };
      if (!canCreateTaxJob(actor, teamOf(client))) {
        return { ok: false, error: "Only the client's Manager can open a tax job." };
      }
      if (!client.services.includes("TAX")) {
        return { ok: false, error: "This client does not have the Tax service." };
      }
      const blocked = newJobBlocked(client);
      if (blocked) return { ok: false, error: blocked };
      if (form === "FORM_C") {
        // The audit for the same financial period: the one that ends on the Form C's period end, or else the only one for that year.
        const audits = await tx.auditJob.findMany({ where: { clientId, year }, select: { stage: true, period: { select: { endsOn: true } } } });
        const formCEnd = periodEndFor("FORM_C", year, client);
        const audit = audits.find((row) => row.period && row.period.endsOn.toISOString().slice(0, 10) === formCEnd) ?? (audits.length === 1 ? audits[0] : null);
        if (audit && audit.stage !== "PRINTING" && audit.stage !== "DESPATCH") {
          return { ok: false, error: "The Form C job opens by itself when the audit's final review and finalisation is done." };
        }
      }
      const team = teamSchema.safeParse((input as { team?: unknown }).team);
      if (team.success) {
        const problem = await teamProblem(tx, team.data, client);
        if (problem) return { ok: false, error: problem };
      }
      const made = await insertJob(tx, actor, client, form, year, title, noticeDate, givenEnd && !(CALENDAR_YEAR_FORMS as readonly string[]).includes(form) ? givenEnd : null);
      const older = team.success ? await saveTeam(tx, actor.id, clientId, team.data, client, made.periodId) : [];
      // A team chosen when opening is the Manager's deliberate choice for this period; with none chosen, an existing record stands.
      if (made.periodId) await snapshotTeam(tx, clientId, made.periodId, "OPENED", actor.id, { onlyIfNone: !team.success });
      const people = await tx.client.findUniqueOrThrow({ where: { id: clientId }, select: teamSelect });
      await notifyTaxJobCreated(tx, actor.id, { ...taxJobRef(made), name: `${client.name}, ${taxJobRef(made).name}` }, teamOf(people));
      return { ok: true, message: `${TAX_FORM_LABELS[form]} for ${year} created.${older.length > 0 ? ` The team was changed for the company. The previous team stays recorded for the older unfinished period${older.length === 1 ? "" : "s"} (year end ${older.map((d) => d.split("-").reverse().join("/")).join(", ")}).` : ""}` };
    }
  }
}

export async function moveTaxStage(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = taxStageChangeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return applyTaxStageMove(actor, jobId, parsed.data);
}

// Audit Admin finishes the printing and Admin the billing, each with one click and a date, in either
// order. When both are done the job moves to despatch. No hours and no long note.
const stepDateSchema = z
  .string({ error: "Choose the date." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
  .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." });

type TaxClosingJob = Prisma.TaxJobGetPayload<{ include: { client: { select: typeof teamSelect } } }>;

// Records one closing step on the tax job. Shared by the step buttons and by Admin recording a bill, so the
// job is marked the same way either way.
async function recordTaxClosingStep(tx: Prisma.TransactionClient, actor: Actor, job: TaxClosingJob, which: ClosingStep, on: Date, rescueReason?: string): Promise<Result> {
  const jobId = job.id;
  const label = CLOSING_STEP_LABELS[which];
  const dates = { printedAt: which === "PRINTING" ? on : job.printedAt, billedAt: which === "BILL" ? on : job.billedAt };
  const finished = dates.printedAt !== null && dates.billedAt !== null;
  const to = finished ? "DESPATCH" : "PRINTING";
  const progressNote = `${which === "PRINTING" ? "Printing done" : "Bill raised"} on ${formatDate(on)}.${rescueReason ? ` Done by Master Admin for the person responsible: ${rescueReason}` : ""}`;
  const nextAction = finished ? "Client signs and the report is despatched." : which === "PRINTING" ? "Raise the bill." : "Print the report.";
  await tx.taxStageChange.create({
    data: { jobId, fromStage: "PRINTING", toStage: to, byId: actor.id, progressNote, hours: 0, nextAction },
  });
  await tx.taxJob.update({
    where: { id: jobId },
    data: { ...(which === "PRINTING" ? { printedAt: on } : { billedAt: on }), ...(finished ? { stage: "DESPATCH" } : {}) },
  });
  await recordWork(tx, actor, { taxJobId: jobId });
  const ref = { ...taxJobRef(job), name: `${job.client.name}, ${taxJobRef(job).name}` };
  if (finished) {
    await notifyTaxStageChange(tx, actor.id, ref, teamOf(job.client), "DESPATCH");
  } else {
    await closeTaxClosingTurns(tx, jobId, CLOSING_STEP_ROLES[which]);
  }
  await recordAudit(tx, {
    action: "TAX_STAGE_CHANGED",
    actorId: actor.id,
    entityType: "TaxJob",
    entityId: jobId,
    changes: { stage: { from: TAX_STAGE_LABELS.PRINTING, to: TAX_STAGE_LABELS[to] }, hours: 0, progressNote, nextAction, ...(rescueReason ? { masterAdminRescue: rescueReason } : {}) },
  });
  return { ok: true, message: finished ? "Moved to despatch." : `${label.done} recorded. Waiting for the ${which === "PRINTING" ? "billing" : "printing"}.` };
}

// Admin has recorded the invoice for this tax job's bill: the job is marked billed the same day. At Printing and
// billing it counts as the bill step; at any other stage it only keeps the date.
export async function settleTaxJobBilled(tx: Prisma.TransactionClient, actor: Actor, jobId: string, on: Date, rescueReason?: string): Promise<void> {
  const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
  if (!job || job.billedAt) return;
  if (job.stage === "PRINTING") {
    await recordTaxClosingStep(tx, actor, job, "BILL", on, rescueReason);
    return;
  }
  await tx.taxJob.update({ where: { id: jobId }, data: { billedAt: on } });
  await recordAudit(tx, {
    action: "TAX_STAGE_CHANGED",
    actorId: actor.id,
    entityType: "TaxJob",
    entityId: jobId,
    changes: { billedAt: formatDate(on), note: "Marked billed when Admin recorded the invoice.", ...(rescueReason ? { masterAdminRescue: rescueReason } : {}) },
  });
}

const rescueReasonSchema = z.string().trim().min(3, { error: "Say why you are doing this for someone else (at least 3 characters)." }).max(200, { error: "Keep the reason under 200 characters." });

export async function completeTaxAdminStep(actor: Actor, jobId: string, step: unknown, date: unknown, extra: { reason?: unknown; invoiceNo?: unknown } = {}): Promise<Result> {
  const which = CLOSING_STEPS.find((candidate) => candidate === step);
  if (!which) return { ok: false, error: "This is not a printing or billing step." };
  const parsedDate = stepDateSchema.safeParse(date);
  if (!parsedDate.success) return { ok: false, fieldErrors: { date: [parsedDate.error.issues[0].message] } };
  const on = asDate(parsedDate.data);
  const rescue = isClosingRescue(actor.role, which);
  const reason = rescueReasonSchema.safeParse(extra.reason);
  if (rescue && !reason.success) return { ok: false, fieldErrors: { reason: [reason.error.issues[0].message] } };

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    if (job.stage !== "PRINTING") return { ok: false, error: "This job is not at printing and billing." };
    const label = CLOSING_STEP_LABELS[which];
    if (!canDoClosingStep(actor.role, which)) {
      return { ok: false, error: `Only ${which === "PRINTING" ? "Audit Admin" : "Admin"} can record the ${label.title.toLowerCase()}.` };
    }
    if (closingStepDone(which, job)) return { ok: false, error: `The ${label.title.toLowerCase()} is already recorded.` };

    if (which === "BILL") {
      const waiting = await tx.timeBilling.findFirst({ where: { taxJobId: jobId, billedAt: null } });
      if (waiting) {
        if (!rescue) return { ok: false, error: "A bill is waiting for this job on the Billing page. Record it there with its invoice number, and the job is marked billed." };
        return settleBillingGroup(tx, actor, waiting, extra.invoiceNo, reason.success ? reason.data : undefined);
      }
    }
    return recordTaxClosingStep(tx, actor, job, which, on, rescue && reason.success ? reason.data : undefined);
  }, serializable);
}

type TaxStageChangeInput = z.infer<typeof taxStageChangeSchema>;

async function applyTaxStageMove(actor: Actor, jobId: string, change: TaxStageChangeInput): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    if (change.fromStage !== job.stage) {
      return { ok: false, error: "Someone else has moved this job. Refresh to see the latest stage." };
    }
    const team = teamOf(job.client);
    const skip = skipsPartnerReview(job.form, job.client.entityType);
    const check = checkTaxMove(actor, job.stage, team, skip, hasClosingSteps(job.form, job.client.entityType), job.form === "FORM_C", needsMitrs(job.form));
    if (!check.ok) return { ok: false, error: check.reason };
    // A Form C drafted early cannot be approved or submitted until it is reconciled to the final audit. Master Admin is not exempt.
    if (job.earlyDraftAt && RECONCILED_BEFORE_LEAVING.includes(job.stage)) {
      const facts = await readSourceFacts(tx, job);
      const blocked = reconciliationBlock(reconciliationState(job, facts), facts.final);
      if (blocked) return { ok: false, error: blocked };
    }
    // Enterprise and sole proprietor Form B: the hand-over to Manager review records that the figures were reconciled to the books.
    const needsRecon = needsPrepReconciliation(job.form, job.client.entityType, job.stage);
    if (needsRecon && !change.reconciled) return { ok: false, fieldErrors: { reconciled: ["Confirm that the figures were reconciled to the books before sending this for review."] } };
    // Master Admin moving the job for the staff who normally would must say why. It goes on the job and the audit log.
    const rescue = isTaxStageRescue(actor.role, job.stage);
    const rescueReason = rescue ? rescueReasonSchema.safeParse(change.rescueReason) : null;
    if (rescue && rescueReason && !rescueReason.success) return { ok: false, fieldErrors: { rescueReason: [rescueReason.error.issues[0].message] } };
    const rescueText = rescueReason?.success ? rescueReason.data : undefined;
    const reviewNote = change.reviewNote ?? (needsTaxReviewNote(job.stage) && change.noReviewPoints ? NO_REVIEW_POINTS : null);
    if (needsTaxReviewNote(job.stage) && !reviewNote) {
      return { ok: false, fieldErrors: { reviewNote: ["Write a review note, or tick No review points."] } };
    }

    const stageName = (stage: typeof check.to) => taxStageName(stage, job.form, job.client.entityType);
    // Submitting records the day, so it can be tallied with the form. MITRS is a later submission, recorded on its own.
    const submitting = check.to === "FILED";
    const today = todayInMyt();
    const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && value <= today;
    const submittedOn = submitting ? (change.submittedOn ?? "") : "";
    if (submitting && !valid(submittedOn)) return { ok: false, fieldErrors: { submittedOn: ["Enter the date it was submitted, not in the future."] } };
    const progressNote = `${change.progressNote ?? (submitting ? `${TAX_FORM_LABELS[job.form]} submitted.` : `Moved to ${stageName(check.to)}.`)}${rescueText ? ` Moved by Master Admin for the staff responsible: ${rescueText}` : ""}`;
    const time = await logTimeWithMove(tx, actor, { taxJobId: jobId }, submittedOn || today, change.hours, progressNote);
    if (time.error) return { ok: false, fieldErrors: { hours: [time.error] } };
    const nextAction = change.nextAction ?? `Continue at ${stageName(check.to)}`;
    await tx.taxStageChange.create({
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
    await tx.taxJob.update({
      where: { id: jobId },
      data: { stage: check.to, ...(submitting && { submittedOn: asDate(submittedOn), submittedById: actor.id }) },
    });
    if (needsRecon) {
      await tx.taxJob.update({ where: { id: jobId }, data: { reconciledAt: new Date(), reconciledById: actor.id, reconciledNote: "Reconciled to the books (confirmed when sent for Manager review)" } });
      await recordAudit(tx, { action: "TAX_FORM_C_RECONCILED", actorId: actor.id, entityType: "TaxJob", entityId: jobId, changes: { form: job.form, confirmedAtHandover: true } });
    }
    await recordWork(tx, actor, { taxJobId: jobId });
    const billTo = team.managerId ?? team.partnerId;
    if (submitting && job.form === "FORM_E" && billTo && !(await tx.timeBilling.findFirst({ where: { taxJobId: jobId }, select: { id: true } }))) {
      await tx.notification.create({
        data: {
          recipientId: billTo,
          clientId: job.clientId,
          taxJobId: jobId,
          kind: "TIME_TO_BILL",
          message: `${job.client.name}, ${taxJobRef(job).name} is submitted. Include it in the bill.`,
        },
      });
    }
    await notifyTaxStageChange(tx, actor.id, { ...taxJobRef(job), name: `${job.client.name}, ${taxJobRef(job).name}` }, team, check.to, {
      name: stageName(check.to),
      formC: job.form === "FORM_C",
    });
    await recordAudit(tx, {
      action: "TAX_STAGE_CHANGED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: {
        stage: { from: stageName(job.stage), to: stageName(check.to) },
        hours: change.hours,
        progressNote,
        nextAction,
        ...(reviewNote ? { reviewNote } : {}),
        ...(rescueText ? { masterAdminRescue: rescueText } : {}),
        ...(submittedOn ? { submittedOn } : {}),
      },
    });
    const done = submitting ? `Submission recorded for ${formatDate(asDate(submittedOn))}.` : `Moved to ${stageName(check.to)}.`;
    return { ok: true, message: `${done}${time.warning}` };
  }, serializable);
}

// Any staff member sets the due date when the system's calculation is wrong or the
// government postpones it. The calculated date stays on the job and the reason is kept.
const DUE_DATE_REFUSED = "Only the Master Admin changes a tax due date.";

export async function setTaxDueDate(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = dueDateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { dueDate, reason } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, select: { dueDate: true, calculatedDueDate: true } });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (!canChangeDueDate(actor.role)) return { ok: false, error: DUE_DATE_REFUSED };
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
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, select: { dueDate: true, calculatedDueDate: true } });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (!canChangeDueDate(actor.role)) return { ok: false, error: DUE_DATE_REFUSED };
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
    await scopeJob(tx, job);
    if (job.form !== "FORM_BE") return { ok: false, error: "EA and rental statements apply to Form BE only." };
    if (!canViewClient(actor, { ...withJoint(job.client), assignedStaffIds: teamOf(job.client).assignedStaffIds })) {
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

// Opens the Form E job for each client we file for that does not have one yet for `year`.
// A client needs a Form E job when it has staff or an E number (an empty return is still due)
// and the firm files it. Clients that file it themselves get none.
async function createFormEJobs(tx: Tx, year: number, only: { clientId?: string; createdById?: string }) {
  const clients = await tx.client.findMany({
    where: {
      ...(only.clientId ? { id: only.clientId } : {}),
      // A client being struck off or wound up gets no new jobs on its own.
      closureCase: { isNot: { withdrawnAt: null } },
      // An E number means we file, unless the client does it; staff without one need us to be chosen.
      OR: [
        { employerENo: { not: null }, OR: [{ formEService: null }, { formEService: "OURS" }] },
        { hasEmployees: "YES", formEService: "OURS" },
      ],
      status: "ACTIVE",
    },
    select: { ...teamSelect, hasEmployees: true, employerENo: true },
  });
  const existing = await tx.taxJob.findMany({
    where: { form: "FORM_E", periodEnd: asDate(`${year}-12-31`), ...(only.clientId ? { clientId: only.clientId } : {}) },
    select: { clientId: true },
  });
  const have = new Set(existing.map((row) => row.clientId));
  let created = 0;
  // Who the job is recorded as opened by when the company has no Manager, "Sourced by" or Partner: the statutory job is still opened.
  const fallback = await tx.staff.findFirst({ where: { role: "MASTER_ADMIN", active: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  for (const client of clients) {
    if (have.has(client.id) || !formEApplies(client)) continue;
    const openedBy = only.createdById ?? client.managerId ?? client.ownerId ?? client.partnerId ?? fallback?.id;
    if (!openedBy) continue;
    await insertJob(tx, { id: openedBy }, client, "FORM_E", year, "");
    created += 1;
  }
  return created;
}

// A completed audit opens the Form C job for the same year end, so nobody has to remember it. Only for a
// Sdn Bhd we do tax for, with no closure case, and never a second one. Returns true when a job was opened.
export async function openFormCForAudit(tx: Tx, actorId: string, clientId: string, year: number, auditJobId?: string, early = false): Promise<boolean> {
  const client = await tx.client.findFirst({
    where: { id: clientId, entityType: "SDN_BHD", services: { has: "TAX" }, closureCase: { isNot: { withdrawnAt: null } } },
    select: teamSelect,
  });
  if (!client) return false;
  const audit = await tx.auditJob.findFirst({ where: auditJobId ? { id: auditJobId } : { clientId, year }, orderBy: { createdAt: "desc" }, select: { year: true, period: { select: { endsOn: true, basis: true } } } });
  const periodIso = audit ? auditPeriodEnd(audit, client).endsOn : periodEndFor("FORM_C", year, client);
  const periodEnd = asDate(periodIso);
  if (await tx.taxJob.findFirst({ where: { clientId, form: "FORM_C", periodEnd }, select: { id: true } })) return false;
  const made = await insertJob(tx, { id: actorId }, client, "FORM_C", year, "", null, periodIso);
  if (early) await tx.taxJob.update({ where: { id: made.id }, data: { earlyDraftAt: new Date(), earlyDraftById: actorId } });
  if (made.periodId) await snapshotTeam(tx, clientId, made.periodId, "OPENED", actorId, { onlyIfNone: true });
  await notifyTaxJobCreated(tx, actorId, { ...taxJobRef(made), name: `${client.name}, ${taxJobRef(made).name}` }, teamOf(client));
  return true;
}

// Form E fields on the client: whether they have staff, their E number and who files the return.
// Saving them opens this year's Form E job straight away when one is due.
export async function setFormEFields(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = formESchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  // An E number means we file Form E, unless the client is marked as filing it.
  const next = { ...parsed.data, formEService: parsed.data.formEService ?? (parsed.data.employerENo ? ("OURS" as const) : null) };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: { ...teamSelect, hasEmployees: true, formEService: true, employerENo: true },
    });
    if (!client) return { ok: false, error: "Client not found." };
    if (next.formEService && !formEApplies({ hasEmployees: next.hasEmployees, employerENo: next.employerENo })) {
      return {
        ok: false,
        fieldErrors: { formEService: ["Choose Yes for \"Has employees\" or enter an E number before choosing who files Form E."] },
      };
    }
    await tx.client.update({
      where: { id: clientId },
      data: { hasEmployees: next.hasEmployees, formEService: next.formEService, employerENo: next.employerENo },
    });
    await recordAudit(tx, {
      action: "FORM_E_FIELDS_CHANGED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: {
        hasEmployees: { from: client.hasEmployees, to: next.hasEmployees },
        employerENo: { from: client.employerENo, to: next.employerENo },
        formEService: { from: client.formEService, to: next.formEService },
      },
    });
    const year = formEYearToOpen(todayInMyt());
    const opened = year ? await createFormEJobs(tx, year, { clientId, createdById: actor.id }) : 0;
    return {
      ok: true,
      message: opened > 0 ? `Saved. The Form E job for ${year} is open.` : "Saved.",
    };
  }, serializable);
}

// A Manager, Partner or Admin can open the year's Form E jobs by hand (they also open by themselves).
export async function openFormEJobs(actor: Actor, year: number): Promise<Result> {
  if (!canOpenFormEJobs(actor.role)) {
    return { ok: false, error: "Only a Manager, Partner or Admin can open the Form E jobs." };
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, error: "Enter a year from 2000 to 2100." };

  return db.$transaction(async (tx) => {
    const created = await createFormEJobs(tx, year, { createdById: actor.id });
    return {
      ok: true,
      message: created === 0 ? `Every Form E job for ${year} is already open.` : `Opened ${created} Form E job${created === 1 ? "" : "s"} for ${year}.`,
    };
  }, serializable);
}

// The daily job: from 1 February, opens Form E for the year just ended for every client that needs it.
export async function openDueFormEJobs(today = todayInMyt()): Promise<number> {
  const year = formEYearToOpen(today);
  if (!year) return 0;
  return db.$transaction((tx) => createFormEJobs(tx, year, {}), serializable);
}

// ---- CP204: revise or not ----

// Daily: gives every CP204 job that is still running its three reminders (jobs made before
// reminders existed, for example). Returns how many were added.
export async function raiseRevisionReminders(today = todayInMyt()): Promise<number> {
  const jobs = await db.taxJob.findMany({
    where: { form: "CP204", periodEnd: { gte: asDate(today) }, client: { status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } } },
    select: { id: true, clientId: true, periodEnd: true },
  });
  let added = 0;
  for (const job of jobs) added += await db.$transaction((tx) => ensureRevisionReminders(tx, job));
  return added;
}

// Open reminders on the viewer's own clients, from the day they open until answered or until the
// LHDN revision month has passed.
export async function openRevisionReminders(viewer: { id: string; role: Role }, today = todayInMyt()) {
  const filter = clientListFilter(viewer, { mine: true });
  if (!filter || Object.keys(filter).length === 0) return [];
  const rows = await db.taxRevisionReminder.findMany({
    where: {
      status: "OPEN",
      opensOn: { lte: asDate(today) },
      calculatedDueOn: { gte: asDate(addDays(today, -31)) },
      taxJob: { periodEnd: { gte: asDate(today) }, client: { AND: [filter, stillOurClient] } },
    },
    orderBy: { dueOn: "asc" },
    select: {
      id: true,
      month: true,
      dueOn: true,
      calculatedDueOn: true,
      taxJobId: true,
      taxJob: { select: { client: { select: { name: true } } } },
    },
  });
  // Still open until the end of the revision month.
  return rows.filter((row) => endOfMonthOf(isoDate(row.calculatedDueOn)) >= today);
}

// Records what happened in a revision month: no change, or revised and the day it was submitted. A revision
// is kept as a submitted CP204A job, so it is listed with the other submissions.
export async function answerRevisionReminder(actor: Actor, reminderId: string, input: unknown): Promise<Result> {
  const parsed = revisionAnswerSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { answer } = parsed.data;
  if (!canAnswerRevision(actor.role)) return { ok: false, error: "You cannot answer this reminder." };
  const revised = answer === "REVISED";
  const submittedOn = revised ? (parsed.data.submittedOn ?? "") : "";
  if (revised && !(/^\d{4}-\d{2}-\d{2}$/.test(submittedOn) && !Number.isNaN(Date.parse(submittedOn)) && submittedOn <= todayInMyt())) {
    return { ok: false, fieldErrors: { submittedOn: ["Enter the date it was submitted, not in the future."] } };
  }
  const hours = revised ? Number(parsed.data.hours || 0) : 0;
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) return { ok: false, fieldErrors: { hours: ["Enter the hours spent."] } };

  return db.$transaction(async (tx): Promise<Result> => {
    const reminder = await tx.taxRevisionReminder.findUnique({
      where: { id: reminderId },
      include: { taxJob: { include: { client: { select: teamSelect } } } },
    });
    if (!reminder) return { ok: false, error: "Reminder not found." };
    // One marked revised before dates were kept can still have its date typed in.
    const undated = reminder.status === "REVISED" && !reminder.submittedOn && revised;
    if (reminder.status !== "OPEN" && !undated) return { ok: false, error: "This reminder has already been answered." };

    let warning = "";
    if (revised) {
      const title = `${ordinalMonth(reminder.month)} revision`;
      const have = await tx.taxJob.findFirst({
        where: { clientId: reminder.taxJob.clientId, form: "CP204A", periodEnd: reminder.taxJob.periodEnd, title },
        select: { id: true },
      });
      const revision =
        have ?? (await insertJob(tx, actor, reminder.taxJob.client, "CP204A", reminder.taxJob.periodEnd.getUTCFullYear(), title));
      const time = await logTimeWithMove(tx, actor, { taxJobId: revision.id }, submittedOn, hours, "CP204 revision submitted.");
      // Thrown, so the job just opened is not kept without its date.
      if (time.error) throw new RefusedTime(time.error);
      warning = time.warning;
      await tx.taxJob.update({ where: { id: revision.id }, data: { stage: "DONE", submittedOn: asDate(submittedOn), submittedById: actor.id } });
    }
    await tx.taxRevisionReminder.update({
      where: { id: reminderId },
      data: { status: answer, answeredById: actor.id, answeredAt: new Date(), ...(revised && { submittedOn: asDate(submittedOn) }) },
    });
    await recordAudit(tx, {
      action: "CP204_REMINDER_ANSWERED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: reminder.taxJobId,
      changes: { month: reminder.month, answer, ...(revised && { submittedOn }) },
    });
    return { ok: true, message: revised ? `Revision recorded for ${formatDate(asDate(submittedOn))}.${warning}` : "Marked as no change." };
  }, serializable).catch((error: unknown): Result => {
    if (error instanceof RefusedTime) return { ok: false, fieldErrors: { hours: [error.message] } };
    throw error;
  });
}

class RefusedTime extends Error {}

// The date the firm wants the client's answer by. Staff may move it; it never changes the LHDN window.
export async function setRevisionDueDate(actor: Actor, reminderId: string, input: unknown): Promise<Result> {
  const parsed = revisionDateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { dueOn } = parsed.data;
  if (!canAnswerRevision(actor.role)) return { ok: false, error: "You cannot change this date." };

  return db.$transaction(async (tx) => {
    const reminder = await tx.taxRevisionReminder.findUnique({ where: { id: reminderId } });
    if (!reminder) return { ok: false, error: "Reminder not found." };
    if (reminder.status !== "OPEN") return { ok: false, error: "This reminder has already been answered." };
    // An earlier target date also brings the reminder forward, so it is seen a month ahead.
    const earliest = addDays(dueOn, -30);
    const opensOn = isoDate(reminder.opensOn) > earliest ? earliest : isoDate(reminder.opensOn);
    await tx.taxRevisionReminder.update({ where: { id: reminderId }, data: { dueOn: asDate(dueOn), opensOn: asDate(opensOn) } });
    await recordAudit(tx, {
      action: "CP204_REMINDER_DATE_CHANGED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: reminder.taxJobId,
      changes: { month: reminder.month, from: isoDate(reminder.dueOn), to: dueOn },
    });
    return { ok: true, message: "Saved." };
  }, serializable);
}

// ---- Documents received ----

// Whoever records documents received ticks that the client's documents are in; the supervising Manager is told.
// Taking the tick off is allowed too, in case it was ticked by mistake, and tells no one.
export async function setTaxDocsReceived(actor: Actor, jobId: string, received: boolean): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    if (!canRecordDocuments(actor, job.client)) {
      return { ok: false, error: "Only the client's Manager, person in charge, assigned staff and Admin roles record documents received." };
    }
    if (received === Boolean(job.docsReceivedAt)) {
      return { ok: true, message: received ? "Already marked received." : "Already not marked received." };
    }
    await tx.taxJob.update({
      where: { id: jobId },
      data: received ? { docsReceivedAt: new Date(), docsReceivedById: actor.id } : { docsReceivedAt: null, docsReceivedById: null },
    });
    if (received) {
      await notifyTaxDocsReceived(tx, actor.id, { ...taxJobRef(job), name: `${job.client.name}, ${taxJobRef(job).name}` }, teamOf(job.client));
    }
    await recordAudit(tx, {
      action: "TAX_DOCS_RECEIVED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: { received },
    });
    return { ok: true, message: received ? "Marked documents received. The Manager has been told." : "Marked not received." };
  }, serializable);
}

// The Manager or Audit Admin corrects a submission date, or types in one recorded by hand before.
// It records the date only: no time is logged.
export async function setSubmittedDate(actor: Actor, jobId: string, date: unknown): Promise<Result> {
  const parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && date <= todayInMyt() ? date : null;
  if (!parsed) return { ok: false, fieldErrors: { date: ["Enter the date it was submitted, not in the future."] } };

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({
      where: { id: jobId },
      select: { stage: true, submittedOn: true, client: { select: { managerId: true, jointManagers: JOINT_NOW } } },
    });
    if (!job) return { ok: false, error: "Tax job not found." };
    if (!canSetSubmittedDate(actor, withJoint(job.client))) return { ok: false, error: "Only the client's Manager or Audit Admin can change the submission date." };
    if (!SUBMITTED_STAGES.includes(job.stage)) return { ok: false, error: "This form has not been submitted yet." };
    await tx.taxJob.update({ where: { id: jobId }, data: { submittedOn: asDate(parsed), submittedById: actor.id } });
    await recordAudit(tx, {
      action: "TAX_SUBMISSION_DATE_SET",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: { submittedOn: { from: job.submittedOn ? isoDate(job.submittedOn) : null, to: parsed } },
    });
    return { ok: true, message: "Submission date saved." };
  }, serializable);
}

// The day the client paid the tax, recorded by the people who record its documents. An empty date clears it.
export async function setTaxPaidDate(actor: Actor, jobId: string, date: unknown): Promise<Result> {
  const value = typeof date === "string" ? date : "";
  if (value && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && value <= todayInMyt())) {
    return { ok: false, fieldErrors: { date: ["Enter the date it was paid, not in the future."] } };
  }

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, select: { form: true, taxPaidOn: true, periodId: true, client: { select: teamSelect } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    await scopeJob(tx, job);
    if (!canRecordDocuments(actor, job.client)) {
      return { ok: false, error: "Only the client's Manager, person in charge, assigned staff and Admin roles record the payment date." };
    }
    if (!recordsTaxPaid(job.form)) return { ok: false, error: "There is no tax payment to record on this form." };
    await tx.taxJob.update({ where: { id: jobId }, data: { taxPaidOn: value ? asDate(value) : null } });
    await recordAudit(tx, {
      action: "TAX_PAID_DATE_SET",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: jobId,
      changes: { taxPaidOn: { from: job.taxPaidOn ? isoDate(job.taxPaidOn) : null, to: value || null } },
    });
    return { ok: true, message: value ? "Tax paid date saved." : "Tax paid date cleared." };
  }, serializable);
}


// ---- Early Form C drafting, and the reconciliation to the final audit ----

const formCPeople = (client: TeamClient) => ({ ...withJoint(client), assignedStaffIds: client.assignedStaff.map((row) => row.staffId) });
// Who may start or reconcile an early Form C: the client's Managers, the person in charge, and the assigned staff.
const mayDraftFormC = (actor: Actor, client: TeamClient): boolean => {
  const people = formCPeople(client);
  if (isManagerRole(actor.role)) return isManagerOf(actor.id, people);
  return OPERATIONAL_ROLES.includes(actor.role) && (people.seniorId === actor.id || people.assignedStaffIds.includes(actor.id));
};

export async function startEarlyFormC(actor: Actor, auditJobId: string): Promise<Result> {
  try {
    return await db.$transaction(async (tx) => {
      const audit = await tx.auditJob.findUnique({ where: { id: auditJobId }, select: { id: true, clientId: true, year: true, stage: true, periodId: true, period: { select: { endsOn: true, basis: true } }, client: { select: teamSelect } } });
      if (!audit) return { ok: false, error: "Audit job not found." };
      await scopeJob(tx, audit);
      if (!mayDraftFormC(actor, audit.client)) return { ok: false, error: "Only the client's Manager, the person in charge or the assigned staff can start the Form C draft." };
      if (!audit.stage || !EARLY_AUDIT_STAGES.includes(audit.stage)) return { ok: false, error: "A Form C draft can be started early only while the audit is in final review. Otherwise it opens by itself when the audit is final." };
      const client = audit.client;
      if (client.entityType !== "SDN_BHD" || !client.services.includes("TAX")) return { ok: false, error: "Only a Sdn Bhd client with the Tax service has a Form C." };
      const periodIso = auditPeriodEnd(audit, client).endsOn;
      const existing = await tx.taxJob.findFirst({ where: { clientId: audit.clientId, form: "FORM_C", periodEnd: asDate(periodIso) }, select: { id: true } });
      if (existing) return { ok: true, message: "The Form C for this period is already open. Nothing was created.", id: existing.id } as Result;
      const made = await openFormCForAudit(tx, actor.id, audit.clientId, audit.year, audit.id, true);
      if (!made) return { ok: false, error: "The Form C could not be opened for this client (check the Tax service and any closure case)." };
      const job = await tx.taxJob.findFirstOrThrow({ where: { clientId: audit.clientId, form: "FORM_C", periodEnd: asDate(periodIso) }, select: { id: true } });
      await recordAudit(tx, { action: "TAX_FORM_C_EARLY_OPENED", actorId: actor.id, entityType: "TaxJob", entityId: job.id, changes: { auditJobId: audit.id, auditStage: audit.stage, periodEnd: periodIso } });
      return { ok: true, message: "Form C draft started on provisional information. It must be reconciled to the final audit before it is approved or submitted.", id: job.id } as Result;
    }, serializable);
  } catch (error) {
    // Two people pressing at once: one job exists, whoever came second sees it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) return { ok: true, message: "The Form C for this period is already open. Nothing was created." };
    throw error;
  }
}

export async function reconcileFormC(actor: Actor, jobId: string, note: unknown): Promise<Result> {
  const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job || job.form !== "FORM_C") return { ok: false, error: "Form C job not found." };
    await scopeJob(tx, job);
    if (!mayDraftFormC(actor, job.client)) return { ok: false, error: "Only the client's Manager, the person in charge or the assigned staff can reconcile the Form C." };
    if (!job.earlyDraftAt) return { ok: false, error: "This Form C was opened after the audit was final, so no reconciliation is needed." };
    const facts = await readSourceFacts(tx, job);
    if (!facts.final) return { ok: false, error: "The audit is not final yet (it must have passed finalisation). Reconcile once the audit reaches printing." };
    await tx.taxJob.update({ where: { id: jobId }, data: { reconciledAt: new Date(), reconciledById: actor.id, reconciledStamp: stampOf(facts), reconciledNote: text || null } });
    await recordAudit(tx, { action: "TAX_FORM_C_RECONCILED", actorId: actor.id, entityType: "TaxJob", entityId: jobId, changes: { note: text || null, wasStale: reconciliationState(job, facts) === "STALE" } });
    return { ok: true, message: "Reconciled to the final audit. If the audit or its sales figure changes, this will need doing again." };
  }, serializable);
}


// ---- Basis period confirmation (short, long or combined periods) ----

// The basis period a job really uses: the one an authorised person confirmed, or else the company's accounting period.
export async function effectiveBasis(tx: Tx, job: { clientId: string; periodEnd: Date; basisStart: Date | null; basisEnd: Date | null; basisYa: number | null }): Promise<BasisPeriod> {
  if (job.basisStart && job.basisEnd) {
    const start = isoDate(job.basisStart);
    const end = isoDate(job.basisEnd);
    const months = lengthInMonths(start, end);
    const base = basisOf(end, start, months, months < 12 ? "short" : months > 12 ? "long" : "normal");
    return { ...base, ya: job.basisYa ?? base.ya, exceptional: true, reasons: [`Confirmed by an authorised person: ${months} months from ${start} to ${end}.`] };
  }
  return basisFor(tx, job.clientId, isoDate(job.periodEnd));
}

const confirmSchema = z.object({
  note: z.string().trim().min(3, { error: "Say what you relied on, for example the ruling or the LHDN letter (at least 3 characters)." }).max(500),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => v || null),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => v || null),
  ya: z.coerce.number().int().min(2000).max(2100).optional().or(z.literal("").transform(() => undefined)),
});

// An authorised person confirms the dates of a CP204, CP204A, CP204B or Form C job whose basis period is short, long or combined with
// another accounting period. They may record the actual tax basis period and YA. The system does not decide the tax treatment, creates
// no other return, and stores no amounts. For CP204 the deadline and the unanswered revision reminders follow the confirmed start.
export async function confirmBasisPeriod(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = confirmSchema.safeParse(typeof input === "string" ? { note: input } : input);
  if (!parsed.success) return invalid(parsed.error);
  const { note, start, end, ya } = parsed.data;
  if ((start && !end) || (!start && end)) return { ok: false, fieldErrors: { start: ["Give both the start and the end of the basis period, or neither."] } };
  if (start && end && (start >= end || lengthInMonths(start, end) > 36)) return { ok: false, fieldErrors: { start: ["The start must be before the end, and the period no longer than 36 months."] } };
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: jobId }, include: { client: { select: teamSelect } } });
    if (!job || !["FORM_C", "CP204", "CP204A", "CP204B"].includes(job.form)) return { ok: false, error: "This job has no basis period to confirm." };
    await scopeJob(tx, job);
    const people = withJoint(job.client);
    const ownPartner = actor.role === "PARTNER" && (job.client.partnerId === actor.id || job.client.signingPartners.some((row) => row.partnerId === actor.id));
    const allowed = actor.role === "MASTER_ADMIN" || ownPartner || (isManagerRole(actor.role) && isManagerOf(actor.id, people));
    if (!allowed) return { ok: false, error: "Only the client's Manager, the client's Partner or a signing partner, or the Master Admin confirms a basis period." };
    const current = await effectiveBasis(tx, job);
    if (!current.exceptional && !start) return { ok: false, error: "The basis period is a normal 12 months. Nothing to confirm." };
    const data: Prisma.TaxJobUpdateInput = { basisConfirmedAt: new Date(), basisConfirmedById: actor.id, basisConfirmedNote: note };
    if (start && end) Object.assign(data, { basisStart: asDate(start), basisEnd: asDate(end), basisYa: ya ?? Number(end.slice(0, 4)) });
    else if (ya) Object.assign(data, { basisYa: ya });
    await tx.taxJob.update({ where: { id: jobId }, data });
    const after = await tx.taxJob.findUniqueOrThrow({ where: { id: jobId } });
    const basis = await effectiveBasis(tx, after);
    // CP204 follows the confirmed start. A date someone changed by hand, or an announced extension, is left alone.
    if (after.form === "CP204" && start && basis.start) {
      const calculated = cp204DueFor(basis);
      if (calculated) await tx.taxJob.update({ where: { id: jobId }, data: { calculatedDueDate: asDate(calculated), ...(after.dueDateEditedAt ? {} : { dueDate: asDate(calculated) }) } });
      const reminders = await tx.taxRevisionReminder.findMany({ where: { taxJobId: jobId } });
      const windows = revisionWindowsFor(basis);
      for (const row of reminders) {
        const w = windows.find((x) => x.month === row.month);
        if (row.status === "OPEN" && w && row.dueOn.getTime() === row.calculatedDueOn.getTime()) await tx.taxRevisionReminder.update({ where: { id: row.id }, data: { opensOn: asDate(w.opensOn), calculatedDueOn: asDate(w.dueOn), dueOn: asDate(w.dueOn) } });
      }
      await tx.taxRevisionReminder.createMany({ data: windows.filter((w) => !reminders.some((r) => r.month === w.month)).map((w) => ({ taxJobId: jobId, month: w.month, opensOn: asDate(w.opensOn), calculatedDueOn: asDate(w.dueOn), dueOn: asDate(w.dueOn) })), skipDuplicates: true });
    }
    await recordAudit(tx, { action: "TAX_BASIS_CONFIRMED", actorId: actor.id, entityType: "TaxJob", entityId: jobId, changes: { ya: basis.ya, start: basis.start, end: basis.end, months: basis.months, note } });
    return { ok: true, message: "Basis period confirmed." };
  }, serializable);
}
