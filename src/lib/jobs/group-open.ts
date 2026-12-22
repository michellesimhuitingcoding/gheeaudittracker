import { Prisma } from "@/generated/prisma/client";
import type { Role, TaxForm } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW, isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { openJobs } from "@/lib/jobs/open";
import { isJointOnly } from "@/lib/jobs/joint-decision";
import { canCreateAuditJob } from "@/lib/jobs/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// One company's job in a group. `form` is null for the audit job. `seniorId` is the person in charge for that row;
// empty keeps whoever the company has now.
export type GroupItem = { clientId: string; year: number; periodEnd?: string; form: TaxForm | null; seniorId: string };
export const GROUP_MAX = 100;

// Opens the ticked jobs together. The same assisting staff are added to every company (those it already has stay),
// and each company keeps its own job, so its timesheet and bill stay separate. A job that already exists is skipped.
export async function openGroup(actor: Actor, input: { items: GroupItem[]; assignedStaffIds: string[]; counts: string[] }): Promise<Result> {
  const items = input.items.filter((item, index, all) => all.findIndex((other) => other.clientId === item.clientId && other.year === item.year && other.periodEnd === item.periodEnd && other.form === item.form) === index);
  if (items.length === 0) return { ok: false, error: "Tick at least one job to open." };
  if (items.length > GROUP_MAX) return { ok: false, error: `Open up to ${GROUP_MAX} jobs at a time.` };

  const clients = await db.client.findMany({
    where: { id: { in: [...new Set(items.map((item) => item.clientId))] } },
    select: { id: true, name: true, managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } },
  });
  const byId = new Map(clients.map((client) => [client.id, client]));

  const opened: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const noPic: string[] = [];
  for (const item of items) {
    const client = byId.get(item.clientId);
    if (!client) {
      failed.push("A company was not found.");
      continue;
    }
    if (!canCreateAuditJob(actor, withJoint(client))) {
      failed.push(`${client.name}: only the client's Manager can open its jobs.`);
      continue;
    }
    // A joint Manager accepts or declines a company's year from its own page, so a group cannot open it for them.
    if (await isJointOnly(actor, client.id)) {
      failed.push(`${client.name}: as a joint Manager, open it from the company's own page so you can Accept or Decline.`);
      continue;
    }
    // Re-read the team each time: an earlier row for the same company may have changed it.
    const current = await db.client.findUniqueOrThrow({ where: { id: client.id }, select: { seniorId: true, assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } } } });
    const seniorId = item.seniorId || current.seniorId || "";
    const assigned = [...new Set([...current.assignedStaff.map((row) => row.staffId), ...input.assignedStaffIds])].filter((id) => id !== seniorId);
    const result = await openJobs(actor, client.id, {
      year: item.year,
      ...(item.periodEnd && { periodEnd: item.periodEnd }),
      audit: item.form === null,
      forms: item.form ? [item.form] : [],
      ...(item.form === null && { counts: input.counts }),
      // "Keep current PIC" with nobody added: no team is sent, so a READY plan for the period (if there is one) supplies it, else the standing team applies.
      ...(item.seniorId || input.assignedStaffIds.length > 0 ? { team: { seniorId, assignedStaffIds: assigned } } : {}),
    });
    const label = `${client.name}${item.form ? ` ${item.form}` : ""} ${item.year}`;
    if (result.ok) {
      opened.push(label);
      if (!seniorId) noPic.push(client.name);
    } else {
      const text = result.error ?? Object.values(result.fieldErrors ?? {}).flat().join(" ");
      if (/already exists/i.test(text)) skipped.push(label);
      else failed.push(`${client.name}: ${text}`);
    }
  }
  const parts = [`Opened ${opened.length} ${opened.length === 1 ? "job" : "jobs"}.`];
  if (skipped.length > 0) parts.push(`Skipped ${skipped.length} that already ${skipped.length === 1 ? "exists" : "exist"}: ${skipped.join(", ")}.`);
  if (noPic.length > 0) parts.push(`No person in charge yet: ${[...new Set(noPic)].join(", ")}.`);
  if (failed.length > 0) parts.push(`Not opened: ${failed.join(" ")}`);
  return opened.length > 0 || skipped.length > 0 ? { ok: true, message: parts.join(" ") } : { ok: false, error: parts.join(" ") };
}

export type OpenedToday = { kind: "audit" | "tax"; id: string; client: string; label: string; undoable: boolean };

const day = (date: Date) => date.toISOString().slice(0, 10);

// What has been done on a job since it was opened. Anything here means the job is real work and cannot be undone:
// a stage move, budget, locks or dates, or any time, note, document, query, count, extension or bill.
export async function workOnJob(db: Pick<Prisma.TransactionClient, "auditJob" | "taxJob">, kind: "audit" | "tax", jobId: string): Promise<string | null> {
  if (kind === "audit") {
    const job = await db.auditJob.findUnique({
      where: { id: jobId },
      include: { _count: { select: { timesheetEntries: true, stageChanges: true, documents: true, queries: true, internalNotes: true, preAuditExtensions: true, counts: true, timeBillings: true, checkIns: true } } },
    });
    if (!job) return null;
    if (job.stage !== null) return "its stage has been moved";
    if (job.budgetHours !== null || job.budgetCost !== null) return "a budget has been set";
    if (job.timesheetLock !== "OPEN" || job.timeLockedTo) return "its time has been locked";
    if (job.preAuditDeadline || job.preAuditDelegatedAt) return "a pre-audit date has been set";
    if (job.printedAt || job.billedAt || job.despatchedAt || job.noDespatch || job.reportAcknowledgedAt || job.mbrsSubmittedAt || job.xbrlGeneratedAt || job.archivedAt) return "dates have been recorded on it";
    const used = Object.entries(job._count).find(([, count]) => count > 0);
    return used ? "work has been recorded on it" : null;
  }
  const job = await db.taxJob.findUnique({
    where: { id: jobId },
    include: { _count: { select: { timesheetEntries: true, stageChanges: true, documents: true, internalNotes: true, timeBillings: true, checkIns: true } } },
  });
  if (!job) return null;
  if (job.stage !== "DOCS_IN") return "its stage has been moved";
  if (job.budgetHours !== null || job.budgetCost !== null) return "a budget has been set";
  if (job.timesheetLock !== "OPEN" || job.timeLockedTo) return "its time has been locked";
  if (job.dueDateEditedAt || job.docsReceivedAt || job.taxPaidOn || job.submittedOn || job.printedAt || job.billedAt || job.despatchedAt || job.noDespatch || job.mitrsUploadedAt) return "dates have been recorded on it";
  const used = Object.entries(job._count).find(([, count]) => count > 0);
  return used ? "work has been recorded on it" : null;
}

// Jobs opened today by this person, with whether each can still be undone (nothing has been done on it).
export async function openedToday(actor: Actor, now = new Date()): Promise<OpenedToday[]> {
  const since = new Date(`${todayInMyt(now)}T00:00:00+08:00`);
  const [audits, taxes] = await Promise.all([
    db.auditJob.findMany({ where: { createdById: actor.id, createdAt: { gte: since } }, select: { id: true, year: true, client: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
    db.taxJob.findMany({ where: { createdById: actor.id, createdAt: { gte: since } }, select: { id: true, form: true, periodEnd: true, client: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
  ]);
  const rows: OpenedToday[] = [
    ...(await Promise.all(audits.map(async (job) => ({ kind: "audit" as const, id: job.id, client: job.client.name, label: `Audit FY ${job.year}`, undoable: (await workOnJob(db, "audit", job.id)) === null })))),
    ...(await Promise.all(taxes.map(async (job) => ({ kind: "tax" as const, id: job.id, client: job.client.name, label: `${job.form} ${day(job.periodEnd).slice(0, 4)}`, undoable: (await workOnJob(db, "tax", job.id)) === null })))),
  ];
  return rows;
}

// Takes back a job opened today, as long as nothing has been done on it. Anything recorded on the job (time,
// notes, documents, stage moves) stops it, and the database refuses the delete. Who was put in charge stays.
export async function undoOpenedJob(actor: Actor, kind: "audit" | "tax", jobId: string, now = new Date()): Promise<Result> {
  const since = new Date(`${todayInMyt(now)}T00:00:00+08:00`);
  try {
    return await db.$transaction(async (tx) => {
      const job =
        kind === "audit"
          ? await tx.auditJob.findUnique({ where: { id: jobId }, select: { createdById: true, createdAt: true, year: true, client: { select: { name: true, managerId: true, jointManagers: JOINT_NOW } } } })
          : await tx.taxJob.findUnique({ where: { id: jobId }, select: { createdById: true, createdAt: true, form: true, client: { select: { name: true, managerId: true, jointManagers: JOINT_NOW } } } });
      if (!job) return { ok: false, error: "Job not found." };
      if (job.createdById !== actor.id && !isManagerOf(actor.id, job.client)) return { ok: false, error: "Only the person who opened the job, or its Manager, can undo it." };
      if (job.createdAt < since) return { ok: false, error: "A job can be undone only on the day it was opened." };
      const touched = await workOnJob(tx, kind, jobId);
      if (touched) return { ok: false, error: `This job cannot be undone because ${touched}.` };
      const where = kind === "audit" ? { jobId } : { taxJobId: jobId };
      await tx.notification.deleteMany({ where });
      if (kind === "audit") await tx.auditJob.delete({ where: { id: jobId } });
      else {
        await tx.taxRevisionReminder.deleteMany({ where: { taxJobId: jobId, status: "OPEN" } });
        await tx.taxJob.delete({ where: { id: jobId } });
      }
      await recordAudit(tx, {
        action: "JOB_OPENING_UNDONE",
        actorId: actor.id,
        entityType: kind === "audit" ? "AuditJob" : "TaxJob",
        entityId: jobId,
        changes: { company: job.client.name, job: kind === "audit" ? `Audit FY ${(job as { year: number }).year}` : String((job as { form: string }).form) },
      });
      return { ok: true, message: `Undone: ${job.client.name}.` };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return { ok: false, error: "Work has already been recorded on this job, so it cannot be undone." };
    }
    throw error;
  }
}
