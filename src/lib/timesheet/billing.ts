import { jobFyLabel } from "@/lib/periods/label";
import { isCalendarYearKey } from "@/lib/periods/dates";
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
import { JOINT_NOW, withJoint } from "@/lib/clients/manager-of";
import { settleAuditJobBilled } from "@/lib/jobs/service";
import { settleTaxJobBilled } from "@/lib/tax/service";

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
    client: { select: { managerId: true, partnerId: true, jointManagers: JOINT_NOW } },
  } as const;
  if ("jobId" in target) {
    const job = await tx.auditJob.findUnique({ where: { id: target.jobId }, select: { ...select, year: true } });
    return job && { ...job, name: await jobFyLabel(tx, target.jobId) };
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
    if (!canAdvanceLock(actor, withJoint(job.client), "REVIEWED")) {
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

export const NO_CHARGE_REASON_MAX = 200;

// A part can be marked no charge, which needs a reason the firm can look back on.
function noCharge(flag: unknown, reason: unknown): { reason: string } | "missing" | null {
  if (!flag || flag === "false") return null;
  const text = typeof reason === "string" ? reason.trim() : "";
  return text.length >= 3 && text.length <= NO_CHARGE_REASON_MAX ? { reason: text } : "missing";
}

// A bill waiting for Admin this many days or more is flagged.
export const UNBILLED_FLAG_DAYS = 30;
export const daysWaitingFor = (sentAt: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - sentAt.getTime()) / 86_400_000));

export const INVOICE_PATTERN = /^[\w\-/. #]{1,40}$/;

// The client's Manager or Partner sends Admin one bill for the company's year: an amount for the audit
// and one for the tax services. Sending again before Admin has billed replaces it.
export async function sendCompanyBill(
  actor: Actor,
  clientId: string,
  // A year, or a financial period's year end (YYYY-MM-DD) when the company has more than one period in a year.
  periodKey: number | string,
  input: { audit?: unknown; tax?: unknown; auditNoCharge?: unknown; auditReason?: unknown; taxNoCharge?: unknown; taxReason?: unknown },
  now = new Date(),
): Promise<Result> {
  const calendarOnly = typeof periodKey === "string" && isCalendarYearKey(periodKey);
  const periodEnd = typeof periodKey === "string" && !calendarOnly ? periodKey : null;
  const year = typeof periodKey === "string" ? Number(calendarOnly ? periodKey.slice(3) : periodKey.slice(0, 4)) : periodKey;
  const auditFree = noCharge(input.auditNoCharge, input.auditReason);
  const taxFree = noCharge(input.taxNoCharge, input.taxReason);
  if (auditFree === "missing") return { ok: false, fieldErrors: { auditReason: ["Give a reason for no charge (at least 3 characters)."] } };
  if (taxFree === "missing") return { ok: false, fieldErrors: { taxReason: ["Give a reason for no charge (at least 3 characters)."] } };
  // A part marked no charge ignores any amount typed beside it.
  const audit = auditFree ? 0 : billAmount(input.audit);
  const tax = taxFree ? 0 : billAmount(input.tax);
  if (audit === false) return { ok: false, fieldErrors: { audit: ["Enter a valid amount."] } };
  if (tax === false) return { ok: false, fieldErrors: { tax: ["Enter a valid amount."] } };
  if (audit === null && tax === null) return { ok: false, error: "Enter the amount to bill, or mark it no charge with a reason." };

  return db.$transaction(async (tx) => {
    const inYear = { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-31T00:00:00Z`) };
    // A calendar-year return is billed with the company's one period ending in that year, or on its own (CY-year) when there are several or none, so it is never charged twice.
    const withCalendar = periodEnd !== null && (await tx.financialPeriod.count({ where: { clientId, endsOn: inYear } })) === 1;
    const client = await tx.client.findUnique({
      where: { id: clientId },
      select: {
        name: true,
        managerId: true,
        jointManagers: JOINT_NOW,
        partnerId: true,
        auditJobs: { where: calendarOnly ? { id: { in: [] } } : periodEnd ? { period: { endsOn: new Date(`${periodEnd}T00:00:00Z`) } } : { year }, select: { id: true } },
        taxJobs: {
          where: calendarOnly
            ? { periodId: null, periodEnd: inYear }
            : periodEnd
              ? { OR: [{ period: { endsOn: new Date(`${periodEnd}T00:00:00Z`) } }, ...(withCalendar ? [{ periodId: null, periodEnd: inYear }] : [])] }
              : { periodEnd: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } },
          orderBy: { createdAt: "asc" },
          select: { id: true, form: true },
        },
      },
    });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canAdvanceLock(actor, withJoint(client), "REVIEWED")) {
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
    // Only the part being sent again is replaced, and only while Admin has not raised it. A part left blank keeps
    // what is already waiting, so a tax-only bill never wipes a pending audit bill (or the other way round).
    const replacing = [
      ...(audit !== null ? client.auditJobs.map((job) => ({ jobId: job.id })) : []),
      ...(tax !== null ? client.taxJobs.map((job) => ({ taxJobId: job.id })) : []),
    ];
    if (replacing.length > 0) await tx.timeBilling.deleteMany({ where: { billedAt: null, OR: replacing } });
    const kept = await tx.timeBilling.findMany({ where: { billedAt: null, OR: ofYear } });

    const today = new Date(`${todayInMyt(now)}T00:00:00Z`);
    // What is kept and what is sent now go to Admin as one bill for the year.
    const groupId = kept.find((row) => row.groupId)?.groupId ?? randomUUID();
    if (kept.length > 0) await tx.timeBilling.updateMany({ where: { id: { in: kept.map((row) => row.id) } }, data: { groupId } });
    const hoursOf = async (where: Prisma.TimesheetEntryWhereInput) => {
      const sum = await tx.timesheetEntry.aggregate({ where: { ...where, category: { in: [...BILLABLE_CATEGORIES] } }, _sum: { hours: true } });
      return Number(sum._sum.hours ?? 0).toFixed(2);
    };
    const base = { upTo: today, sentById: actor.id, sentAt: now, groupId };
    if (audit !== null) {
      await tx.timeBilling.create({
        data: { ...base, jobId: auditJob!.id, amount: audit.toFixed(2), hours: await hoursOf({ jobId: auditJob!.id }), noChargeReason: auditFree ? auditFree.reason : null },
      });
    }
    if (tax !== null) {
      const hours = await hoursOf({ taxJobId: { in: client.taxJobs.map((job) => job.id) } });
      await tx.timeBilling.create({ data: { ...base, taxJobId: taxJob!.id, amount: tax.toFixed(2), hours, noChargeReason: taxFree ? taxFree.reason : null } });
    }

    const total = (audit ?? 0) + (tax ?? 0) + kept.reduce((sum, row) => sum + Number(row.amount), 0);
    const keptNote = kept.length > 0 ? ` (with the ${kept.some((row) => row.jobId) ? "audit" : "tax"} bill already waiting)` : "";
    await tx.notification.updateMany({ where: { clientId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: now } });
    const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
    await tx.notification.createMany({
      data: admins.map((admin) => ({
        recipientId: admin.id,
        clientId,
        kind: "TIME_TO_BILL" as const,
        message:
          total > 0
            ? `${client.name}, ${year}: ${formatRinggit(total)} is ready to bill${keptNote}${auditFree || taxFree ? " (part of it is no charge)" : ""}.`
            : `${client.name}, ${year}: no charge. Please record it.`,
      })),
    });
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: {
        year,
        amount: total.toFixed(2),
        audit: auditFree ? `No charge: ${auditFree.reason}` : (audit?.toFixed(2) ?? null),
        tax: taxFree ? `No charge: ${taxFree.reason}` : (tax?.toFixed(2) ?? null),
        keptWaiting: kept.length > 0 ? kept.map((row) => `${row.jobId ? "audit" : "tax"} ${Number(row.amount).toFixed(2)}`) : null,
      },
    });
    return { ok: true, message: total > 0 ? `${formatRinggit(total)} sent to Admin to bill.` : "Sent to Admin to record as no charge." };
  }, serializable);
}

// The Manager or Partner settles admin work on a company that has changed auditor or is closing (a clearance
// letter, say): no job is open for it, so the bill belongs to the company. It is an amount for Admin to bill, or
// No charge with a reason. No hours are kept: nobody logs time against such a company. Sending again before Admin
// has billed replaces it.
export async function sendAdminWorkBill(
  actor: Actor,
  clientId: string,
  input: { amount?: unknown; noCharge?: boolean; reason?: unknown },
  now = new Date(),
): Promise<Result> {
  const free = Boolean(input.noCharge);
  const checked = free ? noCharge(true, input.reason) : null;
  if (checked === "missing") return { ok: false, fieldErrors: { reason: [`Say why there is no charge (3 to ${NO_CHARGE_REASON_MAX} characters).`] } };
  const reason = checked ? checked.reason : null;
  const amount = free ? 0 : billAmount(input.amount);
  if (amount === false) return { ok: false, fieldErrors: { amount: ["Enter a valid amount."] } };
  if (amount === null) return { ok: false, fieldErrors: { amount: ["Enter the amount, or choose No charge."] } };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { name: true, managerId: true, partnerId: true, jointManagers: JOINT_NOW } });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canAdvanceLock(actor, withJoint(client), "REVIEWED")) {
      return { ok: false, error: "Only the client's Manager or Partner can settle its admin work." };
    }
    const existing = await tx.timeBilling.findMany({ where: { clientId, billedAt: null } });
    await tx.timeBilling.deleteMany({ where: { clientId, billedAt: null } });
    await tx.timeBilling.create({
      data: {
        clientId,
        upTo: new Date(`${todayInMyt(now)}T00:00:00Z`),
        hours: "0",
        amount: amount.toFixed(2),
        noChargeReason: reason,
        sentById: actor.id,
        sentAt: now,
        groupId: randomUUID(),
      },
    });
    await tx.notification.updateMany({ where: { clientId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: now } });
    // A no charge bill still goes to Admin, who records it, just like the job bills.
    const admins = await tx.staff.findMany({ where: { active: true, role: { in: [...BILLING_ROLES] } }, select: { id: true } });
    await tx.notification.createMany({
      data: admins.map((admin) => ({
        recipientId: admin.id,
        clientId,
        kind: "TIME_TO_BILL" as const,
        message: free ? `${client.name}, admin work: no charge (${reason}). Please record it.` : `${client.name}, admin work: ${formatRinggit(amount)} is ready to bill.`,
      })),
    });
    await recordAudit(tx, {
      action: "TIMESHEET_SENT_TO_BILL",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { adminWork: true, amount: free ? `No charge: ${reason}` : amount.toFixed(2), replaced: existing.length > 0 ? "an earlier unbilled figure" : null },
    });
    return { ok: true, message: free ? "Sent to Admin to record as no charge." : `${formatRinggit(amount)} sent to Admin to bill.` };
  }, serializable);
}

// Records the invoice for a bill (and every part of it sent together) and marks the audit and tax jobs it covers as
// billed on the same day, in one transaction, so the Billing page and the jobs never disagree. Used by Admin on the
// Billing page, and by a Master Admin stepping in from the job (who must give a reason).
export async function settleBillingGroup(
  tx: Prisma.TransactionClient,
  actor: Actor,
  row: Prisma.TimeBillingGetPayload<Record<string, never>>,
  invoiceInput?: unknown,
  rescueReason?: string,
): Promise<Result> {
  if (row.billedAt) return { ok: false, error: "This is already marked billed." };
  const owner = await tx.timeBilling.findUnique({ where: { id: row.id }, include: { job: { select: { clientId: true } }, taxJob: { select: { clientId: true } } } });
  // A bill belongs to a job, or straight to a company (admin work after it has changed auditor or is closing).
  const ownerId = owner?.job?.clientId ?? owner?.taxJob?.clientId ?? owner?.clientId;
  if (!owner || !ownerId) return { ok: false, error: "Nothing to bill was found." };

  const parts = row.groupId ? await tx.timeBilling.findMany({ where: { groupId: row.groupId, billedAt: null } }) : [row];
  const charged = parts.some((part) => !part.noChargeReason && Number(part.amount) > 0);
  const invoiceNo = typeof invoiceInput === "string" ? invoiceInput.trim() : "";
  if (charged && !invoiceNo) return { ok: false, fieldErrors: { invoiceNo: ["Enter the invoice number."] } };
  if (invoiceNo && !INVOICE_PATTERN.test(invoiceNo)) return { ok: false, fieldErrors: { invoiceNo: ["Use up to 40 letters, numbers, spaces, - / . or #."] } };

  const now = new Date();
  const on = new Date(`${todayInMyt(now)}T00:00:00Z`);
  const claimed = await tx.timeBilling.updateMany({
    where: { id: { in: parts.map((part) => part.id) }, billedAt: null },
    data: { billedById: actor.id, billedAt: now, invoiceNo: invoiceNo || null },
  });
  // Someone else recorded it a moment ago: do nothing twice.
  if (claimed.count !== parts.length) throw new Error("This bill was recorded by someone else. Refresh and check.");
  for (const part of parts) {
    if (part.jobId) await settleAuditJobBilled(tx, actor, part.jobId, on, rescueReason);
    if (part.taxJobId) await settleTaxJobBilled(tx, actor, part.taxJobId, on, rescueReason);
  }
  await tx.notification.updateMany({ where: { clientId: ownerId, kind: "TIME_TO_BILL", closedAt: null }, data: { closedAt: now } });
  await recordAudit(tx, {
    action: "TIMESHEET_TIME_BILLED",
    actorId: actor.id,
    entityType: "Client",
    entityId: ownerId,
    changes: { amount: parts.reduce((sum, part) => sum + Number(part.amount), 0).toFixed(2), invoiceNo: invoiceNo || null, ...(rescueReason ? { masterAdminRescue: rescueReason } : {}) },
  });
  return { ok: true, message: charged ? `Marked billed. Invoice ${invoiceNo}.` : "Recorded as no charge." };
}

// Only Admin records that the bill has been raised, with its invoice number. A bill that is all no charge needs none.
export async function markTimeBilled(actor: Actor, billingId: string, invoiceInput?: unknown): Promise<Result> {
  return db.$transaction(async (tx) => {
    const row = await tx.timeBilling.findUnique({ where: { id: billingId } });
    if (!row) return { ok: false, error: "Nothing to bill was found." };
    if (!BILLING_ROLES.includes(actor.role)) return { ok: false, error: "Only Admin can mark this billed." };
    return settleBillingGroup(tx, actor, row, invoiceInput);
  }, serializable);
}
