import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canCheckIn } from "@/lib/checkin/activity";
import { recordWork } from "@/lib/checkin/auto";
import { canViewClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { closeNoUpdateAlerts } from "@/lib/notifications/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

export async function checkIn(actor: Actor, jobId: string, now = new Date()): Promise<Result> {
  if (!canCheckIn(actor.role)) return { ok: false, error: "Your role does not check in to jobs." };
  const today = todayInMyt(now);

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({
      where: { id: jobId },
      include: { client: { include: { assignedStaff: true } } },
    });
    if (!job) return { ok: false, error: "Audit job not found." };
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) {
      return { ok: false, error: "You cannot check in to this job." };
    }

    const date = new Date(today);
    const created = await tx.jobCheckIn.createMany({
      data: { jobId, staffId: actor.id, date },
      skipDuplicates: true,
    });
    if (created.count === 0) return { ok: true, message: "You already checked in today." };

    await closeNoUpdateAlerts(tx, jobId);
    await recordAudit(tx, {
      action: "JOB_CHECKED_IN",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: jobId,
      changes: { date: today },
    });
    return { ok: true, message: "Checked in for today." };
  });
}

export async function checkInTaxJob(actor: Actor, taxJobId: string): Promise<Result> {
  if (!canCheckIn(actor.role)) return { ok: false, error: "Your role does not check in to jobs." };
  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, include: { client: { include: { assignedStaff: true } } } });
    if (!job) return { ok: false, error: "Tax job not found." };
    const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...job.client, assignedStaffIds })) return { ok: false, error: "You cannot check in to this job." };
    await recordWork(tx, actor, { taxJobId });
    return { ok: true, message: "Checked in for today." };
  });
}
