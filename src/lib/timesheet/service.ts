import { jobFyLabel } from "@/lib/periods/label";
import { scopeJob } from "@/lib/periods/on-job";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { JOINT_NOW, withJoint } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { diffFields, recordAudit } from "@/lib/audit";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import { COUNTS } from "@/lib/counts/kinds";
import type { FormState } from "@/lib/form-state";
import type { TaxForm } from "@/generated/prisma/enums";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { formatDate } from "@/lib/deadlines";
import { type BillingTarget, lockedUpTo } from "@/lib/timesheet/billing";
import {
  CATEGORY_LABELS,
  JOB_CATEGORIES,
  canCoverFirmJobs,
  isAssignedToClient,
  timesheetCategories,
} from "@/lib/timesheet/permissions";
import { MAX_HOURS_PER_DAY, type TimesheetEntryInput, timesheetEntrySchema } from "@/lib/timesheet/schema";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

function invalid(error: z.ZodError): Result {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors };
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const LOCKED = "This job's timesheet is locked.";
// New time is not logged to a company taken off the listing. Entries already made can still be corrected.
const REMOVED = "This company has been removed from the listing, so no new time can be logged to its jobs.";
const NOT_ASSIGNED = "You can only log Work or Overtime to jobs you are assigned to.";

// Says so if the day falls in time the Manager has locked on this job.
async function sentForBilling(tx: Tx, target: BillingTarget, date: Date): Promise<string | null> {
  const upTo = await lockedUpTo(tx, target);
  return upTo && date <= upTo ? `Time up to ${formatDate(upTo)} on this job is locked. Ask the Manager to unlock it.` : null;
}

// The job's display name, or an error if the actor may not log time to it.
// Work and Overtime go only to jobs the person is assigned to. Managers, Partners and
// Admin may cover another file when they say so ("Include all firm jobs").
async function loggableJob(
  tx: Tx,
  actor: Actor,
  jobId: string,
  includeAllFirm: boolean,
  date: Date,
  category: TimesheetEntryInput["category"],
  isNew: boolean,
): Promise<{ name: string } | { error: string }> {
  const job = await tx.auditJob.findUnique({
    where: { id: jobId },
    include: { client: { include: { assignedStaff: true, signingPartners: true, jointManagers: JOINT_NOW } } },
  });
  if (!job) return { error: "Job not found." };
  await scopeJob(tx, job);
  if (isNew && job.client.removedAt) return { error: REMOVED };
  const assigned = isAssignedToClient(actor.id, {
    ...withJoint(job.client),
    assignedStaffIds: job.client.assignedStaff.map((row) => row.staffId),
    signingPartnerIds: job.client.signingPartners.map((row) => row.partnerId),
  });
  if (!assigned && !(includeAllFirm && canCoverFirmJobs(actor.role))) {
    return { error: NOT_ASSIGNED };
  }
  const count = COUNTS.find((item) => item.category === category);
  if (count && !job[count.flag]) return { error: `This job does not need a ${count.label.toLowerCase()}.` };
  if (job.timesheetLock !== "OPEN") return { error: LOCKED };
  const sent = await sentForBilling(tx, { jobId }, date);
  if (sent) return { error: sent };
  return { name: `${job.client.name} · ${await jobFyLabel(tx, jobId)}` };
}

// The same assignment and lock rules for a tax job.
async function loggableTaxJob(
  tx: Tx,
  actor: Actor,
  taxJobId: string,
  includeAllFirm: boolean,
  date: Date,
  isNew: boolean,
): Promise<{ name: string } | { error: string }> {
  const job = await tx.taxJob.findUnique({
    where: { id: taxJobId },
    include: { client: { include: { assignedStaff: true, signingPartners: true, jointManagers: JOINT_NOW } } },
  });
  if (!job) return { error: "Job not found." };
  await scopeJob(tx, job);
  if (isNew && job.client.removedAt) return { error: REMOVED };
  const assigned = isAssignedToClient(actor.id, {
    ...withJoint(job.client),
    assignedStaffIds: job.client.assignedStaff.map((row) => row.staffId),
    signingPartnerIds: job.client.signingPartners.map((row) => row.partnerId),
  });
  if (!assigned && !(includeAllFirm && canCoverFirmJobs(actor.role))) {
    return { error: NOT_ASSIGNED };
  }
  if (job.timesheetLock !== "OPEN") return { error: LOCKED };
  const sent = await sentForBilling(tx, { taxJobId }, date);
  if (sent) return { error: sent };
  return { name: `${job.client.name} · ${taxJobName(job)}` };
}

const taxJobName = (job: { form: TaxForm; title: string; periodEnd: Date }) =>
  `${job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]} ${job.periodEnd.getUTCFullYear()}`;

// Checks shared by add and update; returns the job name for the audit trail.
async function checkEntry(
  tx: Tx,
  actor: Actor,
  entry: TimesheetEntryInput,
  excludeId?: string,
): Promise<{ jobName: string | null } | Result> {
  if (!timesheetCategories(actor.role).includes(entry.category)) {
    return { ok: false, fieldErrors: { category: [`You cannot log ${CATEGORY_LABELS[entry.category]} time.`] } };
  }

  let jobName: string | null = null;
  if (entry.jobId && JOB_CATEGORIES.includes(entry.category)) {
    const job = await loggableJob(tx, actor, entry.jobId, entry.includeAllFirm, entry.date, entry.category, !excludeId);
    if ("error" in job) return { ok: false, fieldErrors: { jobId: [job.error] } };
    jobName = job.name;
  }
  if (entry.taxJobId && JOB_CATEGORIES.includes(entry.category)) {
    const job = await loggableTaxJob(tx, actor, entry.taxJobId, entry.includeAllFirm, entry.date, !excludeId);
    if ("error" in job) return { ok: false, fieldErrors: { jobId: [job.error] } };
    jobName = job.name;
  }

  const logged = await tx.timesheetEntry.aggregate({
    where: { staffId: actor.id, date: entry.date, ...(excludeId ? { id: { not: excludeId } } : {}) },
    _sum: { hours: true },
  });
  const loggedHundredths = Math.round(Number(logged._sum.hours ?? 0) * 100);
  if (loggedHundredths + Math.round(entry.hours * 100) > MAX_HOURS_PER_DAY * 100) {
    const left = Math.max(0, MAX_HOURS_PER_DAY * 100 - loggedHundredths) / 100;
    return { ok: false, fieldErrors: { hours: [`Only ${left} more hours can be logged on this day.`] } };
  }
  return { jobName };
}

// The fields stored on the entry (includeAllFirm only widens the job check).
function columns(entry: TimesheetEntryInput) {
  const { date, category, jobId, taxJobId, hours, note, aiAssisted } = entry;
  return { date, category, jobId, taxJobId, hours, note, aiAssisted };
}

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

// Time typed while moving or submitting a job is put on the person's own timesheet, so it is entered once.
// `error` stops the move before anything is saved. Someone who moves a job they are not assigned to (Audit
// Admin at Documents received) still moves it, and `warning` says the hours are not on their timesheet.
// Roles with no timesheet are left alone.
export async function logTimeWithMove(
  tx: Tx,
  actor: Actor,
  target: { jobId: string } | { taxJobId: string },
  date: string,
  hours: number,
  note: string,
): Promise<{ error?: string; warning: string }> {
  const categories = timesheetCategories(actor.role);
  if (!hours || categories.length === 0) return { warning: "" };
  // Audit Administrative keeps admin and training time only, so job hours are not logged.
  if (!categories.includes("WORK")) return { warning: " The hours were not added to your timesheet: it keeps Admin and Training time only." };
  if (Math.round(hours * 100) % 25 !== 0) return { error: "Enter hours in quarters, such as 1.25.", warning: "" };
  const entry: TimesheetEntryInput = {
    date: new Date(`${date}T00:00:00Z`),
    category: "WORK",
    jobId: "jobId" in target ? target.jobId : null,
    taxJobId: "taxJobId" in target ? target.taxJobId : null,
    hours,
    note,
    aiAssisted: false,
    includeAllFirm: false,
    submissionId: undefined,
  };
  const check = await checkEntry(tx, actor, entry);
  if ("ok" in check) {
    const why = check.ok ? "" : (Object.values(check.fieldErrors ?? {}).flat()[0] ?? check.error ?? "The time could not be logged.");
    if (why === NOT_ASSIGNED) return { warning: " The hours were not added to your timesheet: you are not assigned to this client." };
    return { error: why, warning: "" };
  }
  const created = await tx.timesheetEntry.create({ data: { ...columns(entry), staffId: actor.id } });
  await recordAudit(tx, {
    action: "TIMESHEET_ENTRY_ADDED",
    actorId: actor.id,
    entityType: "TimesheetEntry",
    entityId: created.id,
    changes: { date, job: check.jobName, category: CATEGORY_LABELS.WORK, hours, note },
  });
  return { warning: "" };
}

export async function addTimesheetEntry(actor: Actor, input: unknown): Promise<Result> {
  if (timesheetCategories(actor.role).length === 0) {
    return { ok: false, error: "Your role does not keep a timesheet." };
  }
  const parsed = timesheetEntrySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const entry = parsed.data;

  try {
  return await db.$transaction(async (tx) => {
    // The same form sent twice (a double click, a retry) saves one entry. A new entry has a new token, so two
    // genuine entries of the same hours are still allowed.
    if (entry.submissionId) {
      const done = await tx.timesheetEntry.findFirst({ where: { staffId: actor.id, submissionToken: entry.submissionId }, select: { id: true } });
      if (done) return { ok: true, message: `Logged ${entry.hours} hours.` };
    }
    const check = await checkEntry(tx, actor, entry);
    if ("ok" in check) return check;

    const created = await tx.timesheetEntry.create({ data: { ...columns(entry), staffId: actor.id, submissionToken: entry.submissionId ?? null } });
    if (JOB_CATEGORIES.includes(entry.category)) {
      if (entry.jobId) await recordWork(tx, actor, { auditJobId: entry.jobId });
      if (entry.taxJobId) await recordWork(tx, actor, { taxJobId: entry.taxJobId });
    }
    await recordAudit(tx, {
      action: "TIMESHEET_ENTRY_ADDED",
      actorId: actor.id,
      entityType: "TimesheetEntry",
      entityId: created.id,
      changes: {
        date: isoDate(entry.date),
        job: check.jobName,
        category: CATEGORY_LABELS[entry.category],
        hours: entry.hours,
        aiAssisted: entry.aiAssisted,
        note: entry.note,
      },
    });
    return { ok: true, message: `Logged ${entry.hours} hours.` };
  }, serializable);
  } catch (error) {
    // Two copies of the same form arrived together: the second finds the first already saved.
    if (entry.submissionId && error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
      const saved = await db.timesheetEntry.findFirst({ where: { staffId: actor.id, submissionToken: entry.submissionId }, select: { id: true } });
      if (saved) return { ok: true, message: `Logged ${entry.hours} hours.` };
    }
    throw error;
  }
}

export async function updateTimesheetEntry(actor: Actor, entryId: string, input: unknown): Promise<Result> {
  const parsed = timesheetEntrySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const entry = parsed.data;

  return db.$transaction(async (tx) => {
    const existing = await tx.timesheetEntry.findUnique({
      where: { id: entryId },
      include: {
        job: { include: { client: { select: { name: true } } } },
        taxJob: { include: { client: { select: { name: true } } } },
      },
    });
    if (!existing || existing.staffId !== actor.id) {
      return { ok: false, error: "You can only change your own timesheet entries." };
    }
    if (existing.job && existing.job.timesheetLock !== "OPEN") return { ok: false, error: LOCKED };
    if (existing.taxJob && existing.taxJob.timesheetLock !== "OPEN") return { ok: false, error: LOCKED };
    const target = existing.jobId ? { jobId: existing.jobId } : existing.taxJobId ? { taxJobId: existing.taxJobId } : null;
    const sent = target ? await sentForBilling(tx, target, existing.date) : null;
    if (sent) return { ok: false, error: sent };
    const check = await checkEntry(tx, actor, entry, entryId);
    if ("ok" in check) return check;

    await tx.timesheetEntry.update({ where: { id: entryId }, data: columns(entry) });
    const before = {
      date: isoDate(existing.date),
      job: existing.job
        ? `${existing.job.client.name} · ${await jobFyLabel(tx, existing.job.id)}`
        : existing.taxJob
          ? `${existing.taxJob.client.name} · ${taxJobName(existing.taxJob)}`
          : null,
      category: CATEGORY_LABELS[existing.category],
      hours: Number(existing.hours),
      aiAssisted: existing.aiAssisted,
      note: existing.note,
    };
    const after = {
      date: isoDate(entry.date),
      job: check.jobName,
      category: CATEGORY_LABELS[entry.category],
      hours: entry.hours,
      aiAssisted: entry.aiAssisted,
      note: entry.note,
    };
    const changes = diffFields(before, after, ["date", "job", "category", "hours", "aiAssisted", "note"]);
    if (Object.keys(changes).length > 0) {
      await recordAudit(tx, {
        action: "TIMESHEET_ENTRY_UPDATED",
        actorId: actor.id,
        entityType: "TimesheetEntry",
        entityId: entryId,
        changes,
      });
    }
    return { ok: true, message: "Entry updated." };
  }, serializable);
}

export async function removeTimesheetEntry(actor: Actor, entryId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const existing = await tx.timesheetEntry.findUnique({
      where: { id: entryId },
      include: {
        job: { include: { client: { select: { name: true } } } },
        taxJob: { include: { client: { select: { name: true } } } },
      },
    });
    if (!existing || existing.staffId !== actor.id) {
      return { ok: false, error: "You can only remove your own timesheet entries." };
    }
    if (existing.job && existing.job.timesheetLock !== "OPEN") return { ok: false, error: LOCKED };
    if (existing.taxJob && existing.taxJob.timesheetLock !== "OPEN") return { ok: false, error: LOCKED };
    const target = existing.jobId ? { jobId: existing.jobId } : existing.taxJobId ? { taxJobId: existing.taxJobId } : null;
    const sent = target ? await sentForBilling(tx, target, existing.date) : null;
    if (sent) return { ok: false, error: sent };

    await tx.timesheetEntry.delete({ where: { id: entryId } });
    await recordAudit(tx, {
      action: "TIMESHEET_ENTRY_REMOVED",
      actorId: actor.id,
      entityType: "TimesheetEntry",
      entityId: entryId,
      changes: {
        date: isoDate(existing.date),
        job: existing.job
        ? `${existing.job.client.name} · ${await jobFyLabel(tx, existing.job.id)}`
        : existing.taxJob
          ? `${existing.taxJob.client.name} · ${taxJobName(existing.taxJob)}`
          : null,
        category: CATEGORY_LABELS[existing.category],
        hours: Number(existing.hours),
        note: existing.note,
      },
    });
    return { ok: true, message: "Entry removed." };
  }, serializable);
}

