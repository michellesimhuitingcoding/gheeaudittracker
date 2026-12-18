import { randomUUID } from "node:crypto";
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

// The forms most often billed for first: the year's tax amount is held against one of them.
const MAIN_TAX_FORMS = ["FORM_C", "FORM_PT", "FORM_B", "FORM_BE"];

// An amount left blank means that part is not billed; anything else must be a sensible figure.
function billAmount(input: unknown): number | null | false {
  if (typeof input !== "string" || !input.trim()) return null;
  const amount = Number(input);
  return Number.isFinite(amount) && amount > 0 && amount < MAX_AMOUNT ? Math.round(amount * 100) / 100 : false;
}

// The client's Manager or Partner sends Admin one bill for the company's year: an amount for the audit
// and one for the tax services. Sending again before Admin has billed replaces it.
export async function sendCompanyBill(
  actor: Actor,
  clientId: string,
  year: number,
  input: { audit?: unknown; tax?: unknown },
  now = new Date(),
): Promise<Result> {
  const audit = billAmount(input.audit);
  const tax = billAmount(input.tax);
  if (audit === false) return { ok: false, fieldErrors: { audit: ["Enter a valid amount."] } };
  if (tax === false) return { ok: false, fieldErrors: { tax: ["Enter a valid amount."] } };
  if (audit === null && tax === null) return { ok: false, error: "Enter the amount to bill." };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: {
        name: true,
        managerId: true,
        partnerId: true,
        auditJobs: { where: { year }, select: { id: true } },
        taxJobs: {
          where: { periodEnd: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } },
          orderBy: { createdAt: "asc" },
          select: { id: true, form: true },
        },
      },
    });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canAdvanceLock(actor, client, "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can send the bill to Admin." };
    }
    const auditJob = client.auditJobs[0];
    const taxJob = client.taxJobs.find((job) => MAIN_TAX_FORMS.includes(job.form)) ?? client.taxJobs[0];
    if (audit !== null && !auditJob) return { ok: false, error: `There is no audit job for ${year}.` };
    if (tax !== null && !taxJob) return { ok: false, error: `There is no tax job for ${year}.` };

    const ofYear = [
      ...client.auditJobs.map((job) => ({ jobId: job.id })),
      ...client.taxJobs.map((job) => ({ taxJobId: job.id })),
    ];
    // A bill Admin has not raised yet is replaced.
    await tx.timeBilling.deleteMany({ where: { billedAt: null, OR: ofYear } });

    const today = new Date(`${todayInMyt(now)}T00:00:00Z`);
    const groupId = randomUUID();
    const hoursOf = async (where: Prisma.TimesheetEntryWhereInput) => {
      const sum = await tx.timesheetEntry.aggregate({ where: { ...where, category: { in: [...BILLABLE_CATEGORIES] } }, _sum: { hours: true } });
      return Number(sum._sum.hours ?? 0).toFixed(2);
    };
    const base = { upTo: today, sentById: actor.id, sentAt: now, groupId };
    if (audit !== null) {
      await tx.timeBilling.create({ data: { ...base, jobId: auditJob!.id, amount: audit.toFixed(2), hours: await hoursOf({ jobId: auditJob!.id }) } });
    }
    if (tax !== null) {
      const hours = await hoursOf({ taxJobId: { in: client.taxJobs.map((job) => job.id) } });
      await tx.timeBilling.create({ data: { ...base, taxJobId: taxJob!.id, amount: tax.toFixed(2), hours } });
    }

    const total = (audit ?? 0) + (tax ?? 0);
    await tx.notification.updateMany({ where: { clientId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: now } });
    const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
    await tx.notification.createMany({
      data: admins.map((admin) => ({
        recipientId: admin.id,
        clientId,
        kind: "TIME_TO_BILL" as const,
        message: `${client.name}, ${year}: ${formatRinggit(total)} is ready to bill.`,
      })),
    });
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { year, amount: total.toFixed(2), audit: audit?.toFixed(2) ?? null, tax: tax?.toFixed(2) ?? null },
    });
    return { ok: true, message: `${formatRinggit(total)} sent to Admin to bill.` };
  }, serializable);
}

// The day up to which a company's admin work has been settled or sent, so time up to it is locked.
export async function adminLockedUpTo(tx: Tx, clientId: string): Promise<Date | null> {
  const row = await tx.timeBilling.aggregate({ where: { clientId }, _max: { upTo: true } });
  return row._max.upTo;
}

// The Manager or Partner settles the company's admin work since the last time: an amount for Admin to
// bill, or No charge (which settles it at once). Sending again before Admin has billed replaces it.
export async function sendAdminWorkBill(
  actor: Actor,
  clientId: string,
  input: { amount?: unknown; noCharge?: boolean },
  now = new Date(),
): Promise<Result> {
  const amount = input.noCharge ? 0 : billAmount(input.amount);
  if (amount === false) return { ok: false, fieldErrors: { amount: ["Enter a valid amount."] } };
  if (amount === null) return { ok: false, fieldErrors: { amount: ["Enter the amount, or choose No charge."] } };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { name: true, managerId: true, partnerId: true } });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canAdvanceLock(actor, client, "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can settle its admin work." };
    }
    const settled = await tx.timeBilling.aggregate({ where: { clientId, billedAt: { not: null } }, _max: { upTo: true } });
    const sum = await tx.timesheetEntry.aggregate({
      where: { clientId, category: { in: BILLABLE_CATEGORIES.slice() }, ...(settled._max.upTo ? { date: { gt: settled._max.upTo } } : {}) },
      _sum: { hours: true },
    });
    const hours = Number(sum._sum.hours ?? 0);
    if (hours === 0) return { ok: false, error: "There is no new admin work to settle." };

    await tx.timeBilling.deleteMany({ where: { clientId, billedAt: null } });
    const free = amount === 0;
    await tx.timeBilling.create({
      data: {
        clientId,
        upTo: new Date(`${todayInMyt(now)}T00:00:00Z`),
        hours: hours.toFixed(2),
        amount: amount.toFixed(2),
        sentById: actor.id,
        sentAt: now,
        groupId: randomUUID(),
        ...(free ? { billedById: actor.id, billedAt: now } : {}),
      },
    });
    if (!free) {
      const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
      await tx.notification.createMany({
        data: admins.map((admin) => ({
          recipientId: admin.id,
          clientId,
          kind: "TIME_TO_BILL" as const,
          message: `${client.name}, admin work: ${formatRinggit(amount)} is ready to bill.`,
        })),
      });
    }
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { adminWork: true, hours: hours.toFixed(2), amount: free ? "No charge" : amount.toFixed(2) },
    });
    return { ok: true, message: free ? "Settled as no charge." : `${formatRinggit(amount)} sent to Admin to bill.` };
  }, serializable);
}

// Only Admin records that the bill has been raised.
export async function markTimeBilled(actor: Actor, billingId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const row = await tx.timeBilling.findUnique({
      where: { id: billingId },
      include: {
        job: { select: { clientId: true, client: { select: { managerId: true, partnerId: true } } } },
        taxJob: { select: { clientId: true, client: { select: { managerId: true, partnerId: true } } } },
      },
    });
    const ownerId = row?.job?.clientId ?? row?.taxJob?.clientId ?? row?.clientId;
    if (!row || !ownerId) return { ok: false, error: "Nothing to bill was found." };
    if (!BILLING_ROLES.includes(actor.role)) return { ok: false, error: "Only Admin can mark this billed." };
    if (row.billedAt) return { ok: false, error: "This is already marked billed." };

    const parts = row.groupId ? await tx.timeBilling.findMany({ where: { groupId: row.groupId, billedAt: null } }) : [row];
    await tx.timeBilling.updateMany({ where: { id: { in: parts.map((part) => part.id) } }, data: { billedById: actor.id, billedAt: new Date() } });
    await tx.notification.updateMany({ where: { clientId: ownerId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: new Date() } });
    await recordAudit(tx, {
      action: "TIMESHEET_TIME_BILLED",
      actorId: actor.id,
      entityType: "Client",
      entityId: ownerId,
      changes: { amount: parts.reduce((sum, part) => sum + Number(part.amount), 0).toFixed(2) },
    });
    return { ok: true, message: "Marked billed." };
  }, serializable);
}
