import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { BILLING_ROLES } from "@/lib/jobs/stages";
import type { FormState } from "@/lib/form-state";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";
import { canAdvanceLock } from "@/lib/timesheet/lock";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

// The last day whose time on this audit job has been locked and sent for billing, if any.
export async function lockedUpTo(tx: Prisma.TransactionClient, jobId: string): Promise<Date | null> {
  const row = await tx.timeBilling.findFirst({ where: { jobId }, orderBy: { upTo: "desc" }, select: { upTo: true } });
  return row?.upTo ?? null;
}

// The client's Manager or Partner locks the job's time up to today and passes the new hours to Admin.
// Later days stay open, so the team carries on logging tomorrow.
export async function sendTimeForBilling(actor: Actor, jobId: string, now = new Date()): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({
      where: { id: jobId },
      select: { year: true, clientId: true, timesheetLock: true, client: { select: { managerId: true, partnerId: true } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canAdvanceLock(actor, job.client, "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can lock the time and send it to Admin." };
    }
    if (job.timesheetLock !== "OPEN") return { ok: false, error: "This job's timesheet is already closed." };

    const today = new Date(`${todayInMyt(now)}T00:00:00Z`);
    const last = await lockedUpTo(tx, jobId);
    const sum = await tx.timesheetEntry.aggregate({
      where: { jobId, category: { in: [...BILLABLE_CATEGORIES] }, date: { lte: today, ...(last ? { gt: last } : {}) } },
      _sum: { hours: true },
    });
    const hours = Number(sum._sum.hours ?? 0);
    if (hours === 0) return { ok: false, error: "There is no new time to send for billing." };

    await tx.timeBilling.create({ data: { jobId, upTo: today, hours: hours.toFixed(2), sentById: actor.id } });
    const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
    await tx.notification.createMany({
      data: admins.map((admin) => ({
        recipientId: admin.id,
        clientId: job.clientId,
        jobId,
        kind: "TIME_TO_BILL" as const,
        message: `FY ${job.year}: ${hours} hours up to ${formatDate(today)} are ready to bill.`,
      })),
    });
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { lockedUpTo: isoDate(today), hours },
    });
    return { ok: true, message: `Time locked up to ${formatDate(today)} and sent to Admin.` };
  }, serializable);
}

// Admin records that the bill for that time has been raised.
export async function markTimeBilled(actor: Actor, billingId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const row = await tx.timeBilling.findUnique({
      where: { id: billingId },
      include: { job: { select: { client: { select: { managerId: true, partnerId: true } } } } },
    });
    if (!row) return { ok: false, error: "Nothing to bill was found." };
    if (!canAdvanceLock(actor, row.job.client, "BILLED")) {
      return { ok: false, error: "Only Admin, or the client's Manager or Partner, can mark this time billed." };
    }
    if (row.billedAt) return { ok: false, error: "This time is already marked billed." };

    await tx.timeBilling.update({ where: { id: billingId }, data: { billedById: actor.id, billedAt: new Date() } });
    if ((await tx.timeBilling.count({ where: { jobId: row.jobId, billedAt: null } })) === 0) {
      await tx.notification.updateMany({ where: { jobId: row.jobId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: new Date() } });
    }
    await recordAudit(tx, {
      action: "TIMESHEET_TIME_BILLED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: row.jobId,
      changes: { upTo: isoDate(row.upTo), hours: Number(row.hours) },
    });
    return { ok: true, message: "Marked billed." };
  }, serializable);
}
