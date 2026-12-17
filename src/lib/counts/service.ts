import type { CountKind, Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canEditClient } from "@/lib/clients/permissions";
import { COUNTS } from "@/lib/counts/kinds";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { canRecordDocuments } from "@/lib/jobs/documents";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// Which counts this client needs, ticked by those who may edit the client.
export async function setClientCounts(actor: Actor, clientId: string, chosen: readonly string[]): Promise<Result> {
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client) return { ok: false, error: "Client not found." };
    if (!canEditClient(actor, client)) return { ok: false, error: "You cannot change this client." };
    const next = Object.fromEntries(COUNTS.map((count) => [count.flag, chosen.includes(count.kind)]));
    const changed = COUNTS.filter((count) => next[count.flag] !== client[count.flag]);
    if (changed.length === 0) return { ok: true, message: "Nothing changed." };
    await tx.client.update({ where: { id: clientId }, data: next });
    await recordAudit(tx, {
      action: "CLIENT_COUNTS_CHANGED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: Object.fromEntries(changed.map((count) => [count.label, { from: client[count.flag] ? "Required" : "Not required", to: next[count.flag] ? "Required" : "Not required" }])),
    });
    return { ok: true, message: "Saved." };
  });
}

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
    if (!job.client[count.flag]) return { ok: false, error: `This client does not need a ${count.label.toLowerCase()}.` };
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
