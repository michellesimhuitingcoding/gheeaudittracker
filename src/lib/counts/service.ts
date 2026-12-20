import type { CountKind, Role } from "@/generated/prisma/enums";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import { recordAudit } from "@/lib/audit";
import { COUNTS } from "@/lib/counts/kinds";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { isManagerRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The client's Manager or person in charge may set which counts a job needs.
export const canSetJobCounts = (actor: Actor, client: { managerId: string | null; jointManagers?: { staffId: string }[]; seniorId: string | null }): boolean =>
  (isManagerRole(actor.role) && isManagerOf(actor.id, client)) || client.seniorId === actor.id;

const REFUSED = "Only the client's Manager or person in charge can change the counts.";

// Which counts one audit job needs. The change goes in the audit log.
export async function setJobCounts(actor: Actor, jobId: string, chosen: readonly string[]): Promise<Result> {
  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: { select: { managerId: true, jointManagers: JOINT_NOW, seniorId: true } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canSetJobCounts(actor, job.client)) return { ok: false, error: REFUSED };
    const next = countFlags(chosen);
    const changed = COUNTS.filter((count) => next[count.flag] !== job[count.flag]);
    if (changed.length === 0) return { ok: true, message: "Nothing changed." };
    await tx.auditJob.update({ where: { id: jobId }, data: next });
    await recordAudit(tx, {
      action: "AUDIT_JOB_COUNTS_CHANGED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: Object.fromEntries(changed.map((count) => [count.label, { from: job[count.flag] ? "Needed" : "Not needed", to: next[count.flag] ? "Needed" : "Not needed" }])),
    });
    return { ok: true, message: "Saved." };
  });
}

// The three ticks as job columns, from the kinds ticked on a form.
export const countFlags = (chosen: readonly string[]) =>
  Object.fromEntries(COUNTS.map((count) => [count.flag, chosen.includes(count.kind)])) as Record<(typeof COUNTS)[number]["flag"], boolean>;

// Records the day a count was done on an audit job. Saving again corrects the date.
export async function recordCount(actor: Actor, jobId: string, kind: string, countedOn: unknown): Promise<Result> {
  const count = COUNTS.find((item) => item.kind === kind);
  if (!count) return { ok: false, error: "Choose the count." };
  const day = typeof countedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(countedOn) && !Number.isNaN(Date.parse(countedOn)) ? countedOn : null;
  if (!day || isoDate(new Date(day)) !== day) return { ok: false, fieldErrors: { countedOn: ["Choose the date counted."] } };
  if (day > todayInMyt()) return { ok: false, fieldErrors: { countedOn: ["The date cannot be in the future."] } };

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: { include: { assignedStaff: true } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canRecordDocuments(actor, job.client)) return { ok: false, error: "Only the job's team, its Manager or Admin can record counts." };
    if (!job[count.flag]) return { ok: false, error: `This job does not need a ${count.label.toLowerCase()}.` };
    const data = { countedOn: new Date(day), doneById: actor.id, doneAt: new Date() };
    await tx.auditCount.upsert({
      where: { jobId_kind: { jobId, kind: kind as CountKind } },
      create: { jobId, kind: kind as CountKind, ...data },
      update: data,
    });
    await recordAudit(tx, {
      action: "AUDIT_COUNT_DONE",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { count: count.label, date: day },
    });
    return { ok: true, message: `${count.label} done on ${formatDate(data.countedOn)}.` };
  });
}
