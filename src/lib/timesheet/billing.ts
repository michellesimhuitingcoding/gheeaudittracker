import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { BILLING_ROLES } from "@/lib/jobs/stages";
import type { FormState } from "@/lib/form-state";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { formatRinggit } from "@/lib/timecost/timecost";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";
import { canAdvanceLock } from "@/lib/timesheet/lock";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

export type BillingTarget = { jobId: string } | { taxJobId: string };

const entityOf = (target: BillingTarget) =>
  "jobId" in target ? { entityType: "AuditJob", entityId: target.jobId } : { entityType: "TaxJob", entityId: target.taxJobId };

// The job with the people who settle its bill, and a short name for it.
async function findJob(tx: Tx, target: BillingTarget) {
  const select = {
    clientId: true,
    timesheetLock: true,
    timeLockedTo: true,
    client: { select: { managerId: true, partnerId: true } },
  } as const;
  if ("jobId" in target) {
    const job = await tx.auditJob.findUnique({ where: { id: target.jobId }, select: { ...select, year: true } });
    return job && { ...job, name: `FY ${job.year}` };
  }
  const job = await tx.taxJob.findUnique({ where: { id: target.taxJobId }, select: { ...select, form: true, title: true, periodEnd: true } });
  return job && { ...job, name: `${job.title || TAX_FORM_LABELS[job.form]} (year end ${formatDate(job.periodEnd)})` };
}

// The last day whose time on this job the Manager has locked, if any.
export async function lockedUpTo(tx: Tx, target: BillingTarget): Promise<Date | null> {
  return (await findJob(tx, target))?.timeLockedTo ?? null;
}

// The client's Manager or Partner locks the job's time up to today while they settle the bill, and can
// unlock it again if the staff need to change an entry. Later days always stay open.
export async function setTimeLock(actor: Actor, target: BillingTarget, locked: boolean, now = new Date()): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await findJob(tx, target);
    if (!job) return { ok: false, error: "Job not found." };
    if (!canAdvanceLock(actor, job.client, "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can lock or unlock the time." };
    }
    // A job closed under the old whole-job lock is opened again by Unlock.
    if (locked && job.timesheetLock !== "OPEN") return { ok: false, error: "Unlock the timesheet first." };

    const to = locked ? new Date(`${todayInMyt(now)}T00:00:00Z`) : null;
    const data = {
      timeLockedTo: to,
      ...(!locked && { timesheetLock: "OPEN" as const, frozenHours: null, frozenCost: null, frozenUnratedHours: null }),
    };
    if ("jobId" in target) await tx.auditJob.update({ where: { id: target.jobId }, data });
    else await tx.taxJob.update({ where: { id: target.taxJobId }, data });
    await recordAudit(tx, {
      action: locked ? "TIMESHEET_LOCKED_TO_DATE" : "TIMESHEET_UNLOCKED",
      actorId: actor.id,
      ...entityOf(target),
      changes: { lockedUpTo: to ? isoDate(to) : null },
    });
    return { ok: true, message: to ? `Time locked up to ${formatDate(to)}.` : "Time unlocked. Entries can be changed again." };
  }, serializable);
}

const MAX_AMOUNT = 100_000_000;

// The client's Manager or Partner compares budget with actual and sends Admin the figure to bill.
// Sending again before Admin has billed replaces the figure.
export async function sendBillFigure(actor: Actor, target: BillingTarget, input: unknown, now = new Date()): Promise<Result> {
  const amount = typeof input === "string" && input.trim() ? Number(input) : NaN;
  if (!Number.isFinite(amount) || amount <= 0 || amount >= MAX_AMOUNT) {
    return { ok: false, fieldErrors: { amount: ["Enter the amount to bill."] } };
  }
  const rounded = Math.round(amount * 100) / 100;

  return db.$transaction(async (tx) => {
    const job = await findJob(tx, target);
    if (!job) return { ok: false, error: "Job not found." };
    if (!canAdvanceLock(actor, job.client, "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can send the figure to Admin." };
    }

    const today = new Date(`${todayInMyt(now)}T00:00:00Z`);
    const sum = await tx.timesheetEntry.aggregate({
      where: { ...target, category: { in: [...BILLABLE_CATEGORIES] } },
      _sum: { hours: true },
    });
    const figure = { upTo: today, hours: Number(sum._sum.hours ?? 0).toFixed(2), amount: rounded.toFixed(2), sentById: actor.id, sentAt: now };
    const waiting = await tx.timeBilling.findFirst({ where: { ...target, billedAt: null }, select: { id: true } });
    if (waiting) await tx.timeBilling.update({ where: { id: waiting.id }, data: figure });
    else await tx.timeBilling.create({ data: { ...target, ...figure } });

    await tx.notification.updateMany({ where: { ...target, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: now } });
    const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
    await tx.notification.createMany({
      data: admins.map((admin) => ({
        recipientId: admin.id,
        clientId: job.clientId,
        ...target,
        kind: "TIME_TO_BILL" as const,
        message: `${job.name}: ${formatRinggit(rounded)} is ready to bill.`,
      })),
    });
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      ...entityOf(target),
      changes: { amount: figure.amount, hours: figure.hours },
    });
    return { ok: true, message: `${formatRinggit(rounded)} sent to Admin to bill.` };
  }, serializable);
}

// Admin records that the bill has been raised.
export async function markTimeBilled(actor: Actor, billingId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const row = await tx.timeBilling.findUnique({
      where: { id: billingId },
      include: {
        job: { select: { client: { select: { managerId: true, partnerId: true } } } },
        taxJob: { select: { client: { select: { managerId: true, partnerId: true } } } },
      },
    });
    const owner = row?.job ?? row?.taxJob;
    if (!row || !owner) return { ok: false, error: "Nothing to bill was found." };
    if (!canAdvanceLock(actor, owner.client, "BILLED")) {
      return { ok: false, error: "Only Admin, or the client's Manager or Partner, can mark this billed." };
    }
    if (row.billedAt) return { ok: false, error: "This is already marked billed." };

    const target: BillingTarget = row.jobId ? { jobId: row.jobId } : { taxJobId: row.taxJobId! };
    await tx.timeBilling.update({ where: { id: billingId }, data: { billedById: actor.id, billedAt: new Date() } });
    await tx.notification.updateMany({ where: { ...target, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: new Date() } });
    await recordAudit(tx, {
      action: "TIMESHEET_TIME_BILLED",
      actorId: actor.id,
      ...entityOf(target),
      changes: { amount: row.amount.toString() },
    });
    return { ok: true, message: "Marked billed." };
  }, serializable);
}
